import type { BaseEntry, BaseMap, LocalEntry, LocalMap, Op, RemoteEntry, RemoteMap, RenameOp } from './types'
import { byDepthThenName, depth, isWithin, parentOf } from './paths'

/**
 * The pure decision logic of the sync engine. No I/O happens here, which
 * keeps the safety rules easy to read and to unit test.
 *
 * For every path we look at three things: the local entry, the remote entry
 * and the base (both sides at the last successful sync). Comparing each side
 * with the base tells us which side changed:
 *
 *   local \ remote │ same            changed/new        deleted
 *   ───────────────┼─────────────────────────────────────────────────────────
 *   same           │ –               download           trash local (recoverable)
 *   changed/new    │ upload          compare → adopt    upload (re-create)
 *                  │                 or keep both
 *   deleted        │ trash remote    download (keep     forget
 *                  │ (Proton trash)  the newer edit)
 *
 * A file that is merely *missing* without a base entry is never a deletion:
 * on a first sync nothing can be deleted at all.
 */

type SideState = 'absent' | 'new' | 'same' | 'changed' | 'deleted'

export function sameLocal(l: LocalEntry, b: BaseEntry | undefined): boolean {
  if (!b?.local || b.type !== l.type) return false
  if (l.type === 'folder') return true
  return l.size === b.local.size && Math.floor(l.mtimeMs) === Math.floor(b.local.mtimeMs)
}

export function sameRemote(r: RemoteEntry, b: BaseEntry | undefined): boolean {
  if (!b?.remote || b.type !== r.type || r.id !== b.remote.id) return false
  if (r.type === 'folder') return true
  if (r.revision && b.remote.revision) return r.revision === b.remote.revision
  return r.size === b.remote.size && r.mtime === b.remote.mtime
}

function localState(l: LocalEntry | undefined, b: BaseEntry | undefined): SideState {
  if (!l) return b?.local ? 'deleted' : 'absent'
  if (!b?.local) return 'new'
  return sameLocal(l, b) ? 'same' : 'changed'
}

function remoteState(r: RemoteEntry | undefined, b: BaseEntry | undefined): SideState {
  if (!r) return b?.remote ? 'deleted' : 'absent'
  if (!b?.remote) return 'new'
  return sameRemote(r, b) ? 'same' : 'changed'
}

const isEdit = (s: SideState) => s === 'new' || s === 'changed'

export interface PlanOptions {
  /** Paths that are still being written locally: leave them (and their folders) alone this round. */
  busy?: Set<string>
}

export function plan(local: LocalMap, remote: RemoteMap, base: BaseMap, opts: PlanOptions = {}): Op[] {
  const busy = opts.busy ?? new Set<string>()
  const paths = [...new Set([...local.keys(), ...remote.keys(), ...base.keys()])].sort(byDepthThenName)
  const ops: Op[] = []

  for (const rel of paths) {
    if (busy.has(rel)) continue
    const l = local.get(rel)
    const r = remote.get(rel)
    const b = base.get(rel)

    if (l && r && l.type !== r.type) {
      ops.push({ op: 'type-clash', rel })
      continue
    }

    const type = (l ?? r ?? b)!.type
    const ls = localState(l, b)
    const rs = remoteState(r, b)

    if (type === 'folder') {
      if (l && r) {
        if (!b?.local || !b.remote || b.remote.id !== r.id) ops.push({ op: 'adopt', rel })
      } else if (l && !r) {
        ops.push(rs === 'deleted' ? { op: 'trash-local', rel } : { op: 'mkdir-remote', rel })
      } else if (!l && r) {
        ops.push(ls === 'deleted' ? { op: 'trash-remote', rel } : { op: 'mkdir-local', rel })
      } else if (b) {
        ops.push({ op: 'forget', rel })
      }
      continue
    }

    // ---- files
    if (ls === 'same' && rs === 'same') continue
    if (isEdit(ls) && isEdit(rs)) ops.push({ op: 'compare', rel })
    else if (isEdit(ls)) ops.push({ op: 'upload', rel }) // remote same, absent or deleted
    else if (isEdit(rs)) ops.push({ op: 'download', rel }) // local same, absent or deleted
    else if (ls === 'deleted' && rs === 'same') ops.push({ op: 'trash-remote', rel })
    else if (ls === 'same' && rs === 'deleted') ops.push({ op: 'trash-local', rel })
    else if (ls === 'same' && rs === 'absent') ops.push({ op: 'upload', rel }) // half-recorded base
    else if (ls === 'absent' && rs === 'same') ops.push({ op: 'download', rel })
    else if (b) ops.push({ op: 'forget', rel }) // gone everywhere
  }

  return collapseFolderDeletes(ops, busy)
}

/**
 * A folder deleted on one side is only deleted on the other side as a whole
 * if *everything* inside it would be deleted anyway. If anything inside was
 * edited (or is still being written), the folder is kept/re-created instead
 * so that edit survives.
 */
function collapseFolderDeletes(ops: Op[], busy: Set<string>): Op[] {
  const result = [...ops]
  const folderDeletes = result
    .filter((o) => o.op === 'trash-local' || o.op === 'trash-remote')
    .sort((a, b) => depth(b.rel) - depth(a.rel)) // deepest first

  for (const del of folderDeletes) {
    const inside = result.filter((o) => o !== del && isWithin(o.rel, del.rel))
    if (inside.length === 0 && ![...busy].some((p) => isWithin(p, del.rel))) continue
    const allGone =
      inside.every((o) => o.op === del.op || o.op === 'forget') && ![...busy].some((p) => isWithin(p, del.rel))
    const idx = result.indexOf(del)
    if (allGone) {
      // One operation for the whole folder; the children go with it.
      for (const child of inside) result.splice(result.indexOf(child), 1)
    } else {
      // Keep the folder: re-create it on the side where it disappeared.
      result[idx] = del.op === 'trash-local' ? { op: 'mkdir-remote', rel: del.rel } : { op: 'mkdir-local', rel: del.rel }
    }
  }
  return result
}

/**
 * Renames/moves. Remote ones are exact (node ids are stable). Local ones are
 * matched by inode plus identical size and mtime. Only the top-most moved
 * folder is reported; its children move with it. If both sides moved the
 * same item, nothing is reported and the normal rules keep both copies.
 */
export function detectRenames(local: LocalMap, remote: RemoteMap, base: BaseMap): RenameOp[] {
  const remoteById = new Map<string, string>()
  for (const [rel, r] of remote) remoteById.set(r.id, rel)
  const localByIno = new Map<number, string>()
  for (const [rel, l] of local) if (l.ino) localByIno.set(l.ino, rel)

  const candidates: RenameOp[] = []
  for (const [rel, b] of base) {
    if (b.remote) {
      const r = remote.get(rel)
      if (!r || r.id !== b.remote.id) {
        const to = remoteById.get(b.remote.id)
        if (to !== undefined && to !== rel && !base.has(to) && remote.get(to)!.type === b.type) {
          candidates.push({ apply: 'local', from: rel, to })
        }
      }
    }
    if (b.local?.ino) {
      const l = local.get(rel)
      if (!l || l.ino !== b.local.ino) {
        const to = localByIno.get(b.local.ino)
        const lt = to !== undefined ? local.get(to) : undefined
        const sameFile =
          lt && lt.type === b.type && (b.type === 'folder' || (lt.size === b.local.size && Math.floor(lt.mtimeMs) === Math.floor(b.local.mtimeMs)))
        if (to !== undefined && to !== rel && !base.has(to) && sameFile) {
          candidates.push({ apply: 'remote', from: rel, to })
        }
      }
    }
  }

  // Both sides moved the same thing differently → ambiguous, skip.
  const both = new Set(
    candidates.filter((c) => candidates.some((d) => d !== c && d.from === c.from && d.apply !== c.apply)).map((c) => c.from)
  )
  const clean = candidates.filter((c) => !both.has(c.from))

  // Drop children whose move is implied by their parent's move.
  const top = clean.filter(
    (c) =>
      !clean.some(
        (p) => p !== c && p.apply === c.apply && isWithin(c.from, p.from) && c.from !== p.from && c.to === p.to + c.from.slice(p.from.length)
      )
  )

  // Parents before children (by target depth), so a file moved into a renamed folder comes after it.
  return top.sort((a, b) => depth(a.to) - depth(b.to) || depth(a.from) - depth(b.from))
}

/** Checked right before applying each rename, against the maps as they are *now*. */
export function renameAllowed(r: RenameOp, local: LocalMap, remote: RemoteMap): boolean {
  const parent = parentOf(r.to)
  if (r.apply === 'local') {
    return local.has(r.from) && !local.has(r.to) && (parent === '' || local.get(parent)?.type === 'folder')
  }
  return remote.has(r.from) && !remote.has(r.to) && (parent === '' || remote.get(parent)?.type === 'folder')
}

/** How many tracked files a set of delete operations would remove (folders count their contents). */
export function countDeletes(ops: Op[], base: BaseMap): { local: number; remote: number; examples: string[] } {
  let localCount = 0
  let remoteCount = 0
  const examples: string[] = []
  for (const o of ops) {
    if (o.op !== 'trash-local' && o.op !== 'trash-remote') continue
    let files = 0
    for (const [rel, b] of base) if (b.type === 'file' && isWithin(rel, o.rel)) files++
    if (files === 0) files = 1
    if (o.op === 'trash-local') localCount += files
    else remoteCount += files
    if (examples.length < 6) examples.push(o.rel)
  }
  return { local: localCount, remote: remoteCount, examples }
}
