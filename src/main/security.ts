import { app, session, shell } from 'electron'
import { isProtonUrl } from '@shared/proton'
import { PROTON_PARTITION } from './windows/signin'

const isHttp = (url: string) => /^https?:\/\//i.test(url)

/**
 * Hardening for every web contents the app creates:
 *  - the app window can't navigate away from the bundled UI
 *  - <webview> tags may only load https://*.proton.me, with no preload / node
 *  - pop-ups never open new Electron windows; external links go to the browser
 */
export function installSecurityHandlers(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event, webPreferences, params) => {
      delete webPreferences.preload
      webPreferences.nodeIntegration = false
      webPreferences.contextIsolation = true
      webPreferences.sandbox = true
      params.partition = PROTON_PARTITION
      if (!isProtonUrl(params.src)) event.preventDefault()
    })

    // Keep browser-style tab shortcuts working while focus is inside a Proton webview.
    if (contents.getType() === 'webview') {
      contents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return
        const key = input.key.toLowerCase()
        const ctrl = input.control || input.meta
        const isTabShortcut =
          (ctrl && ['t', 'w', 'tab', 'pageup', 'pagedown', ','].includes(key)) ||
          (ctrl && /^[1-9]$/.test(key)) ||
          (input.alt && /^[1-4]$/.test(key))
        if (!isTabShortcut) return
        event.preventDefault()
        contents.hostWebContents?.send('webview:shortcut', { key: input.key, ctrl, shift: input.shift, alt: input.alt })
      })
    }

    contents.setWindowOpenHandler(({ url }) => {
      if (contents.getType() === 'webview' && isProtonUrl(url)) {
        void contents.loadURL(url)
      } else if (isHttp(url)) {
        void shell.openExternal(url)
      }
      return { action: 'deny' }
    })

    contents.on('will-navigate', (event, url) => {
      const type = contents.getType()
      if (type === 'webview' || type === 'window') {
        // Proton pages (webview tabs, sign-in window) may move around proton.me.
        if (isProtonUrl(url)) return
        const devUrl = process.env.ELECTRON_RENDERER_URL
        if (type === 'window' && (url.startsWith('file://') || (devUrl && url.startsWith(devUrl)))) return
        event.preventDefault()
        if (isHttp(url)) void shell.openExternal(url)
      }
    })
  })

  app.whenReady().then(() => {
    for (const s of [session.defaultSession, session.fromPartition(PROTON_PARTITION)]) {
      s.setPermissionRequestHandler((_wc, permission, callback) => {
        callback(permission === 'clipboard-sanitized-write' || permission === 'fullscreen')
      })
    }
  })
}
