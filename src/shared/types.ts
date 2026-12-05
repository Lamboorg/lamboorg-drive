// Types shared between the main process, the preload bridge and the renderer.

export type ThemeName = 'light' | 'dark'
export type BackendMode = 'proton' | 'demo'
export type ItemKind = 'file' | 'folder'

/** A file or folder as the UI sees it. Backend-agnostic. */
export interface DriveItem {
  /** Stable id (Proton node uid, or a demo id). */
  id: string
  /** Path the backend uses to address this item, e.g. `/my-files/<uid>` or `/trash/<name>`. */
  ref: string
  name: string
  type: ItemKind
  mediaType?: string
  size?: number
  /** ISO timestamps */
  modified?: string
  created?: string
  trashed?: string
  isShared?: boolean
  owner?: string
  /** Filled in by the main process: a local offline copy exists. */
  offline?: boolean
  /** Filled in by the main process: kept in sync with the local sync folder. */
  synced?: boolean
  /** Active revision id (changes on every upload) and its SHA-1, when the backend knows them. */
  revision?: string
  sha1?: string
}

/** Minimal handle the backend needs to act on an item. */
export type ItemRef = Pick<DriveItem, 'id' | 'ref' | 'name' | 'type'>

export interface Crumb {
  id: string
  ref: string
  name: string
}

export interface Listing {
  folder: Crumb
  items: DriveItem[]
}

export interface SharedListing {
  byMe: DriveItem[]
  withMe: DriveItem[]
}

export interface StorageInfo {
  usedBytes?: number
  totalBytes?: number
}

export interface AccountInfo {
  mode: BackendMode
  email?: string
  displayName?: string
  cliVersion?: string
  /** e.g. "A newer version is available: 1.0.0 (you have 0.9.0)." */
  cliUpdate?: string
}

export type BackendStatus =
  | { state: 'ready'; account: AccountInfo }
  | { state: 'no-cli' }
  | { state: 'signed-out'; cliPath: string; cliVersion?: string }
  | { state: 'error'; message: string; cliPath?: string }

export type SignInEvent =
  | { type: 'url'; url: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

export type FileConflictStrategy = 'create-new-revision' | 'rename' | 'skip'

export interface Settings {
  theme: ThemeName
  mode: BackendMode
  /** Explicit path to the proton-drive binary. null = auto-detect. */
  cliPath: string | null
  /** Where "available offline" copies are stored. */
  offlineDir: string
  /** Hover time (ms) before sidebar tooltips appear. */
  tooltipDelay: number
  confirmTrash: boolean
  skipThumbnails: boolean
  uploadConflict: FileConflictStrategy
  /** Open the Proton sign-in page inside the app instead of the system browser. */
  signInInApp: boolean
  viewMode: 'list' | 'grid'
  // ---- two-way sync
  syncEnabled: boolean
  /** Local folder kept in sync. */
  syncLocalDir: string
  /** Proton folder kept in sync. null = the whole drive (My files). */
  syncRemoteRef: string | null
  syncRemoteName: string
  /** How often to check Proton for changes (local changes are picked up right away). */
  syncIntervalSec: number
  /** Ask before a round would delete more than this many files. */
  syncMaxDeletes: number
  // ---- background
  /** Closing the window keeps the app running in the tray (sync continues). */
  runInBackground: boolean
  /** Start hidden in the tray when you log in (installed builds only). */
  startOnLogin: boolean
  // ---- updates
  autoUpdate: boolean
}

export interface SyncActivity {
  at: string
  kind: 'upload' | 'download' | 'trash-local' | 'trash-remote' | 'rename' | 'conflict' | 'mkdir' | 'error'
  path: string
  detail?: string
}

export interface SyncStatus {
  /** Sync needs a signed-in Proton account (not demo mode). */
  available: boolean
  enabled: boolean
  state: 'unavailable' | 'off' | 'idle' | 'syncing' | 'needs-confirm' | 'error'
  localDir: string
  remoteName: string
  lastSyncAt?: string
  message?: string
  progress?: { done: number; total: number }
  /** Deletions waiting for the user's OK. */
  held?: { local: number; remote: number; examples: string[] }
  activity: SyncActivity[]
  tracked: number
}

export interface UpdateStatus {
  /** Only packaged builds (AppImage / pacman) can update themselves. */
  supported: boolean
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'up-to-date' | 'error'
  currentVersion: string
  version?: string
  percent?: number
  message?: string
  checkedAt?: string
}

export type TransferKind = 'upload' | 'download' | 'open' | 'offline'

export interface Transfer {
  id: string
  kind: TransferKind
  label: string
  state: 'running' | 'done' | 'error' | 'cancelled'
  error?: string
  startedAt: number
  finishedAt?: number
  bytes?: number
}

export interface RecentEntry {
  item: DriveItem
  at: string
  action: 'opened' | 'uploaded' | 'downloaded'
}

export interface TransferResult {
  transferredItems: number
  transferredBytes: number
  skippedItems: number
  failedItems: number
}

/** IPC results are wrapped so errors arrive with a clean message + code. */
export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: string; code?: string }

export type ErrorCode = 'AUTH_REQUIRED' | 'NO_CLI' | 'CANCELLED' | 'CLI_ERROR' | 'UNKNOWN'
