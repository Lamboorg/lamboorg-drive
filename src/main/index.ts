import { app, BrowserWindow } from 'electron'
import { DriveService } from './drive/service'
import { registerIpc } from './ipc'
import { installSecurityHandlers } from './security'
import { getSettings, updateSettings } from './settings'
import { AppTray } from './tray'
import { Updater } from './updater'
import { createMainWindow, setQuitShortcutHandler } from './windows/main-window'

app.setName('Lamboorg Drive')
app.setAppUserModelId('com.lamboorg.drive')

// Escape hatch for Wayland + NVIDIA glitches: LAMBOORG_X11=1 runs the app through XWayland.
if (process.env.LAMBOORG_X11 === '1') app.commandLine.appendSwitch('ozone-platform', 'x11')

// One instance: launching again just brings the window back (also from the tray).
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let mainWindow: BrowserWindow | null = null
  let tray: AppTray | null = null
  let quitting = false
  const startHidden = process.argv.includes('--hidden')

  const emit = (channel: string, payload: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
    if (channel === 'sync:status') tray?.render(service.sync.getStatus())
  }

  const service = new DriveService(emit)
  const updater = new Updater(emit)

  const quit = () => {
    quitting = true
    app.quit()
  }

  function createWindow(hidden: boolean): BrowserWindow {
    const win = createMainWindow({ hidden })
    // Closing the window keeps sync running in the tray (unless turned off in Settings).
    win.on('close', (e) => {
      if (!quitting && getSettings().runInBackground && tray) {
        e.preventDefault()
        win.hide()
      }
    })
    win.on('closed', () => {
      if (mainWindow === win) mainWindow = null
    })
    return win
  }

  const showWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createWindow(false)
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }

  setQuitShortcutHandler(quit)
  installSecurityHandlers()
  registerIpc(service, updater, () => mainWindow, { quit })

  app.on('second-instance', () => showWindow())
  app.on('before-quit', () => {
    quitting = true
  })

  app.whenReady().then(() => {
    try {
      tray = new AppTray({
        show: showWindow,
        syncNow: () => service.sync.syncNow(),
        setSyncEnabled: (enabled) => {
          updateSettings({ syncEnabled: enabled })
          service.sync.refresh()
        },
        openSyncFolder: () => void service.sync.openFolder(),
        quit
      })
    } catch (err) {
      console.warn('Tray not available:', err)
      tray = null
    }
    mainWindow = createWindow(startHidden && !!tray)
    updater.init()
    // Start background sync right away, even before the window asks for anything.
    void service.status().catch(() => {})
  })

  app.on('window-all-closed', () => {
    if (!tray || !getSettings().runInBackground) quit()
  })

  app.on('will-quit', () => {
    service.dispose()
    updater.dispose()
    tray?.destroy()
  })
}
