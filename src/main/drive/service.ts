import { app, BrowserWindow, clipboard, dialog, shell } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import type {
  BackendMode,
  BackendStatus,
  DriveItem,
  ItemRef,
  Listing,
  RecentEntry,
  SharedListing,
  SignInEvent,
  StorageInfo,
  TransferKind
} from '@shared/types'
import { DriveError } from '../errors'
import { SyncManager } from '../sync/manager'
import { getSettings, updateSettings } from '../settings'
import { openSignInWindow, closeSignInWindow } from '../windows/signin'
import { DemoProvider } from './demo-provider'
import { OfflineStore, RecentStore } from './local-state'
import { findCli, ProtonCli } from './proton/cli'
import { ProtonProvider } from './proton/provider'
import type { Cancellable, DriveProvider } from './provider'
import { TransferManager } from './transfers'

type Emit = (channel: string, payload: unknown) => void

/**
 * The single entry point the IPC layer talks to. Owns the active provider,
 * transfers, offline copies and recent history.
 */
export class DriveService {
  readonly transfers = new TransferManager()
  readonly sync: SyncManager
  private provider: DriveProvider | null = null
  private demo: DemoProvider | null = null
  private proton: ProtonProvider | null = null
  private protonBin: string | null = null
  private offlineStores = new Map<BackendMode, OfflineStore>()
  private recentStores = new Map<BackendMode, RecentStore>()
  private signIn: Cancellable<void> | null = null

  constructor(private emit: Emit) {
    this.transfers.on('change', (list) => this.emit('transfers:changed', list))
    this.sync = new SyncManager(() => this.provider, emit)
  }

  // ------------------------------------------------------------- backend

  async status(): Promise<BackendStatus> {
    const status = await this.computeStatus()
    this.sync.refresh() // start/stop background sync for the new state
    return status
  }

  private async computeStatus(): Promise<BackendStatus> {
    const settings = getSettings()

    if (settings.mode === 'demo') {
      this.demo ??= new DemoProvider()
      this.provider = this.demo
      return { state: 'ready', account: await this.demo.account() }
    }

    const bin = findCli(settings.cliPath)
    if (!bin) {
      this.provider = null
      return { state: 'no-cli' }
    }
    if (!this.proton || this.protonBin !== bin) {
      this.proton = new ProtonProvider(new ProtonCli(bin, app.getPath('userData')))
      this.protonBin = bin
    }
    try {
      const account = await this.proton.account()
      this.provider = this.proton
      return { state: 'ready', account }
    } catch (err) {
      this.provider = null
      if (err instanceof DriveError && err.code === 'AUTH_REQUIRED') {
        return { state: 'signed-out', cliPath: bin, cliVersion: await this.proton.cliVersion() }
      }
      return { state: 'error', message: err instanceof Error ? err.message : String(err), cliPath: bin }
    }
  }

  async setMode(mode: BackendMode): Promise<BackendStatus> {
    updateSettings({ mode })
    return this.status()
  }

  async pickCli(win: BrowserWindow | null): Promise<BackendStatus> {
    const opts: Electron.OpenDialogOptions = {
      title: 'Locate the proton-drive binary',
      defaultPath: join(homedir(), '.local', 'bin'),
      properties: ['openFile', 'showHiddenFiles']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return this.status()
    const path = res.filePaths[0]
    if (!findCli(path)) throw new DriveError('That file is not executable. Run: chmod +x ' + path, 'NO_CLI')
    updateSettings({ cliPath: path, mode: 'proton' })
    return this.status()
  }

  async resetCliPath(): Promise<BackendStatus> {
    updateSettings({ cliPath: null })
    return this.status()
  }

  startSignIn(inApp: boolean): void {
    if (!this.proton) throw new DriveError('proton-drive CLI not found', 'NO_CLI')
    this.signIn?.cancel()
    const send = (e: SignInEvent) => this.emit('signin:event', e)
    const handle = this.proton.signIn((url) => {
      send({ type: 'url', url })
      if (inApp) openSignInWindow(url, () => this.cancelSignIn())
      else void shell.openExternal(url)
    })
    this.signIn = handle
    handle.promise
      .then(() => {
        closeSignInWindow()
        send({ type: 'done' })
      })
      .catch((err: unknown) => {
        closeSignInWindow()
        if (err instanceof DriveError && err.code === 'CANCELLED') return
        send({ type: 'error', message: err instanceof Error ? err.message : String(err) })
      })
      .finally(() => {
        if (this.signIn === handle) this.signIn = null
      })
  }

  cancelSignIn(): void {
    this.signIn?.cancel()
    this.signIn = null
    closeSignInWindow()
  }

  async signOut(): Promise<BackendStatus> {
    if (getSettings().mode === 'demo') return this.setMode('proton')
    await this.proton?.signOut()
    this.recent('proton').clear()
    return this.status()
  }

  // ------------------------------------------------------------- browsing

  rootRef(): string {
    return this.require().rootRef()
  }

  nodeUid(ref: string): Promise<string> {
    return this.require().nodeUid(ref)
  }

  async list(ref: string): Promise<Listing> {
    const listing = await this.require().list(ref)
    const items = this.offline().annotate(listing.items).map((i) => ({ ...i, synced: this.sync.isTracked(i.id) }))
    return { ...listing, items }
  }

  async shared(): Promise<SharedListing> {
    const s = await this.require().shared()
    return { byMe: this.offline().annotate(s.byMe), withMe: this.offline().annotate(s.withMe) }
  }

  async trash(): Promise<DriveItem[]> {
    return this.require().trash()
  }

  async recentList(): Promise<RecentEntry[]> {
    this.require()
    const offline = this.offline()
    return this.recent().list().map((e) => ({ ...e, item: { ...e.item, offline: offline.has(e.item.id) } }))
  }

  storage(): Promise<StorageInfo> {
    return this.require().storage()
  }

  // ------------------------------------------------------------- mutations

  createFolder(parentRef: string, name: string): Promise<void> {
    return this.require().createFolder(parentRef, validName(name)).then(() => this.sync.trigger(3000))
  }

  rename(item: ItemRef, newName: string): Promise<void> {
    return this.require().rename(item, validName(newName)).then(() => this.sync.trigger(3000))
  }

  move(items: ItemRef[], targetRef: string): Promise<void> {
    return this.require().move(items, targetRef).then(() => this.sync.trigger(3000))
  }

  async trashItems(items: ItemRef[]): Promise<void> {
    await this.require().trashItems(items)
    this.sync.trigger(3000)
  }

  restore(items: ItemRef[]): Promise<void> {
    return this.require().restore(items).then(() => this.sync.trigger(3000))
  }

  async deleteForever(items: ItemRef[]): Promise<void> {
    await this.require().deleteForever(items)
    this.recent().forget(items.map((i) => i.id))
  }

  emptyTrash(): Promise<void> {
    return this.require().emptyTrash().then(() => this.sync.trigger(3000))
  }

  async shareLink(item: ItemRef): Promise<string> {
    const url = await this.require().shareLink(item)
    clipboard.writeText(url)
    return url
  }

  // ------------------------------------------------------------- transfers

  async pickAndUpload(win: BrowserWindow | null, parentRef: string, kind: 'files' | 'folder'): Promise<number> {
    const opts: Electron.OpenDialogOptions = {
      title: kind === 'files' ? 'Upload files' : 'Upload a folder',
      properties: kind === 'files' ? ['openFile', 'multiSelections'] : ['openDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || res.filePaths.length === 0) return 0
    void this.upload(parentRef, res.filePaths).catch(() => {})
    return res.filePaths.length
  }

  async upload(parentRef: string, localPaths: string[]): Promise<void> {
    const paths = localPaths.filter((p) => p && existsSync(p)).map((p) => resolve(p))
    if (paths.length === 0) return
    const settings = getSettings()
    const label = paths.length === 1 ? basename(paths[0]) : `${paths.length} items`
    await this.track('upload', label, () =>
      this.require().upload(paths, parentRef, {
        conflict: settings.uploadConflict,
        skipThumbnails: settings.skipThumbnails
      })
    )
    this.emit('drive:changed', { parentRef })
    this.sync.trigger(3000)
  }

  async download(win: BrowserWindow | null, items: ItemRef[]): Promise<string | null> {
    const opts: Electron.OpenDialogOptions = {
      title: items.length === 1 ? `Download "${items[0].name}" to…` : `Download ${items.length} items to…`,
      defaultPath: app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    const dir = res.filePaths[0]
    const label = items.length === 1 ? items[0].name : `${items.length} items`
    await this.track('download', label, () => this.require().download(items, dir, { conflict: 'rename' }))
    for (const item of items) if (item.type === 'file') this.recent().add(asItem(item), 'downloaded')
    return dir
  }

  /** Download to a cache dir (or use the offline copy) and open with the default app. */
  async open(item: DriveItem): Promise<void> {
    const offline = this.offline().get(item.id)
    let path = offline?.localPath
    if (!path) {
      const dir = join(cacheRoot(), 'open', createHash('sha1').update(item.id).digest('hex').slice(0, 16))
      mkdirSync(dir, { recursive: true })
      await this.track('open', item.name, () => this.require().download([item], dir, { conflict: 'replace' }))
      path = findDownloaded(dir, item.name, true)
    }
    const err = await shell.openPath(path)
    if (err) throw new DriveError(err, 'UNKNOWN')
    this.recent().add(item, 'opened')
  }

  async setOffline(item: DriveItem, enabled: boolean, trail: string[]): Promise<void> {
    const root = resolve(getSettings().offlineDir)
    if (!enabled) {
      const entry = this.offline().get(item.id)
      if (entry && isInside(root, entry.localPath)) rmSync(entry.localPath, { recursive: true, force: true })
      this.offline().remove(item.id)
      return
    }
    const dir = join(root, ...trail.map(safeSegment))
    mkdirSync(dir, { recursive: true })
    await this.track('offline', item.name, () => this.require().download([item], dir, { conflict: 'replace' }))
    const localPath = findDownloaded(dir, item.name, false)
    this.offline().set({ id: item.id, name: item.name, ref: item.ref, localPath, at: new Date().toISOString() })
  }

  revealOffline(item: ItemRef): void {
    const entry = this.offline().get(item.id)
    if (entry) shell.showItemInFolder(entry.localPath)
    else void shell.openPath(getSettings().offlineDir)
  }

  async pickOfflineDir(win: BrowserWindow | null): Promise<string | null> {
    const opts: Electron.OpenDialogOptions = {
      title: 'Folder for offline copies',
      defaultPath: getSettings().offlineDir,
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    updateSettings({ offlineDir: res.filePaths[0] })
    return res.filePaths[0]
  }

  dispose(): void {
    this.sync.stop()
    this.cancelSignIn()
    for (const t of this.transfers.list()) this.transfers.cancel(t.id)
  }

  // ------------------------------------------------------------- internals

  private require(): DriveProvider {
    if (!this.provider) throw new DriveError('Not connected to Proton Drive', 'AUTH_REQUIRED')
    return this.provider
  }

  private offline(mode = this.require().mode): OfflineStore {
    let store = this.offlineStores.get(mode)
    if (!store) this.offlineStores.set(mode, (store = new OfflineStore(mode)))
    return store
  }

  private recent(mode = this.provider?.mode ?? getSettings().mode): RecentStore {
    let store = this.recentStores.get(mode)
    if (!store) this.recentStores.set(mode, (store = new RecentStore(mode)))
    return store
  }

  private async track<T>(kind: TransferKind, label: string, start: () => Cancellable<T>): Promise<T> {
    const id = this.transfers.start(kind, label)
    try {
      const handle = start()
      this.transfers.setCancel(id, handle.cancel)
      const result = await handle.promise
      this.transfers.finish(id)
      return result
    } catch (err) {
      this.transfers.finish(id, err)
      throw err
    }
  }
}

function validName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new DriveError('Name cannot be empty', 'UNKNOWN')
  if (trimmed.length > 255) throw new DriveError('Name is too long', 'UNKNOWN')
  return trimmed
}

function asItem(ref: ItemRef): DriveItem {
  return { ...ref }
}

function cacheRoot(): string {
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'lamboorg-drive')
}

function safeSegment(name: string): string {
  const cleaned = name.replace(/[/\0]/g, '_').trim()
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? '_' : cleaned
}

function isInside(root: string, path: string): boolean {
  const abs = resolve(path)
  return abs.startsWith(root.endsWith(sep) ? root : root + sep)
}

/** The CLI names the local file after the remote one; fall back to whatever landed in the dir. */
function findDownloaded(dir: string, name: string, dedicatedDir: boolean): string {
  const expected = join(dir, name)
  if (existsSync(expected)) return expected
  const entries = readdirSync(dir)
  const match = entries.find((e) => e.normalize() === name.normalize()) ?? (dedicatedDir ? entries[0] : undefined)
  if (!match) throw new DriveError('Download finished but no file was written', 'CLI_ERROR')
  return join(dir, match)
}
