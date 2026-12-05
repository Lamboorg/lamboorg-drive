import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import type { AccountInfo, BackendMode, BackendStatus } from '@shared/types'
import { api, AUTH_EVENT } from '../api'
import { clearQueries } from './query'

interface BackendCtx {
  status: BackendStatus | null
  account: AccountInfo | null
  rootRef: string | null
  checking: boolean
  refresh: () => Promise<void>
  setStatus: (s: BackendStatus) => void
  setMode: (mode: BackendMode) => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<BackendCtx | null>(null)

export function BackendProvider({ children }: { children: ReactNode }) {
  const [status, setStatusState] = useState<BackendStatus | null>(null)
  const [rootRef, setRootRef] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  const setStatus = useCallback((s: BackendStatus) => {
    clearQueries()
    setStatusState(s)
    if (s.state === 'ready') void api.drive.rootRef().then(setRootRef)
    else setRootRef(null)
  }, [])

  const refresh = useCallback(async () => {
    setChecking(true)
    try {
      setStatus(await api.backend.status())
    } catch (err) {
      setStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) })
    } finally {
      setChecking(false)
    }
  }, [setStatus])

  const setMode = useCallback(
    async (mode: BackendMode) => {
      setChecking(true)
      try {
        setStatus(await api.backend.setMode(mode))
      } finally {
        setChecking(false)
      }
    },
    [setStatus]
  )

  const signOut = useCallback(async () => {
    setChecking(true)
    try {
      setStatus(await api.backend.signOut())
    } finally {
      setChecking(false)
    }
  }, [setStatus])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // A call failed because the Proton session expired → re-check (shows sign-in).
  useEffect(() => {
    let pending: number | undefined
    const onAuth = () => {
      window.clearTimeout(pending)
      pending = window.setTimeout(() => void refresh(), 300)
    }
    window.addEventListener(AUTH_EVENT, onAuth)
    return () => {
      window.removeEventListener(AUTH_EVENT, onAuth)
      window.clearTimeout(pending)
    }
  }, [refresh])

  const account = status?.state === 'ready' ? status.account : null
  return (
    <Ctx.Provider value={{ status, account, rootRef, checking, refresh, setStatus, setMode, signOut }}>
      {children}
    </Ctx.Provider>
  )
}

export function useBackend(): BackendCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useBackend outside BackendProvider')
  return ctx
}
