import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { THEMES } from '@shared/themes'
import type { BackendMode, DriveItem, IpcResult, ItemRef, Settings } from '@shared/types'
import { canAutostart, setAutostart } from './autostart'
import { DriveService } from './drive/service'
import { DriveError } from './errors'
import { getSettings, updateSettings } from './settings'
import type { Updater } from './updater'

/**
 * All renderer → main calls. Every handler returns an IpcResult so the
 * renderer gets a clean error message (and code) instead of Electron's
 * "Error invoking remote method" noise.
 */
export function registerIpc(
  service: DriveService,
  updater: Updater,
  getWin: () => BrowserWindow | null,
  appActions: { quit: () => void }
): void {
  const handle = (channel: string, fn: (...args: any[]) => unknown) => {
    ipcMain.handle(channel, async (_event, ...args): Promise<IpcResult<unknown>> => {
      try {
        return { ok: true, value: await fn(...args) }
      } catch (err) {
        const code = err instanceof DriveError ? err.code : 'UNKNOWN'
        const message = err instanceof Error ? err.message : String(err)
        if (code !== 'CANCELLED') console.error(`[ipc] ${channel}:`, message)
        return { ok: false, error: message, code }
      }
    })
  }

  // ---- window controls (frameless window)
  handle('window:minimize', () => getWin()?.minimize())
  handle('window:toggle-maximize', () => {
    const win = getWin()
    if (!win) return false
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  handle('window:close', () => getWin()?.close())
  handle('window:is-maximized', () => getWin()?.isMaximized() ?? false)

  // ---- settings
  handle('settings:get', () => getSettings())
  handle('settings:set', async (patch: Partial<Settings>) => {
    const next = updateSettings(asObject(patch) as Partial<Settings>)
    if (patch.theme) getWin()?.setBackgroundColor(THEMES[next.theme].windowBackground)
    if (Object.keys(patch).some((k) => k.startsWith('sync') || k === 'skipThumbnails')) service.sync.refresh()
    if (patch.autoUpdate !== undefined) updater.setAutoDownload(next.autoUpdate)
    if (patch.startOnLogin !== undefined) await setAutostart(next.startOnLogin)
    return next
  })

  // ---- backend / account
  handle('backend:status', () => service.status())
  handle('backend:set-mode', (mode: BackendMode) => service.setMode(mode === 'demo' ? 'demo' : 'proton'))
  handle('backend:pick-cli', () => service.pickCli(getWin()))
  handle('backend:reset-cli', () => service.resetCliPath())
  handle('backend:sign-in', (inApp: boolean) => service.startSignIn(!!inApp))
  handle('backend:cancel-sign-in', () => service.cancelSignIn())
  handle('backend:sign-out', () => service.signOut())

  // ---- drive
  handle('drive:root-ref', () => service.rootRef())
  handle('drive:node-uid', (ref: string) => service.nodeUid(str(ref)))
  handle('drive:list', (ref: string) => service.list(str(ref)))
  handle('drive:shared', () => service.shared())
  handle('drive:trash', () => service.trash())
  handle('drive:recent', () => service.recentList())
  handle('drive:storage', () => service.storage())
  handle('drive:create-folder', (parentRef: string, name: string) => service.createFolder(str(parentRef), str(name)))
  handle('drive:rename', (item: ItemRef, name: string) => service.rename(itemRef(item), str(name)))
  handle('drive:move', (items: ItemRef[], targetRef: string) => service.move(itemRefs(items), str(targetRef)))
  handle('drive:trash-items', (items: ItemRef[]) => service.trashItems(itemRefs(items)))
  handle('drive:restore', (items: ItemRef[]) => service.restore(itemRefs(items)))
  handle('drive:delete-forever', (items: ItemRef[]) => service.deleteForever(itemRefs(items)))
  handle('drive:empty-trash', () => service.emptyTrash())
  handle('drive:share-link', (item: ItemRef) => service.shareLink(itemRef(item)))
  handle('drive:upload', (parentRef: string, paths: string[]) =>
    service.upload(str(parentRef), strs(paths))
  )
  handle('drive:pick-and-upload', (parentRef: string, kind: 'files' | 'folder') =>
    service.pickAndUpload(getWin(), str(parentRef), kind === 'folder' ? 'folder' : 'files')
  )
  handle('drive:download', (items: ItemRef[]) => service.download(getWin(), itemRefs(items)))
  handle('drive:open', (item: DriveItem) => service.open(itemRef(item) as DriveItem))
  handle('drive:set-offline', (item: DriveItem, enabled: boolean, trail: string[]) =>
    service.setOffline(itemRef(item) as DriveItem, !!enabled, strs(trail ?? []))
  )
  handle('drive:reveal-offline', (item: ItemRef) => service.revealOffline(itemRef(item)))
  handle('drive:pick-offline-dir', () => service.pickOfflineDir(getWin()))

  // ---- transfers
  handle('transfers:list', () => service.transfers.list())
  handle('transfers:cancel', (id: string) => service.transfers.cancel(str(id)))
  handle('transfers:clear', () => service.transfers.clearFinished())

  // ---- two-way sync
  handle('sync:status', () => service.sync.getStatus())
  handle('sync:set-enabled', (enabled: boolean) => {
    updateSettings({ syncEnabled: !!enabled })
    service.sync.refresh()
    return service.sync.getStatus()
  })
  handle('sync:now', () => service.sync.syncNow())
  handle('sync:resolve-deletes', (mode: 'allow' | 'restore') =>
    service.sync.resolveDeletes(mode === 'allow' ? 'allow' : 'restore')
  )
  handle('sync:open-folder', () => service.sync.openFolder())
  handle('sync:pick-local-dir', async () => {
    const win = getWin()
    const opts: Electron.OpenDialogOptions = {
      title: 'Folder to keep in sync',
      defaultPath: getSettings().syncLocalDir,
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    updateSettings({ syncLocalDir: res.filePaths[0] })
    service.sync.refresh()
    return res.filePaths[0]
  })
  handle('sync:set-remote', (ref: string | null, name: string) => {
    updateSettings({ syncRemoteRef: ref === null ? null : str(ref), syncRemoteName: ref === null ? 'My files' : str(name) })
    service.sync.refresh()
    return service.sync.getStatus()
  })

  // ---- updates
  handle('update:status', () => updater.getStatus())
  handle('update:check', () => updater.check())
  handle('update:download', () => updater.download())
  handle('update:install', () => updater.install())

  // ---- app
  handle('app:info', () => ({ version: app.getVersion(), packaged: app.isPackaged, canAutostart: canAutostart() }))
  handle('app:quit', () => appActions.quit())

  // ---- shell
  handle('shell:open-external', (url: string) => {
    if (/^https:\/\//i.test(str(url))) return shell.openExternal(url)
    throw new DriveError('Only https links can be opened', 'UNKNOWN')
  })
  handle('shell:show-in-folder', (path: string) => shell.showItemInFolder(str(path)))
}

// ---- tiny runtime validators (the renderer is ours, but stay defensive)

function str(v: unknown): string {
  if (typeof v !== 'string') throw new DriveError('Invalid argument', 'UNKNOWN')
  return v
}

function strs(v: unknown): string[] {
  if (!Array.isArray(v)) throw new DriveError('Invalid argument', 'UNKNOWN')
  return v.map(str)
}

function asObject(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new DriveError('Invalid argument', 'UNKNOWN')
  return v as Record<string, unknown>
}

function itemRef(v: unknown): ItemRef & Partial<DriveItem> {
  const o = asObject(v)
  const type = o.type === 'folder' ? 'folder' : 'file'
  return { ...(o as Partial<DriveItem>), id: str(o.id), ref: str(o.ref), name: str(o.name), type }
}

function itemRefs(v: unknown): ItemRef[] {
  if (!Array.isArray(v) || v.length === 0) throw new DriveError('Nothing selected', 'UNKNOWN')
  return v.map(itemRef)
}
