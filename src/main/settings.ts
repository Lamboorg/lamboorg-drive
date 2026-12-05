import { app } from 'electron'
import { join } from 'node:path'
import type { Settings } from '@shared/types'
import { THEME_NAMES } from '@shared/themes'
import { JsonStore } from './store'

const defaults = (): Settings => ({
  theme: 'dark',
  mode: 'proton',
  cliPath: null,
  offlineDir: join(app.getPath('home'), 'Lamboorg Drive'),
  tooltipDelay: 650,
  confirmTrash: false,
  skipThumbnails: false,
  uploadConflict: 'create-new-revision',
  signInInApp: false,
  viewMode: 'list'
})

let store: JsonStore<Settings> | null = null

function getStore(): JsonStore<Settings> {
  if (!store) store = new JsonStore<Settings>('settings', defaults())
  return store
}

export function getSettings(): Settings {
  return getStore().get()
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const clean: Partial<Settings> = { ...patch }
  if (clean.theme && !THEME_NAMES.includes(clean.theme)) delete clean.theme
  if (clean.tooltipDelay !== undefined) {
    clean.tooltipDelay = Math.min(3000, Math.max(0, Math.round(clean.tooltipDelay)))
  }
  return getStore().patch(clean)
}
