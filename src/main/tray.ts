import { Menu, nativeImage, Tray } from 'electron'
import type { SyncStatus } from '@shared/types'
import trayIcon from '../../resources/tray.png?asset'
import trayIcon2x from '../../resources/tray@2x.png?asset'

export interface TrayActions {
  show: () => void
  syncNow: () => void
  setSyncEnabled: (enabled: boolean) => void
  openSyncFolder: () => void
  quit: () => void
}

/**
 * System tray icon so Lamboorg Drive keeps syncing with the window closed.
 * On GNOME this needs the "AppIndicator and KStatusNotifierItem Support"
 * extension (most distros ship it; on Arch: gnome-shell-extension-appindicator).
 */
export class AppTray {
  private tray: Tray
  private last = ''

  constructor(private actions: TrayActions) {
    const image = nativeImage.createFromPath(trayIcon)
    image.addRepresentation({ scaleFactor: 2, buffer: nativeImage.createFromPath(trayIcon2x).toPNG() })
    this.tray = new Tray(image)
    this.tray.setToolTip('Lamboorg Drive')
    this.tray.on('click', () => actions.show())
    this.render(null)
  }

  render(sync: SyncStatus | null): void {
    const label = statusLabel(sync)
    const key = `${label}|${sync?.enabled}|${sync?.available}`
    if (key === this.last) return
    this.last = key
    this.tray.setToolTip(`Lamboorg Drive · ${label}`)
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Lamboorg Drive', click: () => this.actions.show() },
        { type: 'separator' },
        { label, enabled: false },
        { label: 'Sync now', enabled: !!sync?.enabled && !!sync.available, click: () => this.actions.syncNow() },
        {
          label: sync?.enabled ? 'Pause sync' : 'Resume sync',
          enabled: !!sync?.available,
          click: () => this.actions.setSyncEnabled(!sync?.enabled)
        },
        { label: 'Open sync folder', click: () => this.actions.openSyncFolder() },
        { type: 'separator' },
        { label: 'Quit Lamboorg Drive', click: () => this.actions.quit() }
      ])
    )
  }

  destroy(): void {
    this.tray.destroy()
  }
}

function statusLabel(s: SyncStatus | null): string {
  if (!s || !s.available) return 'Sync unavailable (sign in)'
  if (!s.enabled) return 'Sync paused'
  switch (s.state) {
    case 'syncing':
      return s.progress ? `Syncing… ${s.progress.done}/${s.progress.total}` : 'Syncing…'
    case 'needs-confirm':
      return 'Sync needs your attention'
    case 'error':
      return 'Sync error'
    default:
      return 'Up to date'
  }
}
