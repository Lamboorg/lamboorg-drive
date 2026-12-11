import type {
  BackendMode,
  BackendStatus,
  DriveItem,
  ItemRef,
  Listing,
  RecentEntry,
  Settings,
  SharedListing,
  SignInEvent,
  StorageInfo,
  SyncStatus,
  Transfer,
  UpdateStatus
} from './types'

/** The API the preload script exposes to the renderer as `window.lamboorg`. */
export interface LamboorgApi {
  platform: string
  window: {
    minimize(): Promise<void>
    toggleMaximize(): Promise<boolean>
    close(): Promise<void>
    isMaximized(): Promise<boolean>
    onMaximizedChange(cb: (maximized: boolean) => void): () => void
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  backend: {
    status(): Promise<BackendStatus>
    setMode(mode: BackendMode): Promise<BackendStatus>
    pickCli(): Promise<BackendStatus>
    resetCli(): Promise<BackendStatus>
    signIn(inApp: boolean): Promise<void>
    cancelSignIn(): Promise<void>
    signOut(): Promise<BackendStatus>
    onSignInEvent(cb: (e: SignInEvent) => void): () => void
  }
  drive: {
    rootRef(): Promise<string>
    nodeUid(ref: string): Promise<string>
    list(ref: string): Promise<Listing>
    shared(): Promise<SharedListing>
    trash(): Promise<DriveItem[]>
    recent(): Promise<RecentEntry[]>
    storage(): Promise<StorageInfo>
    createFolder(parentRef: string, name: string): Promise<void>
    rename(item: ItemRef, name: string): Promise<void>
    move(items: ItemRef[], targetRef: string): Promise<void>
    trashItems(items: ItemRef[]): Promise<void>
    restore(items: ItemRef[]): Promise<void>
    deleteForever(items: ItemRef[]): Promise<void>
    emptyTrash(): Promise<void>
    shareLink(item: ItemRef): Promise<string>
    upload(parentRef: string, localPaths: string[]): Promise<void>
    pickAndUpload(parentRef: string, kind: 'files' | 'folder'): Promise<number>
    download(items: ItemRef[]): Promise<string | null>
    open(item: DriveItem): Promise<void>
    setOffline(item: DriveItem, enabled: boolean, trail: string[]): Promise<void>
    revealOffline(item: ItemRef): Promise<void>
    pickOfflineDir(): Promise<string | null>
    onChanged(cb: (e: { parentRef?: string }) => void): () => void
  }
  transfers: {
    list(): Promise<Transfer[]>
    cancel(id: string): Promise<void>
    clear(): Promise<void>
    onChanged(cb: (list: Transfer[]) => void): () => void
  }
  shell: {
    openExternal(url: string): Promise<void>
    showInFolder(path: string): Promise<void>
  }
  sync: {
    status(): Promise<SyncStatus>
    setEnabled(enabled: boolean): Promise<SyncStatus>
    now(): Promise<void>
    resolveDeletes(mode: 'allow' | 'restore'): Promise<void>
    openFolder(): Promise<void>
    pickLocalDir(): Promise<string | null>
    /** null = whole drive */
    setRemote(ref: string | null, name: string): Promise<SyncStatus>
    onStatus(cb: (s: SyncStatus) => void): () => void
  }
  update: {
    status(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    download(): Promise<void>
    install(): Promise<void>
    onStatus(cb: (s: UpdateStatus) => void): () => void
  }
  app: {
    info(): Promise<{ version: string; packaged: boolean; canAutostart: boolean }>
    quit(): Promise<void>
  }
  /** Tab shortcuts pressed while focus was inside a Proton webview. */
  onWebviewShortcut(cb: (e: { key: string; ctrl: boolean; shift: boolean; alt: boolean }) => void): () => void
  /** Absolute path of a File dropped from the file manager. */
  pathForFile(file: File): string
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}
