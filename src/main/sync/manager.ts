import { app, shell } from 'electron'
import { createHash } from 'node:crypto'
import { type FSWatcher, watch } from 'node:fs'
import { mkdir, rename } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { SyncActivity, SyncStatus } from '@shared/types'
import type { DriveProvider } from '../drive/provider'
import { getSettings } from '../settings'
import { SyncEngine, type CycleOptions } from './engine'
import { isIgnored, STATE_DIR } from './ignore'

type Emit = (channel: string, payload: unknown) => void

/**
 * Runs the sync engine: reacts to local changes (file watcher), polls Proton
 * on an interval, makes sure rounds never overlap, and reports status.
 */
export class SyncManager {
  private engine: SyncEngine | null = null
  private engineKey = ''
  private engineProvider: DriveProvider | null = null
  private watcher: FSWatcher | null = null
  private interval: NodeJS.Timeout | null = null
  private debounce: NodeJS.Timeout | null = null
  private running = false
  private queued: CycleOptions | null = null
  private activity: SyncActivity[] = []
  private trackedIds = new Set<string>()
  private status: SyncStatus

  constructor(
    private getProvider: () => DriveProvider | null,
    private emit: Emit
  ) {
    const s = getSettings()
    this.status = {
      available: false,
      enabled: s.syncEnabled,
      state: 'unavailable',
      localDir: s.syncLocalDir,
      remoteName: s.syncRemoteName,
      activity: [],
      tracked: 0
    }
  }

  getStatus(): SyncStatus {
    return { ...this.status, activity: this.activity.slice(0, 60) }
  }

  isTracked(id: string): boolean {
    return this.trackedIds.has(id)
  }

  /** Re-read settings + backend state and start/stop accordingly. */
  refresh(): void {
    const s = getSettings()
    const provider = this.getProvider()
    const available = !!provider && provider.mode === 'proton'
    this.update({ available, enabled: s.syncEnabled, localDir: s.syncLocalDir, remoteName: s.syncRemoteName })

    if (!available || !s.syncEnabled || !provider) {
      this.stop()
      this.update({ state: available ? 'off' : 'unavailable', progress: undefined, held: undefined })
      return
    }

    const remoteRef = s.syncRemoteRef ?? provider.rootRef()
    const key = `${s.syncLocalDir}\0${remoteRef}`
    if (!this.engine || key !== this.engineKey || provider !== this.engineProvider) {
      this.stop()
      this.engineKey = key
      this.engineProvider = provider
      this.engine = new SyncEngine({
        provider,
        localRoot: s.syncLocalDir,
        remoteRootRef: remoteRef,
        stateFile: join(app.getPath('userData'), 'sync', `state-${createHash('sha1').update(key).digest('hex').slice(0, 12)}.json`),
        trashLocal: (abs) => this.trashLocal(abs, s.syncLocalDir),
        maxDeletes: s.syncMaxDeletes,
        skipThumbnails: s.skipThumbnails,
        onActivity: (a) => this.pushActivity(a),
        onProgress: (done, total) => this.update({ progress: { done, total } })
      })
      this.startWatching(s.syncLocalDir)
    }
    this.engine.configure({ maxDeletes: s.syncMaxDeletes, skipThumbnails: s.skipThumbnails })

    if (this.interval) clearInterval(this.interval)
    this.interval = setInterval(() => this.trigger(0), s.syncIntervalSec * 1000)
    if (this.status.state === 'off' || this.status.state === 'unavailable') this.update({ state: 'idle' })
    this.trigger(800)
  }

  /** Schedule a round (debounced). Called on local changes, app actions and the timer. */
  trigger(delayMs = 2500): void {
    if (!this.engine) return
    if (this.debounce) clearTimeout(this.debounce)
    this.debounce = setTimeout(() => {
      this.debounce = null
      void this.run()
    }, delayMs)
  }

  syncNow(): void {
    this.trigger(0)
  }

  /** Answer to a held large deletion. */
  resolveDeletes(mode: 'allow' | 'restore'): void {
    void this.run(mode === 'allow' ? { allowDeletes: true } : { restoreDeletes: true })
  }

  async openFolder(): Promise<void> {
    const dir = getSettings().syncLocalDir
    await mkdir(dir, { recursive: true })
    await shell.openPath(dir)
  }

  stop(): void {
    this.watcher?.close()
    this.watcher = null
    if (this.interval) clearInterval(this.interval)
    if (this.debounce) clearTimeout(this.debounce)
    this.interval = null
    this.debounce = null
    void this.engine?.save().catch(() => {})
    this.engine = null
    this.engineKey = ''
    this.engineProvider = null
  }

  // ------------------------------------------------------------------ internals

  private async run(opts: CycleOptions = {}): Promise<void> {
    const engine = this.engine
    if (!engine) return
    if (this.running) {
      this.queued = { ...(this.queued ?? {}), ...opts }
      return
    }
    this.running = true
    this.update({ state: 'syncing', message: undefined, progress: undefined })
    let again = false
    try {
      const result = await engine.cycle(opts)
      again = result.again
      this.trackedIds = engine.trackedIds()
      this.update({
        state: result.held ? 'needs-confirm' : 'idle',
        held: result.held,
        lastSyncAt: new Date().toISOString(),
        tracked: engine.trackedCount(),
        progress: undefined,
        message: result.errors.length ? `${result.errors.length} item(s) failed, retrying next round` : undefined
      })
      if (result.operations > 0) this.emit('drive:changed', {})
    } catch (err) {
      const code = (err as { code?: string })?.code
      this.update({
        state: 'error',
        progress: undefined,
        message: code === 'AUTH_REQUIRED' ? 'Signed out of Proton. Sign in again to resume sync.' : (err as Error).message
      })
      this.pushActivity({ at: new Date().toISOString(), kind: 'error', path: '', detail: (err as Error).message })
    } finally {
      this.running = false
      if (this.queued) {
        const next = this.queued
        this.queued = null
        void this.run(next)
      } else if (again) {
        this.trigger(4000)
      }
    }
  }

  private startWatching(dir: string): void {
    void mkdir(dir, { recursive: true })
      .then(() => {
        if (getSettings().syncLocalDir !== dir || !this.engine) return
        this.watcher = watch(dir, { recursive: true }, (_event, filename) => {
          if (!filename) return this.trigger()
          const rel = filename.toString()
          if (rel.startsWith(STATE_DIR) || isIgnored(basename(rel))) return
          this.trigger()
        })
        this.watcher.on('error', () => {
          // e.g. inotify limit reached: the interval still catches changes.
          this.watcher?.close()
          this.watcher = null
        })
      })
      .catch(() => {})
  }

  /** System trash first; if that isn't available, a trash folder inside the sync root. */
  private async trashLocal(abs: string, root: string): Promise<void> {
    try {
      await shell.trashItem(abs)
    } catch {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
      const target = join(root, STATE_DIR, 'trash', stamp, relative(root, abs).split(sep).join('/'))
      await mkdir(dirname(target), { recursive: true })
      await rename(abs, target)
    }
  }

  private pushActivity(a: SyncActivity): void {
    this.activity.unshift(a)
    if (this.activity.length > 200) this.activity.length = 200
    this.emitStatus()
  }

  private update(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emitStatus()
  }

  private emitTimer: NodeJS.Timeout | null = null
  private emitStatus(): void {
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null
      this.emit('sync:status', this.getStatus())
    }, 150)
  }
}
