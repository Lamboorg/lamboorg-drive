import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '@shared/types'
import { getSettings } from './settings'

type Emit = (channel: string, payload: unknown) => void

const CHECK_EVERY = 6 * 60 * 60 * 1000

/**
 * Self-update from GitHub Releases (Lamboorg/lamboorg-drive), via
 * electron-updater. Works for the AppImage (replaces the file) and the
 * pacman package (installs the new package through pkexec). Dev builds
 * (`npm run dev`) don't update themselves.
 */
export class Updater {
  private status: UpdateStatus = {
    supported: app.isPackaged,
    state: 'idle',
    currentVersion: app.getVersion()
  }
  private timer: NodeJS.Timeout | null = null

  constructor(private emit: Emit) {}

  init(): void {
    if (!this.status.supported) return
    autoUpdater.autoDownload = getSettings().autoUpdate
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.allowPrerelease = false

    autoUpdater.on('checking-for-update', () => this.update({ state: 'checking', message: undefined }))
    autoUpdater.on('update-available', (info) =>
      this.update({ state: autoUpdater.autoDownload ? 'downloading' : 'available', version: info.version, percent: 0 })
    )
    autoUpdater.on('update-not-available', () =>
      this.update({ state: 'up-to-date', checkedAt: new Date().toISOString(), version: undefined })
    )
    autoUpdater.on('download-progress', (p) => this.update({ state: 'downloading', percent: Math.round(p.percent) }))
    autoUpdater.on('update-downloaded', (info) =>
      this.update({ state: 'ready', version: info.version, percent: 100, checkedAt: new Date().toISOString() })
    )
    autoUpdater.on('error', (err) => this.update({ state: 'error', message: err?.message ?? String(err) }))

    setTimeout(() => void this.check(), 15_000)
    this.timer = setInterval(() => void this.check(), CHECK_EVERY)
  }

  getStatus(): UpdateStatus {
    return this.status
  }

  setAutoDownload(enabled: boolean): void {
    if (this.status.supported) autoUpdater.autoDownload = enabled
  }

  async check(): Promise<UpdateStatus> {
    if (!this.status.supported) return this.status
    try {
      await autoUpdater.checkForUpdates()
    } catch (err) {
      this.update({ state: 'error', message: (err as Error).message })
    }
    return this.status
  }

  async download(): Promise<void> {
    if (this.status.supported) await autoUpdater.downloadUpdate()
  }

  /** Restart into the new version. */
  install(): void {
    if (this.status.state === 'ready') autoUpdater.quitAndInstall(false, true)
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
  }

  private update(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emit('update:status', this.status)
  }
}
