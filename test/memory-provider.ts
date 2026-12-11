import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { DriveItem, ItemRef, Listing, TransferResult } from '../src/shared/types'
import type { Cancellable, DownloadOptions, DriveProvider, UploadOptions } from '../src/main/drive/provider'

interface MNode {
  id: string
  name: string
  type: 'file' | 'folder'
  parentId: string | null
  content?: Buffer
  mtime?: string
  revision?: string
  trashed?: boolean
}

const done = <T>(value: T): Cancellable<T> => ({ promise: Promise.resolve(value), cancel: () => {} })
const sha1 = (b: Buffer) => createHash('sha1').update(b).digest('hex')

/** An in-memory "Proton Drive" with revisions and SHA-1s, for sync tests. */
export class MemoryProvider implements DriveProvider {
  readonly mode = 'proton' as const
  nodes = new Map<string, MNode>()
  failList = false
  uploads = 0
  downloads = 0
  private seq = 0
  private rev = 0

  constructor() {
    this.nodes.set('root', { id: 'root', name: '', type: 'folder', parentId: null })
  }

  rootRef = () => 'mem:root'
  nodeUid = async (ref: string) => ref
  account = async () => ({ mode: 'proton' as const })
  storage = async () => ({})
  shared = async () => ({ byMe: [], withMe: [] })
  trash = async () => [...this.nodes.values()].filter((n) => n.trashed).map((n) => this.item(n))
  shareLink = async () => 'https://example.invalid'
  restore = async () => {}
  deleteForever = async () => {}
  emptyTrash = async () => {}
  dispose = () => {}

  async list(ref: string): Promise<Listing> {
    if (this.failList) throw new Error('network down')
    const folder = this.node(ref)
    return { folder: { id: folder.id, ref, name: folder.name }, items: this.children(folder.id).map((n) => this.item(n)) }
  }

  async createFolder(parentRef: string, name: string): Promise<void> {
    const parent = this.node(parentRef)
    if (this.children(parent.id).some((c) => c.name === name)) throw new Error('A file or folder with that name already exists')
    this.add({ name, type: 'folder', parentId: parent.id })
  }

  async rename(item: ItemRef, newName: string): Promise<void> {
    this.node(item.ref).name = newName
  }

  async move(items: ItemRef[], targetRef: string): Promise<void> {
    const target = this.node(targetRef)
    for (const i of items) this.node(i.ref).parentId = target.id
  }

  async trashItems(items: ItemRef[]): Promise<void> {
    for (const i of items) this.node(i.ref).trashed = true
  }

  upload(paths: string[], parentRef: string, _opts: UploadOptions): Cancellable<TransferResult> {
    const parent = this.node(parentRef)
    let bytes = 0
    for (const p of paths) {
      const st = statSync(p)
      const name = basename(p)
      const existing = this.children(parent.id).find((c) => c.name === name)
      if (st.isDirectory()) {
        const folder = existing ?? this.add({ name, type: 'folder', parentId: parent.id })
        void this.upload(readdirSync(p).map((c) => join(p, c)), `mem:${folder.id}`, _opts)
        continue
      }
      const content = readFileSync(p)
      bytes += content.length
      this.uploads++
      if (existing && existing.type === 'file') {
        existing.content = content
        existing.mtime = st.mtime.toISOString()
        existing.revision = `r${++this.rev}`
      } else {
        this.add({ name, type: 'file', parentId: parent.id, content, mtime: st.mtime.toISOString(), revision: `r${++this.rev}` })
      }
    }
    return done({ transferredItems: paths.length, transferredBytes: bytes, skippedItems: 0, failedItems: 0 })
  }

  download(items: ItemRef[], dir: string, _opts: DownloadOptions): Cancellable<TransferResult> {
    mkdirSync(dir, { recursive: true })
    const write = (n: MNode, into: string) => {
      const target = join(into, n.name)
      if (n.type === 'folder') {
        mkdirSync(target, { recursive: true })
        for (const c of this.children(n.id)) write(c, target)
        return
      }
      writeFileSync(target, n.content ?? Buffer.alloc(0))
      if (n.mtime) utimesSync(target, new Date(n.mtime), new Date(n.mtime))
      this.downloads++
    }
    for (const i of items) write(this.node(i.ref), dir)
    return done({ transferredItems: items.length, transferredBytes: 0, skippedItems: 0, failedItems: 0 })
  }

  // ---------------------------------------------------------------- test helpers

  /** Create/overwrite a file at a path like "a/b/c.txt" (folders are created). */
  put(path: string, content: string, mtime = new Date()): void {
    const parts = path.split('/')
    let parent = 'root'
    for (const folder of parts.slice(0, -1)) {
      let f = this.children(parent).find((c) => c.name === folder)
      if (!f) f = this.add({ name: folder, type: 'folder', parentId: parent })
      parent = f.id
    }
    const name = parts.at(-1)!
    const existing = this.children(parent).find((c) => c.name === name)
    const fields = { content: Buffer.from(content), mtime: mtime.toISOString(), revision: `r${++this.rev}` }
    if (existing) Object.assign(existing, fields)
    else this.add({ name, type: 'file', parentId: parent, ...fields })
  }

  find(path: string): MNode | undefined {
    let parent = 'root'
    let node: MNode | undefined
    for (const part of path.split('/')) {
      node = this.children(parent).find((c) => c.name === part)
      if (!node) return undefined
      parent = node.id
    }
    return node
  }

  read(path: string): string | undefined {
    return this.find(path)?.content?.toString()
  }

  trashedNames(): string[] {
    return [...this.nodes.values()].filter((n) => n.trashed).map((n) => n.name)
  }

  // ---------------------------------------------------------------- internals

  private node(ref: string): MNode {
    const n = this.nodes.get(ref.replace(/^mem:/, ''))
    if (!n || n.trashed) throw new Error(`Node not found: ${ref}`)
    return n
  }

  private children(parentId: string): MNode[] {
    return [...this.nodes.values()].filter((n) => n.parentId === parentId && !n.trashed)
  }

  private add(n: Omit<MNode, 'id'>): MNode {
    const node = { id: `n${++this.seq}`, ...n }
    this.nodes.set(node.id, node)
    return node
  }

  private item(n: MNode): DriveItem {
    return {
      id: n.id,
      ref: `mem:${n.id}`,
      name: n.name,
      type: n.type,
      size: n.type === 'file' ? n.content?.length ?? 0 : undefined,
      modified: n.mtime,
      revision: n.revision,
      sha1: n.content ? sha1(n.content) : undefined
    }
  }
}
