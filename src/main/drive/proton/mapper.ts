import type { DriveItem } from '@shared/types'

/** Shape of a node as printed by `proton-drive ... --json` (Drive SDK NodeEntity). */
export interface CliNode {
  uid: string
  parentUid?: string
  name?: { ok: boolean; value?: string; error?: unknown }
  type: 'file' | 'folder' | 'album' | 'photo' | string
  mediaType?: string
  isShared?: boolean
  creationTime?: string
  modificationTime?: string
  trashTime?: string
  totalStorageSize?: number
  activeRevision?: {
    uid?: string
    claimedDigests?: { sha1?: string }
    creationTime?: string
    storageSize?: number
    claimedSize?: number
    claimedModificationTime?: string
  }
  folder?: { claimedModificationTime?: string }
  ownedBy?: { email?: string }
}

/** Matches Drive node uids (`volumeId~nodeId`). Same regex the CLI uses. */
export const UID_RE =
  /^([a-zA-Z0-9=_-]{88,108}|[a-zA-Z0-9_-]{22})~([a-zA-Z0-9=_-]{88,108}|[a-zA-Z0-9_-]{22})$/

/** The CLI splits paths on `/`; a literal slash in a name is written `\/`. */
export function escapeSegment(name: string): string {
  return name.replaceAll('/', '\\/')
}

export function nodeName(node: CliNode): string {
  if (node.name?.ok && node.name.value) return node.name.value
  const err = node.name?.error
  if (err && typeof err === 'object' && 'name' in err && typeof err.name === 'string' && err.name) {
    return err.name
  }
  return node.uid
}

/**
 * Any node can be addressed as `/my-files/<uid>`: the CLI resolves uid
 * segments directly, which is faster than walking names and immune to
 * renames. Falls back to a name path for anything that doesn't look like a uid.
 */
export function nodeRef(node: CliNode, parentRef: string): string {
  return UID_RE.test(node.uid) ? `/my-files/${node.uid}` : `${parentRef}/${escapeSegment(nodeName(node))}`
}

export function toItem(node: CliNode, ref: string): DriveItem {
  const isFolder = node.type === 'folder' || node.type === 'album'
  const rev = node.activeRevision
  return {
    id: node.uid,
    ref,
    name: nodeName(node),
    type: isFolder ? 'folder' : 'file',
    mediaType: node.mediaType,
    size: isFolder ? undefined : (rev?.claimedSize ?? rev?.storageSize ?? node.totalStorageSize),
    modified:
      rev?.claimedModificationTime ??
      rev?.creationTime ??
      node.folder?.claimedModificationTime ??
      node.modificationTime ??
      node.creationTime,
    created: node.creationTime,
    trashed: node.trashTime,
    isShared: node.isShared,
    owner: node.ownedBy?.email,
    revision: isFolder ? undefined : rev?.uid,
    sha1: isFolder ? undefined : rev?.claimedDigests?.sha1
  }
}

/** Find the first https URL stored under a `url` key anywhere in an object. */
export function findUrl(value: unknown, depth = 0): string | undefined {
  if (!value || typeof value !== 'object' || depth > 6) return undefined
  for (const [key, v] of Object.entries(value)) {
    if (key === 'url' && typeof v === 'string' && v.startsWith('https://')) return v
    const nested = findUrl(v, depth + 1)
    if (nested) return nested
  }
  return undefined
}
