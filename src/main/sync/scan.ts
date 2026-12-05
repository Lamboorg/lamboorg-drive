import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { DriveItem } from '@shared/types'
import type { DriveProvider } from '../drive/provider'
import { isIgnored } from './ignore'
import { joinRel } from './paths'
import type { LocalEntry, LocalMap, RemoteEntry, RemoteMap } from './types'

export interface LocalScan {
  entries: LocalMap
  /** Files modified within the stability window: still being written, skipped this round. */
  busy: Set<string>
}

/** Walk the local sync folder. Symlinks and temp/lock files are skipped. */
export async function scanLocal(root: string, stableMs: number, now = Date.now()): Promise<LocalScan> {
  const entries: LocalMap = new Map()
  const busy = new Set<string>()

  async function walk(dirAbs: string, dirRel: string): Promise<void> {
    const dirents = await readdir(dirAbs, { withFileTypes: true })
    for (const d of dirents) {
      if (isIgnored(d.name)) continue
      const abs = join(dirAbs, d.name)
      const rel = joinRel(dirRel, d.name)
      if (d.isSymbolicLink()) continue
      let st
      try {
        st = await lstat(abs)
      } catch {
        continue // vanished while scanning; next round will see it
      }
      if (st.isDirectory()) {
        entries.set(rel, { type: 'folder', size: 0, mtimeMs: 0, ino: st.ino })
        await walk(abs, rel)
      } else if (st.isFile()) {
        if (now - st.mtimeMs < stableMs) busy.add(rel)
        entries.set(rel, { type: 'file', size: st.size, mtimeMs: st.mtimeMs, ino: st.ino })
      }
    }
  }

  await walk(root, '')
  return { entries, busy }
}

export interface RemoteScan {
  entries: RemoteMap
  /** Paths we can't handle safely (e.g. two items with the same name): never touched. */
  skip: Set<string>
}

/**
 * Recursively list the Proton folder. Any failed listing throws: a partial
 * view must never be mistaken for "those files were deleted".
 */
export async function scanRemote(provider: DriveProvider, rootRef: string, concurrency = 4): Promise<RemoteScan> {
  const entries: RemoteMap = new Map()
  const skip = new Set<string>()
  const queue: { ref: string; rel: string }[] = [{ ref: rootRef, rel: '' }]
  let failure: unknown = null
  let active = 0

  await new Promise<void>((resolve) => {
    const pump = () => {
      if (failure || (queue.length === 0 && active === 0)) return resolve()
      while (!failure && active < concurrency && queue.length) {
        const folder = queue.shift()!
        active++
        provider
          .list(folder.ref)
          .then(({ items }) => {
            const counts = new Map<string, number>()
            for (const item of items) counts.set(item.name, (counts.get(item.name) ?? 0) + 1)
            for (const item of items) {
              const rel = joinRel(folder.rel, item.name)
              // Proton Docs/Sheets can't be downloaded; duplicate names can't be mapped to one local file.
              if (item.mediaType?.startsWith('application/vnd.proton') || (counts.get(item.name) ?? 0) > 1) {
                skip.add(rel)
                continue
              }
              if (isIgnored(item.name)) continue
              entries.set(rel, toRemoteEntry(item, folder.ref))
              if (item.type === 'folder') queue.push({ ref: item.ref, rel })
            }
          })
          .catch((err) => {
            failure = err
          })
          .finally(() => {
            active--
            pump()
          })
      }
    }
    pump()
  })

  if (failure) throw failure
  return { entries, skip }
}

export function toRemoteEntry(item: DriveItem, parentRef: string): RemoteEntry {
  return {
    id: item.id,
    ref: item.ref,
    parentRef,
    name: item.name,
    type: item.type,
    size: item.size,
    mtime: item.modified,
    revision: item.revision,
    sha1: item.sha1
  }
}

export function toBaseLocal(l: LocalEntry) {
  return { size: l.size, mtimeMs: l.mtimeMs, ino: l.ino }
}

export function toBaseRemote(r: RemoteEntry) {
  return { id: r.id, size: r.size, mtime: r.mtime, revision: r.revision }
}
