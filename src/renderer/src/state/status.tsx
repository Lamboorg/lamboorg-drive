import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react'
import type { SyncStatus, UpdateStatus } from '@shared/types'
import { api } from '../api'
import { useUi } from './ui'

interface StatusCtx {
  sync: SyncStatus | null
  update: UpdateStatus | null
  appInfo: { version: string; packaged: boolean; canAutostart: boolean } | null
  syncPanelOpen: boolean
  setSyncPanelOpen: (open: boolean) => void
}

const Ctx = createContext<StatusCtx | null>(null)

/** Live sync + updater status from the main process, plus the toasts they trigger. */
export function StatusProvider({ children }: { children: ReactNode }) {
  const ui = useUi()
  const [sync, setSync] = useState<SyncStatus | null>(null)
  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [appInfo, setAppInfo] = useState<StatusCtx['appInfo']>(null)
  const [syncPanelOpen, setSyncPanelOpen] = useState(false)
  const prevSync = useRef<SyncStatus | null>(null)
  const prevUpdate = useRef<UpdateStatus | null>(null)

  useEffect(() => {
    void api.sync.status().then(setSync)
    void api.update.status().then(setUpdate)
    void api.app.info().then(setAppInfo)
    const offSync = api.sync.onStatus(setSync)
    const offUpdate = api.update.onStatus(setUpdate)
    return () => {
      offSync()
      offUpdate()
    }
  }, [])

  // Tell the user when sync needs them, or a conflict copy was made.
  useEffect(() => {
    const prev = prevSync.current
    prevSync.current = sync
    if (!sync || !prev) return
    if (sync.state === 'needs-confirm' && prev.state !== 'needs-confirm' && sync.held) {
      const n = sync.held.local + sync.held.remote
      ui.toast(`Sync paused: ${n} files would be deleted. Review before anything is removed.`, {
        kind: 'error',
        duration: 12_000,
        action: { label: 'Review', run: () => setSyncPanelOpen(true) }
      })
    }
    const newest = sync.activity[0]
    if (newest && newest !== prev.activity[0] && newest.kind === 'conflict') {
      ui.toast(`Conflict on "${newest.path}": both versions kept.`, { kind: 'info' })
    }
  }, [sync, ui])

  useEffect(() => {
    const prev = prevUpdate.current
    prevUpdate.current = update
    if (update?.state === 'ready' && prev?.state !== 'ready') {
      ui.toast(`Lamboorg Drive ${update.version} is ready to install.`, {
        kind: 'success',
        duration: 20_000,
        action: { label: 'Restart', run: () => void api.update.install() }
      })
    }
  }, [update, ui])

  return (
    <Ctx.Provider value={{ sync, update, appInfo, syncPanelOpen, setSyncPanelOpen }}>{children}</Ctx.Provider>
  )
}

export function useStatus(): StatusCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useStatus outside StatusProvider')
  return ctx
}
