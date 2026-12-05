import { app, BrowserWindow } from 'electron'
import { DriveService } from './drive/service'
import { registerIpc } from './ipc'
import { installSecurityHandlers } from './security'
import { createMainWindow } from './windows/main-window'

app.setName('Lamboorg Drive')

// Escape hatch for Wayland + NVIDIA glitches: LAMBOORG_X11=1 runs the app through XWayland.
if (process.env.LAMBOORG_X11 === '1') app.commandLine.appendSwitch('ozone-platform', 'x11')
app.setAppUserModelId('com.lamboorg.drive')

// One window, one instance: a second launch just focuses the first.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let mainWindow: BrowserWindow | null = null

  const emit = (channel: string, payload: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
  }

  const service = new DriveService(emit)

  installSecurityHandlers()
  registerIpc(service, () => mainWindow)

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    mainWindow = createMainWindow()
    mainWindow.on('closed', () => (mainWindow = null))
  })

  app.on('window-all-closed', () => {
    service.dispose()
    app.quit()
  })
}
