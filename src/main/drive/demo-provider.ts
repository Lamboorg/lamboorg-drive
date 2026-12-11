import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type {
  AccountInfo,
  DriveItem,
  ItemKind,
  ItemRef,
  Listing,
  SharedListing,
  StorageInfo,
  TransferResult
} from '@shared/types'
import { DriveError } from '../errors'
import type { Cancellable, DownloadOptions, DriveProvider, UploadOptions } from './provider'

/**
 * Fake in-memory drive. Lets you click around (and work on the UI) without a
 * Proton account or the CLI installed. Nothing leaves your machine.
 */

interface DemoNode {
  id: string
  name: string
  type: ItemKind
  parentId: string | null
  size?: number
  mediaType?: string
  modified: string
  trashed?: string
  sharedByMe?: boolean
  sharedWithMe?: boolean
}

const ROOT_ID = 'root'
const SHARED_ROOT = 'shared-with-me'
const KB = 1024
const MB = 1024 * KB

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const MEDIA: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.zip': 'application/zip',
  '.kt': 'text/x-kotlin',
  '.flp': 'application/octet-stream'
}

export class DemoProvider implements DriveProvider {
  readonly mode = 'demo' as const
  private nodes = new Map<string, DemoNode>()
  private seq = 0

  constructor() {
    this.seed()
  }

  rootRef(): string {
    return `demo:${ROOT_ID}`
  }

  async nodeUid(_ref: string): Promise<string> {
    throw new DriveError('Docs and Sheets need a Proton account. Turn off demo mode to use them.', 'CLI_ERROR')
  }

  async account(): Promise<AccountInfo> {
    return { mode: 'demo', email: 'demo@lamboorg.drive', displayName: 'Demo' }
  }

  async storage(): Promise<StorageInfo> {
    let used = 0
    for (const n of this.nodes.values()) used += n.size ?? 0
    return { usedBytes: used + 13 * 1024 * MB, totalBytes: 500 * 1024 * MB }
  }

  async list(ref: string): Promise<Listing> {
    await sleep(120)
    const folder = this.get(ref)
    if (folder.type !== 'folder') throw new DriveError('Not a folder', 'CLI_ERROR')
    const items = this.children(folder.id).map((n) => this.toItem(n))
    return { folder: { id: folder.id, ref, name: folder.name }, items }
  }

  async shared(): Promise<SharedListing> {
    await sleep(120)
    const all = [...this.nodes.values()].filter((n) => !n.trashed)
    return {
      byMe: all.filter((n) => n.sharedByMe).map((n) => this.toItem(n)),
      withMe: all.filter((n) => n.parentId === SHARED_ROOT).map((n) => this.toItem(n))
    }
  }

  async trash(): Promise<DriveItem[]> {
    await sleep(100)
    return [...this.nodes.values()].filter((n) => n.trashed).map((n) => this.toItem(n))
  }

  async createFolder(parentRef: string, name: string): Promise<void> {
    await sleep(150)
    const parent = this.get(parentRef)
    this.assertFreeName(parent.id, name)
    this.add({ name, type: 'folder', parentId: parent.id })
  }

  async rename(item: ItemRef, newName: string): Promise<void> {
    await sleep(120)
    const node = this.get(item.ref)
    this.assertFreeName(node.parentId, newName, node.id)
    node.name = newName
    node.modified = new Date().toISOString()
  }

  async move(items: ItemRef[], targetRef: string): Promise<void> {
    await sleep(150)
    const target = this.get(targetRef)
    for (const item of items) {
      const node = this.get(item.ref)
      if (node.id === target.id || this.isAncestor(node.id, target.id)) {
        throw new DriveError(`Can't move "${node.name}" into itself`, 'CLI_ERROR')
      }
      this.assertFreeName(target.id, node.name, node.id)
      node.parentId = target.id
    }
  }

  async trashItems(items: ItemRef[]): Promise<void> {
    await sleep(120)
    const now = new Date().toISOString()
    for (const item of items) this.get(item.ref).trashed = now
  }

  async restore(items: ItemRef[]): Promise<void> {
    await sleep(120)
    for (const item of items) delete this.get(item.ref).trashed
  }

  async deleteForever(items: ItemRef[]): Promise<void> {
    await sleep(120)
    for (const item of items) this.removeTree(this.get(item.ref).id)
  }

  async emptyTrash(): Promise<void> {
    await sleep(150)
    for (const n of [...this.nodes.values()]) if (n.trashed) this.removeTree(n.id)
  }

  async shareLink(item: ItemRef): Promise<string> {
    await sleep(200)
    const node = this.get(item.ref)
    node.sharedByMe = true
    return `https://drive.proton.me/urls/DEMO-${node.id}#lamboorg`
  }

  upload(localPaths: string[], parentRef: string, opts: UploadOptions): Cancellable<TransferResult> {
    let cancelled = false
    const promise = (async () => {
      const parent = this.get(parentRef)
      const result: TransferResult = { transferredItems: 0, transferredBytes: 0, skippedItems: 0, failedItems: 0 }
      let total = 0
      for (const p of localPaths) total += sizeOf(p)
      await sleep(Math.min(2500, 400 + total / (8 * MB)))
      if (cancelled) throw new DriveError('Cancelled', 'CANCELLED')
      for (const p of localPaths) this.importLocal(p, parent.id, opts, result)
      return result
    })()
    return { promise, cancel: () => (cancelled = true) }
  }

  download(items: ItemRef[], localDir: string, opts: DownloadOptions): Cancellable<TransferResult> {
    let cancelled = false
    const promise = (async () => {
      await sleep(500)
      if (cancelled) throw new DriveError('Cancelled', 'CANCELLED')
      const result: TransferResult = { transferredItems: 0, transferredBytes: 0, skippedItems: 0, failedItems: 0 }
      mkdirSync(localDir, { recursive: true })
      for (const item of items) this.exportNode(this.get(item.ref), localDir, opts, result)
      return result
    })()
    return { promise, cancel: () => (cancelled = true) }
  }

  dispose(): void {}

  // ---------------------------------------------------------------- helpers

  private get(ref: string): DemoNode {
    const id = ref.startsWith('demo:') ? ref.slice(5) : ref
    const node = this.nodes.get(id)
    if (!node) throw new DriveError('Item not found', 'CLI_ERROR')
    return node
  }

  private children(parentId: string): DemoNode[] {
    return [...this.nodes.values()].filter((n) => n.parentId === parentId && !n.trashed)
  }

  private toItem(n: DemoNode): DriveItem {
    return {
      id: n.id,
      ref: `demo:${n.id}`,
      name: n.name,
      type: n.type,
      mediaType: n.mediaType,
      size: n.type === 'file' ? n.size : undefined,
      modified: n.modified,
      created: n.modified,
      trashed: n.trashed,
      isShared: n.sharedByMe || n.sharedWithMe,
      owner: n.sharedWithMe ? 'friend@proton.me' : 'demo@lamboorg.drive'
    }
  }

  private add(partial: Partial<DemoNode> & Pick<DemoNode, 'name' | 'type' | 'parentId'>): DemoNode {
    const id = `n${++this.seq}`
    const node: DemoNode = {
      id,
      modified: new Date().toISOString(),
      mediaType: partial.type === 'file' ? MEDIA[extname(partial.name).toLowerCase()] : undefined,
      ...partial
    }
    this.nodes.set(id, node)
    return node
  }

  private assertFreeName(parentId: string | null, name: string, exceptId?: string): void {
    const clash = [...this.nodes.values()].some(
      (n) => n.parentId === parentId && n.name === name && n.id !== exceptId && !n.trashed
    )
    if (clash) throw new DriveError(`"${name}" already exists here`, 'CLI_ERROR')
  }

  private isAncestor(ancestorId: string, id: string): boolean {
    let cur = this.nodes.get(id)
    while (cur?.parentId) {
      if (cur.parentId === ancestorId) return true
      cur = this.nodes.get(cur.parentId)
    }
    return false
  }

  private removeTree(id: string): void {
    for (const child of [...this.nodes.values()].filter((n) => n.parentId === id)) this.removeTree(child.id)
    this.nodes.delete(id)
  }

  private uniqueName(parentId: string, name: string): string {
    const ext = extname(name)
    const stem = name.slice(0, name.length - ext.length)
    let candidate = name
    for (let i = 1; [...this.nodes.values()].some((n) => n.parentId === parentId && n.name === candidate); i++) {
      candidate = `${stem} (${i})${ext}`
    }
    return candidate
  }

  private importLocal(path: string, parentId: string, opts: UploadOptions, result: TransferResult): void {
    const st = statSync(path)
    let name = basename(path)
    const existing = [...this.nodes.values()].find((n) => n.parentId === parentId && n.name === name && !n.trashed)
    if (st.isDirectory()) {
      const folder = existing?.type === 'folder' ? existing : this.add({ name, type: 'folder', parentId })
      result.transferredItems++
      for (const child of readdirSync(path)) this.importLocal(join(path, child), folder.id, opts, result)
      return
    }
    if (existing) {
      if (opts.conflict === 'skip') {
        result.skippedItems++
        return
      }
      if (opts.conflict === 'create-new-revision') {
        existing.size = st.size
        existing.modified = new Date().toISOString()
        result.transferredItems++
        result.transferredBytes += st.size
        return
      }
      name = this.uniqueName(parentId, name)
    }
    this.add({ name, type: 'file', parentId, size: st.size })
    result.transferredItems++
    result.transferredBytes += st.size
  }

  private exportNode(node: DemoNode, dir: string, opts: DownloadOptions, result: TransferResult): void {
    let target = join(dir, node.name)
    if (existsSync(target) && opts.conflict === 'rename' && node.type === 'file') {
      const ext = extname(node.name)
      const stem = node.name.slice(0, node.name.length - ext.length)
      for (let i = 1; existsSync(target); i++) target = join(dir, `${stem} (${i})${ext}`)
    }
    if (node.type === 'folder') {
      mkdirSync(target, { recursive: true })
      for (const child of this.children(node.id)) this.exportNode(child, target, opts, result)
      return
    }
    const body = `Lamboorg Drive demo file\n\n${node.name}\nThis is placeholder content. Switch to your Proton account in Settings to work with real files.\n`
    writeFileSync(target, body)
    result.transferredItems++
    result.transferredBytes += body.length
  }

  private seed(): void {
    this.nodes.set(ROOT_ID, { id: ROOT_ID, name: 'My files', type: 'folder', parentId: null, modified: ago(0) })
    this.nodes.set(SHARED_ROOT, {
      id: SHARED_ROOT,
      name: 'Shared with me',
      type: 'folder',
      parentId: null,
      modified: ago(0)
    })

    const docs = this.add({ name: 'Documents', type: 'folder', parentId: ROOT_ID, modified: ago(60 * 3) })
    const photos = this.add({ name: 'Photos', type: 'folder', parentId: ROOT_ID, modified: ago(60 * 26) })
    const projects = this.add({
      name: 'Projects',
      type: 'folder',
      parentId: ROOT_ID,
      modified: ago(60 * 50),
      sharedByMe: true
    })

    const files: [string, number, number, boolean?][] = [
      ['Project proposal.pdf', 2.4 * MB, 35],
      ['Weekend in the Alps.jpg', 8.6 * MB, 122],
      ['Budget 2026.xlsx', 148 * KB, 60 * 20],
      ['Brand guidelines.pdf', 12.8 * MB, 60 * 24 * 3, true],
      ['Meeting notes.md', 24 * KB, 60 * 24 * 4],
      ['Reading list.pdf', 3.1 * MB, 60 * 24 * 9]
    ]
    for (const [name, size, minutes, shared] of files) {
      this.add({ name, type: 'file', parentId: ROOT_ID, size: Math.round(size), modified: ago(minutes), sharedByMe: shared })
    }

    for (const [name, size, minutes] of [
      ['Lease agreement.pdf', 1.2 * MB, 60 * 24 * 40],
      ['Study notes.md', 86 * KB, 60 * 5],
      ['Tax return 2025.pdf', 640 * KB, 60 * 24 * 90],
      ['Resume.docx', 210 * KB, 60 * 24 * 12]
    ] as const) {
      this.add({ name, type: 'file', parentId: docs.id, size: Math.round(size), modified: ago(minutes) })
    }
    for (const [name, size, minutes] of [
      ['Sunset.jpg', 6.4 * MB, 60 * 26],
      ['Mountain trail.jpg', 5.1 * MB, 60 * 24 * 6],
      ['Screenshot.png', 2.2 * MB, 60 * 24 * 2]
    ] as const) {
      this.add({ name, type: 'file', parentId: photos.id, size: Math.round(size), modified: ago(minutes) })
    }
    const ultra = this.add({ name: 'Website', type: 'folder', parentId: projects.id, modified: ago(60 * 8) })
    this.add({ name: 'index.html', type: 'file', parentId: ultra.id, size: 18 * KB, modified: ago(60 * 8) })
    this.add({ name: 'Track demo.flp', type: 'file', parentId: projects.id, size: 44 * MB, modified: ago(60 * 30) })
    this.add({ name: 'Main.kt', type: 'file', parentId: projects.id, size: 12 * KB, modified: ago(60 * 24 * 5) })

    for (const name of ['Design team', 'Family', 'Freelance']) {
      const f = this.add({ name, type: 'folder', parentId: SHARED_ROOT, sharedWithMe: true, modified: ago(60 * 24) })
      this.add({ name: `${name} notes.md`, type: 'file', parentId: f.id, size: 9 * KB, sharedWithMe: true })
    }

    for (const [name, size, minutes] of [
      ['Old proposal.pdf', 1.1 * MB, 40],
      ['Unused photo.jpg', 4.3 * MB, 60 * 22],
      ['Budget Draft.xlsx', 96 * KB, 60 * 24 * 3]
    ] as const) {
      this.add({ name, type: 'file', parentId: ROOT_ID, size: Math.round(size), modified: ago(minutes), trashed: ago(minutes) })
    }
  }
}

function sizeOf(path: string): number {
  try {
    const st = statSync(path)
    if (!st.isDirectory()) return st.size
    return readdirSync(path).reduce((sum, child) => sum + sizeOf(join(path, child)), 0)
  } catch {
    return 0
  }
}
