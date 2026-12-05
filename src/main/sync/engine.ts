import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SyncActivity } from '@shared/types'
import type { DriveProvider } from '../drive/provider'
import { STATE_DIR } from './ignore'
import { conflictName, depth, isWithin, joinRel, nameOf, parentOf, rewritePrefix } from './paths'
import { countDeletes, detectRenames, plan, renameAllowed } from './planner'
import { scanLocal, scanRemote, toBaseLocal, toBaseRemote, toRemoteEntry } from './scan'
import type { BaseEntry, BaseMap, LocalMap, Op, RemoteEntry, RemoteMap } from './types'

export interface EngineOptions {
  provider: DriveProvider
  localRoot: string
  remoteRootRef: string
  /** JSON file holding the base snapshot. */
  stateFile: string
  /** Move a local file/folder to a recoverable trash (system trash in the app). */
  trashLocal: (absPath: string) => Promise<void>
  /** Files modified more recently than this are treated as "still being written". */
  stableMs?: number
  /** Ask before deleting more than this many files in one round. */
  maxDeletes?: number
  skipThumbnails?: boolean
  onActivity?: (a: SyncActivity) => void
  onProgress?: (done: number, total: number) => void
}

export interface CycleOptions {
  /** The user confirmed a large deletion. */
  allowDeletes?: boolean
  /** The user chose to restore instead of mirroring a large deletion. */
  restoreDeletes?: boolean
}

export interface CycleResult {
  operations: number
  /** Deletions held back for confirmation. */
  held?: { local: number; remote: number; examples: string[] }
  /** Something changed that deserves another round soon (conflict copies, busy files…). */
  again: boolean
  errors: string[]
}

interface StateFile {
  version: 1
  localRoot: string
  remoteRootRef: string
  entries: Record<string, BaseEntry>
}

const BATCH = 40

/**
 * Two-way sync between a local folder and a Proton folder.
 *
 * Safety rules (see planner.ts for the decision table):
 *  - a file only counts as deleted if it was seen in sync before (base);
 *  - when both sides changed, identical content is adopted, otherwise the most
 *    recent change keeps the name and the other version is saved next to it
 *    as "name (conflict <date> <side>).ext". Nothing is overwritten blindly;
 *  - deletions go to the Proton trash / the system trash, never rm;
 *  - large deletions are held until the user confirms;
 *  - a failed remote listing or a missing local folder aborts the round;
 *  - downloads land in a staging dir and are moved into place atomically,
 *    after re-checking that the local file didn't change meanwhile;
 *  - files still being written are left alone until they settle.
 */
export class SyncEngine {
  private base: BaseMap = new Map()
  private loaded = false
  private saveTimer: NodeJS.Timeout | null = null
  private result!: CycleResult

  constructor(private o: EngineOptions) {}

  /** Update tunables (delete threshold, thumbnails) without reloading state. */
  configure(patch: Partial<Pick<EngineOptions, 'maxDeletes' | 'skipThumbnails' | 'stableMs'>>): void {
    this.o = { ...this.o, ...patch }
  }

  /** Node ids currently in sync (used to show "Synced" in the file list). */
  trackedIds(): Set<string> {
    const ids = new Set<string>()
    for (const b of this.base.values()) if (b.remote?.id && b.local) ids.add(b.remote.id)
    return ids
  }

  trackedCount(): number {
    let n = 0
    for (const b of this.base.values()) if (b.type === 'file') n++
    return n
  }

  async cycle(opts: CycleOptions = {}): Promise<CycleResult> {
    await this.load()
    this.result = { operations: 0, again: false, errors: [] }
    const root = this.o.localRoot

    // Never treat a missing/unmounted sync folder as "everything was deleted".
    try {
      const st = await lstat(root)
      if (!st.isDirectory()) throw new Error(`${root} is not a folder`)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || this.base.size > 0) {
        throw new Error(`Sync folder is missing: ${root}. Sync paused so nothing gets deleted.`)
      }
      await mkdir(root, { recursive: true })
    }

    const [localScan, remoteScan] = await Promise.all([
      scanLocal(root, this.o.stableMs ?? 3000),
      scanRemote(this.o.provider, this.o.remoteRootRef)
    ])
    const local = localScan.entries
    const remote = remoteScan.entries
    const busy = new Set(localScan.busy)
    for (const skipped of remoteScan.skip) {
      busy.add(skipped)
      for (const rel of [...local.keys(), ...this.base.keys()]) if (isWithin(rel, skipped)) busy.add(rel)
    }
    if (busy.size) this.result.again = true

    await this.applyRenames(local, remote)

    let ops = plan(local, remote, this.base, { busy })

    if (opts.restoreDeletes) {
      // Forget the deleted paths: the planner then sees them as new on the side that still has them → copied back.
      for (const o of ops) if (o.op === 'trash-local' || o.op === 'trash-remote') this.forgetWithin(o.rel)
      ops = plan(local, remote, this.base, { busy })
    }

    const deletes = countDeletes(ops, this.base)
    const totalDeletes = deletes.local + deletes.remote
    const tracked = this.trackedCount()
    const tooMany = totalDeletes > (this.o.maxDeletes ?? 25) || (totalDeletes >= 5 && totalDeletes > tracked * 0.5)
    if (tooMany && !opts.allowDeletes) {
      this.result.held = deletes
      ops = ops.filter((o) => o.op !== 'trash-local' && o.op !== 'trash-remote')
    }

    await this.execute(ops, local, remote)
    await this.save()
    return this.result
  }

  // ------------------------------------------------------------------ renames

  private async applyRenames(local: LocalMap, remote: RemoteMap): Promise<void> {
    const renames = detectRenames(local, remote, this.base)
    for (const r of renames) {
      if (!renameAllowed(r, local, remote)) continue
      try {
        if (r.apply === 'local') {
          const to = this.abs(r.to)
          if (await exists(to)) continue
          await mkdir(dirname(to), { recursive: true })
          await rename(this.abs(r.from), to)
          rewritePrefix(local, r.from, r.to)
        } else {
          const entry = remote.get(r.from)!
          const item = { id: entry.id, ref: entry.ref, name: entry.name, type: entry.type }
          const newParent = parentOf(r.to)
          if (parentOf(r.from) !== newParent) {
            const parentRef = newParent ? remote.get(newParent)?.ref : this.o.remoteRootRef
            if (!parentRef) continue
            await this.o.provider.move([item], parentRef)
            entry.parentRef = parentRef
          }
          if (nameOf(r.from) !== nameOf(r.to)) await this.o.provider.rename(item, nameOf(r.to))
          entry.name = nameOf(r.to)
          rewritePrefix(remote, r.from, r.to)
        }
        rewritePrefix(this.base, r.from, r.to)
        this.result.operations++
        this.activity('rename', r.to, `${r.from} → ${r.to} (${r.apply === 'local' ? 'on this PC' : 'on Proton'})`)
        this.scheduleSave()
      } catch (err) {
        this.fail(`Rename ${r.from} → ${r.to}`, err)
      }
    }
  }

  // ------------------------------------------------------------------ execution

  private async execute(ops: Op[], local: LocalMap, remote: RemoteMap): Promise<void> {
    const of = (kind: Op['op']) => ops.filter((o) => o.op === kind).map((o) => o.rel)
    const uploads: string[] = [...of('upload')]
    const downloads: { rel: string; asCopy?: boolean }[] = of('download').map((rel) => ({ rel }))
    const verify: string[] = []
    const total = ops.length
    let done = 0
    const tick = () => this.o.onProgress?.(++done, total)

    // 1. bookkeeping only
    for (const rel of of('adopt')) {
      this.adopt(rel, local, remote)
      tick()
    }
    for (const rel of of('forget')) {
      this.base.delete(rel)
      tick()
    }

    // 2. file vs folder at the same path: move the local one aside, take the remote one
    const clashed = of('type-clash')
    for (const rel of clashed) {
      try {
        const aside = await this.uniqueLocal(joinRel(parentOf(rel), conflictName(nameOf(rel), 'local')))
        await rename(this.abs(rel), this.abs(aside))
        rewritePrefix(local, rel, aside)
        this.base.delete(rel)
        if (remote.get(rel)?.type === 'folder') await this.mkdirLocal(rel, local, remote)
        else downloads.push({ rel })
        this.activity('conflict', rel, `Local item moved to "${nameOf(aside)}"`)
        this.result.again = true
      } catch (err) {
        this.fail(`Type clash at ${rel}`, err)
      }
      tick()
    }

    // 3. folders, parents first
    for (const rel of of('mkdir-local').sort((a, b) => depth(a) - depth(b))) {
      await this.mkdirLocal(rel, local, remote).catch((err) => this.fail(`Create folder ${rel}`, err))
      tick()
    }
    for (const rel of of('mkdir-remote')
      .filter((rel) => !clashed.some((c) => isWithin(rel, c)))
      .sort((a, b) => depth(a) - depth(b))) {
      await this.mkdirRemote(rel, local, remote).catch((err) => this.fail(`Create folder ${rel} on Proton`, err))
      tick()
    }

    // 4. both sides changed: same content → adopt; otherwise newest wins, other kept as a copy
    for (const rel of of('compare').filter((rel) => !clashed.some((c) => isWithin(rel, c)))) {
      const l = local.get(rel)!
      const r = remote.get(rel)!
      try {
        if (l.size === r.size && r.sha1) {
          if ((await sha1File(this.abs(rel))) === r.sha1.toLowerCase()) {
            this.adopt(rel, local, remote)
            tick()
            continue
          }
        } else if (l.size === r.size) {
          verify.push(rel) // no hash on Proton's side: download and compare bytes
          continue
        }
        await this.resolveConflict(rel, local, remote, uploads, downloads)
      } catch (err) {
        this.fail(`Compare ${rel}`, err)
      }
      tick()
    }

    // 5. verify-by-download (same size, no remote hash)
    for (const [parent, rels] of groupByParent(verify)) {
      await this.verifyBatch(parent, rels, local, remote, uploads)
      done += rels.length
    }

    // 6. transfers, batched per folder. Conflict copies first: Proton's old
    //    version must be saved before our upload replaces it.
    const runDownloads = async (list: { rel: string; asCopy?: boolean }[]) => {
      const byParent = new Map<string, { rel: string; asCopy?: boolean }[]>()
      for (const d of list) byParent.set(parentOf(d.rel), [...(byParent.get(parentOf(d.rel)) ?? []), d])
      for (const [parent, items] of byParent) {
        for (let i = 0; i < items.length; i += BATCH) {
          await this.downloadBatch(parent, items.slice(i, i + BATCH), local, remote)
          done += Math.min(BATCH, items.length - i)
          this.o.onProgress?.(done, total)
        }
      }
    }
    await runDownloads(downloads.filter((d) => d.asCopy))
    for (const [parent, rels] of groupByParent(uploads.filter((rel) => !clashed.some((c) => isWithin(rel, c))))) {
      for (let i = 0; i < rels.length; i += BATCH) {
        await this.uploadBatch(parent, rels.slice(i, i + BATCH), local, remote)
        done += Math.min(BATCH, rels.length - i)
        this.o.onProgress?.(done, total)
      }
    }
    await runDownloads(downloads.filter((d) => !d.asCopy))

    // 7. deletions last, deepest first. Always recoverable.
    const deletions = ops
      .filter((o) => o.op === 'trash-remote' || o.op === 'trash-local')
      .sort((a, b) => depth(b.rel) - depth(a.rel))
    for (const d of deletions) {
      try {
        if (d.op === 'trash-remote') {
          const r = remote.get(d.rel)
          if (!r) continue
          await this.o.provider.trashItems([{ id: r.id, ref: r.ref, name: r.name, type: r.type }])
          this.activity('trash-remote', d.rel, 'Moved to Proton trash')
        } else {
          const b = this.base.get(d.rel)
          const l = local.get(d.rel)
          // Last-moment check: a file edited since the scan is not deleted.
          if (l?.type === 'file') {
            const st = await lstat(this.abs(d.rel)).catch(() => null)
            if (!st || st.size !== b?.local?.size || Math.floor(st.mtimeMs) !== Math.floor(b?.local?.mtimeMs ?? -1)) {
              this.result.again = true
              continue
            }
          }
          await this.o.trashLocal(this.abs(d.rel))
          this.activity('trash-local', d.rel, 'Moved to the system trash')
        }
        this.forgetWithin(d.rel)
        this.result.operations++
        this.scheduleSave()
      } catch (err) {
        this.fail(`Delete ${d.rel}`, err)
      }
      tick()
    }
  }

  private adopt(rel: string, local: LocalMap, remote: RemoteMap): void {
    const l = local.get(rel)
    const r = remote.get(rel)
    if (!l || !r) return
    this.base.set(rel, { type: r.type, local: toBaseLocal(l), remote: toBaseRemote(r), sha1: r.sha1 })
    this.scheduleSave()
  }

  private async mkdirLocal(rel: string, local: LocalMap, remote: RemoteMap): Promise<void> {
    await mkdir(this.abs(rel), { recursive: true })
    const st = await lstat(this.abs(rel))
    local.set(rel, { type: 'folder', size: 0, mtimeMs: 0, ino: st.ino })
    const r = remote.get(rel)
    this.base.set(rel, { type: 'folder', local: toBaseLocal(local.get(rel)!), remote: r ? toBaseRemote(r) : undefined })
    this.result.operations++
    this.activity('mkdir', rel, 'Folder created on this PC')
    this.scheduleSave()
  }

  private async mkdirRemote(rel: string, local: LocalMap, remote: RemoteMap): Promise<void> {
    const parent = parentOf(rel)
    const parentRef = parent ? remote.get(parent)?.ref : this.o.remoteRootRef
    if (!parentRef) throw new Error('parent folder is not on Proton yet')
    try {
      await this.o.provider.createFolder(parentRef, nameOf(rel))
    } catch (err) {
      // Someone created it meanwhile? Fine, adopt it below.
      if (!/exist/i.test(String((err as Error).message))) throw err
    }
    const { items } = await this.o.provider.list(parentRef)
    const item = items.find((i) => i.name === nameOf(rel) && i.type === 'folder')
    if (!item) throw new Error('folder did not appear on Proton')
    remote.set(rel, toRemoteEntry(item, parentRef))
    const l = local.get(rel)
    this.base.set(rel, { type: 'folder', local: l ? toBaseLocal(l) : undefined, remote: toBaseRemote(remote.get(rel)!) })
    this.result.operations++
    this.activity('mkdir', rel, 'Folder created on Proton')
    this.scheduleSave()
  }

  /** Newest change keeps the name; the other version is saved next to it. */
  private async resolveConflict(
    rel: string,
    local: LocalMap,
    remote: RemoteMap,
    uploads: string[],
    downloads: { rel: string; asCopy?: boolean }[]
  ): Promise<void> {
    const l = local.get(rel)!
    const r = remote.get(rel)!
    const remoteTime = r.mtime ? Date.parse(r.mtime) : 0
    if (l.mtimeMs >= remoteTime) {
      // Local is newer: keep Proton's version as a local copy, upload ours as a new revision.
      downloads.push({ rel, asCopy: true })
      uploads.push(rel)
      this.activity('conflict', rel, 'Both changed. Kept this PC\'s version, saved Proton\'s as a copy')
    } else {
      // Proton is newer: move ours aside (it gets uploaded next round), take Proton's.
      const aside = await this.uniqueLocal(joinRel(parentOf(rel), conflictName(nameOf(rel), 'local')))
      await rename(this.abs(rel), this.abs(aside))
      local.delete(rel)
      downloads.push({ rel })
      this.activity('conflict', rel, `Both changed. Kept Proton's version, saved this PC's as "${nameOf(aside)}"`)
    }
    this.result.again = true
  }

  private async uploadBatch(parent: string, rels: string[], local: LocalMap, remote: RemoteMap): Promise<void> {
    const parentRef = parent ? remote.get(parent)?.ref : this.o.remoteRootRef
    if (!parentRef) {
      this.result.again = true
      return
    }
    // Skip files that changed since the scan; they'll be picked up next round.
    const ready: string[] = []
    for (const rel of rels) {
      const l = local.get(rel)
      const st = await lstat(this.abs(rel)).catch(() => null)
      if (l && st && st.size === l.size && Math.floor(st.mtimeMs) === Math.floor(l.mtimeMs)) ready.push(rel)
      else this.result.again = true
    }
    if (!ready.length) return

    const before = new Map(ready.map((rel) => [rel, remote.get(rel)?.revision]))
    let error: unknown
    try {
      await this.o.provider.upload(ready.map((rel) => this.abs(rel)), parentRef, {
        conflict: 'create-new-revision',
        skipThumbnails: !!this.o.skipThumbnails
      }).promise
    } catch (err) {
      error = err
    }
    // Record what actually landed on Proton (works for partial failures too).
    const { items } = await this.o.provider.list(parentRef)
    for (const rel of ready) {
      const l = local.get(rel)!
      const item = items.find((i) => i.name === nameOf(rel) && i.type === 'file')
      const landed =
        item &&
        item.size === l.size &&
        (item.revision !== before.get(rel) || (item.modified && Math.abs(Date.parse(item.modified) - l.mtimeMs) < 1500))
      if (!item || !landed) {
        this.result.errors.push(`Upload failed: ${rel}`)
        continue
      }
      const entry = toRemoteEntry(item, parentRef)
      remote.set(rel, entry)
      this.base.set(rel, { type: 'file', local: toBaseLocal(l), remote: toBaseRemote(entry), sha1: item.sha1 })
      this.result.operations++
      this.activity('upload', rel)
    }
    if (error) this.fail(`Upload to ${parent || 'root'}`, error)
    this.scheduleSave()
  }

  private async downloadBatch(
    parent: string,
    items: { rel: string; asCopy?: boolean }[],
    local: LocalMap,
    remote: RemoteMap
  ): Promise<void> {
    const staging = join(this.o.localRoot, STATE_DIR, 'staging', randomUUID())
    await mkdir(staging, { recursive: true })
    try {
      const entries = items.map((i) => remote.get(i.rel)).filter((r): r is RemoteEntry => !!r)
      let error: unknown
      try {
        await this.o.provider.download(
          entries.map((r) => ({ id: r.id, ref: r.ref, name: r.name, type: r.type })),
          staging,
          { conflict: 'replace' }
        ).promise
      } catch (err) {
        error = err
      }
      await mkdir(this.abs(parent), { recursive: true })
      for (const item of items) {
        const r = remote.get(item.rel)
        const staged = r ? join(staging, r.name) : ''
        if (!r || !(await exists(staged))) {
          this.result.errors.push(`Download failed: ${item.rel}`)
          continue
        }
        if (item.asCopy) {
          const copy = await this.uniqueLocal(joinRel(parent, conflictName(r.name, 'Proton')))
          await rename(staged, this.abs(copy))
          this.result.again = true // the copy is new locally → uploaded next round
          continue
        }
        // The local file must still be exactly what we planned around.
        const planned = local.get(item.rel)
        const current = await lstat(this.abs(item.rel)).catch(() => null)
        const untouched = planned
          ? !!current && current.size === planned.size && Math.floor(current.mtimeMs) === Math.floor(planned.mtimeMs)
          : !current
        if (!untouched) {
          const copy = await this.uniqueLocal(joinRel(parent, conflictName(r.name, 'Proton')))
          await rename(staged, this.abs(copy))
          this.activity('conflict', item.rel, `Changed on this PC during download. Proton's version saved as "${nameOf(copy)}"`)
          this.result.again = true
          continue
        }
        await rename(staged, this.abs(item.rel)) // atomic replace
        const st = await lstat(this.abs(item.rel))
        const l = { type: 'file' as const, size: st.size, mtimeMs: st.mtimeMs, ino: st.ino }
        local.set(item.rel, l)
        this.base.set(item.rel, { type: 'file', local: toBaseLocal(l), remote: toBaseRemote(r), sha1: r.sha1 })
        this.result.operations++
        this.activity('download', item.rel)
      }
      if (error) this.fail(`Download into ${parent || 'root'}`, error)
      this.scheduleSave()
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** Same size on both sides but no remote hash: download and compare bytes. */
  private async verifyBatch(parent: string, rels: string[], local: LocalMap, remote: RemoteMap, uploads: string[]): Promise<void> {
    const staging = join(this.o.localRoot, STATE_DIR, 'staging', randomUUID())
    await mkdir(staging, { recursive: true })
    try {
      const entries = rels.map((rel) => remote.get(rel)!).filter(Boolean)
      await this.o.provider
        .download(entries.map((r) => ({ id: r.id, ref: r.ref, name: r.name, type: r.type })), staging, { conflict: 'replace' })
        .promise.catch(() => {})
      for (const rel of rels) {
        const r = remote.get(rel)!
        const staged = join(staging, r.name)
        if (!(await exists(staged))) continue
        if ((await sha1File(staged)) === (await sha1File(this.abs(rel)))) {
          this.adopt(rel, local, remote)
          continue
        }
        const l = local.get(rel)!
        const remoteTime = r.mtime ? Date.parse(r.mtime) : 0
        if (l.mtimeMs >= remoteTime) {
          const copy = await this.uniqueLocal(joinRel(parent, conflictName(r.name, 'Proton')))
          await rename(staged, this.abs(copy))
          uploads.push(rel)
          this.activity('conflict', rel, 'Both changed. Kept this PC\'s version, saved Proton\'s as a copy')
        } else {
          const aside = await this.uniqueLocal(joinRel(parent, conflictName(r.name, 'local')))
          await rename(this.abs(rel), this.abs(aside))
          await rename(staged, this.abs(rel))
          const st = await lstat(this.abs(rel))
          const nl = { type: 'file' as const, size: st.size, mtimeMs: st.mtimeMs, ino: st.ino }
          local.set(rel, nl)
          this.base.set(rel, { type: 'file', local: toBaseLocal(nl), remote: toBaseRemote(r), sha1: r.sha1 })
          this.activity('conflict', rel, `Both changed. Kept Proton's version, saved this PC's as "${nameOf(aside)}"`)
        }
        this.result.again = true
      }
      this.scheduleSave()
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  // ------------------------------------------------------------------ helpers

  private abs(rel: string): string {
    return rel ? join(this.o.localRoot, ...rel.split('/')) : this.o.localRoot
  }

  private async uniqueLocal(rel: string): Promise<string> {
    if (!(await exists(this.abs(rel)))) return rel
    const name = nameOf(rel)
    const dot = name.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    for (let i = 2; ; i++) {
      const candidate = joinRel(parentOf(rel), `${stem} ${i}${ext}`)
      if (!(await exists(this.abs(candidate)))) return candidate
    }
  }

  private forgetWithin(rel: string): void {
    for (const key of [...this.base.keys()]) if (isWithin(key, rel)) this.base.delete(key)
  }

  private activity(kind: SyncActivity['kind'], path: string, detail?: string): void {
    this.o.onActivity?.({ at: new Date().toISOString(), kind, path, detail })
  }

  private fail(what: string, err: unknown): void {
    const msg = `${what}: ${err instanceof Error ? err.message : String(err)}`
    this.result.errors.push(msg)
    this.activity('error', what, msg)
    // Signed out etc. must stop the round, not be swallowed per file.
    if ((err as { code?: string })?.code === 'AUTH_REQUIRED') throw err
  }

  private async load(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    try {
      const raw = JSON.parse(await readFile(this.o.stateFile, 'utf8')) as StateFile
      if (raw.version === 1 && raw.localRoot === this.o.localRoot && raw.remoteRootRef === this.o.remoteRootRef) {
        this.base = new Map(Object.entries(raw.entries))
      }
    } catch {
      /* first sync */
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.save()
    }, 500)
  }

  async save(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    const data: StateFile = {
      version: 1,
      localRoot: this.o.localRoot,
      remoteRootRef: this.o.remoteRootRef,
      entries: Object.fromEntries(this.base)
    }
    await mkdir(dirname(this.o.stateFile), { recursive: true })
    const tmp = `${this.o.stateFile}.tmp`
    await writeFile(tmp, JSON.stringify(data))
    await rename(tmp, this.o.stateFile)
  }
}

function groupByParent(rels: string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const rel of rels) {
    const p = parentOf(rel)
    groups.set(p, [...(groups.get(p) ?? []), rel])
  }
  return groups
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false
  )
}

export function sha1File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha1')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}
