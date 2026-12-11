import { ApiError, type LamboorgApi } from '@shared/api'
import type { ItemRef } from '@shared/types'

/**
 * Typed API over the preload bridge. Main-process handlers return
 * IpcResult values; we turn failures into ApiError (with `code`) here, on the
 * page side, so the code survives.
 */
const bridge = window.lamboorgBridge

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = await bridge.invoke<T>(channel, ...args)
  if (res.ok) return res.value
  throw new ApiError(res.error, res.code)
}

const on = bridge.on.bind(bridge)

export const api: LamboorgApi = {
  platform: bridge.platform,
  window: {
    minimize: () => call('window:minimize'),
    toggleMaximize: () => call('window:toggle-maximize'),
    close: () => call('window:close'),
    isMaximized: () => call('window:is-maximized'),
    onMaximizedChange: (cb) => on('window:maximized', cb)
  },
  settings: {
    get: () => call('settings:get'),
    set: (patch) => call('settings:set', patch)
  },
  backend: {
    status: () => call('backend:status'),
    setMode: (mode) => call('backend:set-mode', mode),
    pickCli: () => call('backend:pick-cli'),
    resetCli: () => call('backend:reset-cli'),
    signIn: (inApp) => call('backend:sign-in', inApp),
    cancelSignIn: () => call('backend:cancel-sign-in'),
    signOut: () => call('backend:sign-out'),
    onSignInEvent: (cb) => on('signin:event', cb)
  },
  drive: {
    rootRef: () => call('drive:root-ref'),
    nodeUid: (ref) => call('drive:node-uid', ref),
    list: (ref) => call('drive:list', ref),
    shared: () => call('drive:shared'),
    trash: () => call('drive:trash'),
    recent: () => call('drive:recent'),
    storage: () => call('drive:storage'),
    createFolder: (parentRef, name) => call('drive:create-folder', parentRef, name),
    rename: (item, name) => call('drive:rename', item, name),
    move: (items, targetRef) => call('drive:move', items, targetRef),
    trashItems: (items) => call('drive:trash-items', items),
    restore: (items) => call('drive:restore', items),
    deleteForever: (items) => call('drive:delete-forever', items),
    emptyTrash: () => call('drive:empty-trash'),
    shareLink: (item) => call('drive:share-link', item),
    upload: (parentRef, paths) => call('drive:upload', parentRef, paths),
    pickAndUpload: (parentRef, kind) => call('drive:pick-and-upload', parentRef, kind),
    download: (items) => call('drive:download', items),
    open: (item) => call('drive:open', item),
    setOffline: (item, enabled, trail) => call('drive:set-offline', item, enabled, trail),
    revealOffline: (item) => call('drive:reveal-offline', item),
    pickOfflineDir: () => call('drive:pick-offline-dir'),
    onChanged: (cb) => on('drive:changed', cb)
  },
  transfers: {
    list: () => call('transfers:list'),
    cancel: (id) => call('transfers:cancel', id),
    clear: () => call('transfers:clear'),
    onChanged: (cb) => on('transfers:changed', cb)
  },
  shell: {
    openExternal: (url) => call('shell:open-external', url),
    showInFolder: (path) => call('shell:show-in-folder', path)
  },
  sync: {
    status: () => call('sync:status'),
    setEnabled: (enabled) => call('sync:set-enabled', enabled),
    now: () => call('sync:now'),
    resolveDeletes: (mode) => call('sync:resolve-deletes', mode),
    openFolder: () => call('sync:open-folder'),
    pickLocalDir: () => call('sync:pick-local-dir'),
    setRemote: (ref, name) => call('sync:set-remote', ref, name),
    onStatus: (cb) => on('sync:status', cb)
  },
  update: {
    status: () => call('update:status'),
    check: () => call('update:check'),
    download: () => call('update:download'),
    install: () => call('update:install'),
    onStatus: (cb) => on('update:status', cb)
  },
  app: {
    info: () => call('app:info'),
    quit: () => call('app:quit')
  },
  onWebviewShortcut: (cb) => on('webview:shortcut', cb),
  pathForFile: (file) => bridge.pathForFile(file)
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

export function errorCode(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code
}

export const AUTH_EVENT = 'lamboorg:auth-required'

/** If the Proton session expired, tell the app so it can show the sign-in screen. */
export function notifyIfSignedOut(err: unknown): void {
  if (errorCode(err) === 'AUTH_REQUIRED') window.dispatchEvent(new Event(AUTH_EVENT))
}

/** Strip a DriveItem down to what the backend needs (keeps IPC payloads small). */
export function toRef<T extends ItemRef>(item: T): ItemRef {
  return { id: item.id, ref: item.ref, name: item.name, type: item.type }
}
