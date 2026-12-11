import type {
  AccountInfo,
  BackendMode,
  DriveItem,
  FileConflictStrategy,
  ItemRef,
  Listing,
  SharedListing,
  StorageInfo,
  TransferResult
} from '@shared/types'

/** Handle returned by long-running operations so they can be cancelled. */
export interface Cancellable<T> {
  promise: Promise<T>
  cancel: () => void
}

export interface UploadOptions {
  conflict: FileConflictStrategy
  skipThumbnails: boolean
}

export interface DownloadOptions {
  /** 'rename' keeps both copies, 'replace' overwrites the local file. */
  conflict: 'rename' | 'replace'
}

/**
 * Everything the UI can do with a drive. Implemented by:
 *  - ProtonProvider: drives the official `proton-drive` CLI
 *  - DemoProvider:   in-memory fake data for UI work and screenshots
 *
 * Add a new backend by implementing this interface and wiring it up in
 * drive/service.ts.
 */
export interface DriveProvider {
  readonly mode: BackendMode
  account(): Promise<AccountInfo>
  storage(): Promise<StorageInfo>

  rootRef(): string
  /** Proton node uid (`volumeId~nodeId`) of a folder, for Proton web links such as "new document here". */
  nodeUid(ref: string): Promise<string>
  list(ref: string): Promise<Listing>
  shared(): Promise<SharedListing>
  trash(): Promise<DriveItem[]>

  createFolder(parentRef: string, name: string): Promise<void>
  rename(item: ItemRef, newName: string): Promise<void>
  move(items: ItemRef[], targetRef: string): Promise<void>
  trashItems(items: ItemRef[]): Promise<void>
  restore(items: ItemRef[]): Promise<void>
  deleteForever(items: ItemRef[]): Promise<void>
  emptyTrash(): Promise<void>
  shareLink(item: ItemRef): Promise<string>

  upload(localPaths: string[], parentRef: string, opts: UploadOptions): Cancellable<TransferResult>
  download(items: ItemRef[], localDir: string, opts: DownloadOptions): Cancellable<TransferResult>

  dispose(): void
}
