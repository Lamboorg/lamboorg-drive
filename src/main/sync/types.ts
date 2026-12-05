import type { ItemKind } from '@shared/types'

/** A file or folder found in the local sync folder. Keys are POSIX paths relative to the root. */
export interface LocalEntry {
  type: ItemKind
  size: number
  mtimeMs: number
  ino: number
}

/** A file or folder found in the Proton folder being synced. */
export interface RemoteEntry {
  id: string
  ref: string
  parentRef: string
  name: string
  type: ItemKind
  size?: number
  /** ISO time: the file's own modification time (stored by the CLI on upload). */
  mtime?: string
  /** Active revision id, changes on every upload. */
  revision?: string
  sha1?: string
}

/**
 * What both sides looked like the last time they were in sync. Comparing the
 * current state of each side with this snapshot tells us *which side changed*:
 * that is what makes two-way sync safe (a missing file only counts as
 * "deleted" if we saw it before).
 */
export interface BaseEntry {
  type: ItemKind
  local?: { size: number; mtimeMs: number; ino: number }
  remote?: { id: string; size?: number; mtime?: string; revision?: string }
  sha1?: string
}

export type LocalMap = Map<string, LocalEntry>
export type RemoteMap = Map<string, RemoteEntry>
export type BaseMap = Map<string, BaseEntry>

export type Op =
  | { op: 'upload'; rel: string }
  | { op: 'download'; rel: string }
  | { op: 'mkdir-local'; rel: string }
  | { op: 'mkdir-remote'; rel: string }
  | { op: 'trash-local'; rel: string }
  | { op: 'trash-remote'; rel: string }
  /** Both sides changed: compare content, then adopt or keep both. */
  | { op: 'compare'; rel: string }
  /** Different kinds (file vs folder) at the same path: move the local one aside, take the remote one. */
  | { op: 'type-clash'; rel: string }
  /** Both sides already match: just remember it. */
  | { op: 'adopt'; rel: string }
  /** Gone on both sides: forget it. */
  | { op: 'forget'; rel: string }

/** A rename/move detected on one side, to be replayed on the other side. */
export interface RenameOp {
  /** Where the rename has to be applied. */
  apply: 'local' | 'remote'
  from: string
  to: string
}
