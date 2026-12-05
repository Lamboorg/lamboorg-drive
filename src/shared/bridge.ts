import type { IpcResult } from './types'

/**
 * The raw bridge the preload exposes as `window.lamboorgBridge`.
 * The typed API (src/renderer/src/api.ts) is built on top of it in the page.
 * Errors are returned as values, not thrown: Electron's contextBridge strips
 * custom fields (like `code`) from thrown errors.
 */
export interface LamboorgBridge {
  platform: string
  invoke<T>(channel: string, ...args: unknown[]): Promise<IpcResult<T>>
  on<T>(channel: string, cb: (payload: T) => void): () => void
  pathForFile(file: File): string
}

/** Main → renderer events the preload lets through. */
export const EVENT_CHANNELS = [
  'window:maximized',
  'signin:event',
  'drive:changed',
  'transfers:changed',
  'webview:shortcut',
  'sync:status',
  'update:status'
] as const

/** Renderer → main handler namespaces the preload lets through. */
export const INVOKE_PREFIXES = [
  'window:',
  'settings:',
  'backend:',
  'drive:',
  'transfers:',
  'shell:',
  'sync:',
  'update:',
  'app:'
] as const
