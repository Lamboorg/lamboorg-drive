import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { EVENT_CHANNELS, INVOKE_PREFIXES, type LamboorgBridge } from '@shared/bridge'

/**
 * Minimal, allowlisted IPC bridge. Only known channel namespaces can be
 * invoked and only known events can be listened to. Everything else lives in
 * the renderer (src/renderer/src/api.ts).
 */
const bridge: LamboorgBridge = {
  platform: process.platform,

  invoke(channel, ...args) {
    if (!INVOKE_PREFIXES.some((p) => channel.startsWith(p))) {
      return Promise.resolve({ ok: false, error: `Blocked IPC channel: ${channel}`, code: 'UNKNOWN' })
    }
    return ipcRenderer.invoke(channel, ...args)
  },

  on(channel, cb) {
    if (!(EVENT_CHANNELS as readonly string[]).includes(channel)) return () => {}
    const listener = (_e: Electron.IpcRendererEvent, payload: unknown) => cb(payload as never)
    ipcRenderer.on(channel, listener)
    return () => {
      ipcRenderer.removeListener(channel, listener)
    }
  },

  pathForFile: (file) => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('lamboorgBridge', bridge)
