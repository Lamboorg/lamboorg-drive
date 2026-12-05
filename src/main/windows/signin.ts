import { BrowserWindow, shell } from 'electron'
import { isProtonUrl } from '@shared/proton'
import { THEMES } from '@shared/themes'
import { getSettings } from '../settings'

export const PROTON_PARTITION = 'persist:proton-web'

let signInWin: BrowserWindow | null = null
let closingByApp = false

/**
 * Optional in-app sign-in: opens Proton's sign-in page in a small window that
 * shares its session with the wrapped Proton tabs, so after signing in here the
 * account settings tab is signed in too.
 */
export function openSignInWindow(url: string, onUserClosed: () => void): void {
  if (!isProtonUrl(url)) {
    void shell.openExternal(url)
    return
  }
  closeSignInWindow()
  const parent = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
  const win = new BrowserWindow({
    width: 520,
    height: 780,
    parent,
    title: 'Sign in to Proton',
    autoHideMenuBar: true,
    backgroundColor: THEMES[getSettings().theme].windowBackground,
    webPreferences: {
      partition: PROTON_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.on('closed', () => {
    const byApp = closingByApp
    closingByApp = false
    if (signInWin === win) signInWin = null
    if (!byApp) onUserClosed()
  })
  signInWin = win
  void win.loadURL(url)
}

export function closeSignInWindow(): void {
  if (signInWin && !signInWin.isDestroyed()) {
    closingByApp = true
    signInWin.close()
  }
  signInWin = null
}
