import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import type { Settings } from '@shared/types'
import { api } from '../api'

interface SettingsCtx {
  settings: Settings
  update: (patch: Partial<Settings>) => Promise<void>
}

const Ctx = createContext<SettingsCtx | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    void api.settings.get().then(setSettings)
  }, [])

  // The theme is just an attribute on <html>; colors come from styles/themes/*.css
  useEffect(() => {
    if (!settings) return
    const root = document.documentElement
    const isSwitch = root.dataset.themeReady === '1' && root.dataset.theme !== settings.theme
    if (isSwitch) {
      root.classList.add('theme-anim')
      window.setTimeout(() => root.classList.remove('theme-anim'), 320)
    }
    root.dataset.theme = settings.theme
    root.dataset.themeReady = '1'
  }, [settings?.theme])

  const update = useCallback(async (patch: Partial<Settings>) => {
    setSettings((s) => (s ? { ...s, ...patch } : s)) // optimistic
    setSettings(await api.settings.set(patch))
  }, [])

  if (!settings) return null
  return <Ctx.Provider value={{ settings, update }}>{children}</Ctx.Provider>
}

export function useSettings(): SettingsCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useSettings outside SettingsProvider')
  return ctx
}
