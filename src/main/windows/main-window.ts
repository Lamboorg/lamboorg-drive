import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { THEMES } from '@shared/themes'
import { getSettings } from '../settings'
import icon from '../../../resources/icon.png?asset'

export function createMainWindow(): BrowserWindow {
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

  win.once('ready-to-show', () => win.show())

  const sendMax = () => win.webContents.send('window:maximized', win.isMaximized())
  win.on('maximize', sendMax)
  win.on('unmaximize', sendMax)
  win.on('enter-full-screen', sendMax)
  win.on('leave-full-screen', sendMax)

  // No application menu (it would steal Ctrl+W / Ctrl+R); keep a devtools shortcut.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools()
      event.preventDefault()
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}
