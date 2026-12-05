import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { THEMES } from '@shared/themes'
import { getSettings } from '../settings'
import icon from '../../../resources/icon.png?asset'

let onQuitShortcut: (() => void) | null = null
/** Ctrl+Q really quits (closing the window only hides it to the tray). */
export function setQuitShortcutHandler(fn: () => void): void {
  onQuitShortcut = fn
}

export function createMainWindow({ hidden = false }: { hidden?: boolean } = {}): BrowserWindow {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const settings = getSettings()

  const win = new BrowserWindow({
    width: Math.min(1360, Math.round(sw * 0.82)),
    height: Math.min(880, Math.round(sh * 0.86)),
    minWidth: 860,
    minHeight: 560,
    title: 'Lamboorg Drive',
    icon,
    frame: false, // we draw our own title bar with browser-style tabs
    show: false,
    backgroundColor: THEMES[settings.theme].windowBackground,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true, // used for wrapped Proton web pages (account settings) in a tab
      spellcheck: false
    }
  })

  // `--hidden` (autostart) keeps the window in the tray until opened.
  win.once('ready-to-show', () => !hidden && win.show())

  const sendMax = () => win.webContents.send('window:maximized', win.isMaximized())
  win.on('maximize', sendMax)
  win.on('unmaximize', sendMax)
  win.on('enter-full-screen', sendMax)
  win.on('leave-full-screen', sendMax)

  // No application menu (it would steal Ctrl+W / Ctrl+R); keep a devtools shortcut and Ctrl+Q.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control) return
    const key = input.key.toLowerCase()
    if (input.shift && key === 'i') {
      win.webContents.toggleDevTools()
      event.preventDefault()
    } else if (key === 'q') {
      event.preventDefault()
      onQuitShortcut?.()
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}
