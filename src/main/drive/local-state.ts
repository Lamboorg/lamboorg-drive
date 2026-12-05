import { existsSync } from 'node:fs'
import type { DriveItem, RecentEntry } from '@shared/types'
import { JsonStore } from '../store'

export interface OfflineEntry {
  id: string
  name: string
  ref: string
  localPath: string
  at: string
}

/** Remembers which items have a local "available offline" copy. */
export class OfflineStore {
  private store: JsonStore<{ entries: Record<string, OfflineEntry> }>

  constructor(scope: string) {
    this.store = new JsonStore(`offline-${scope}`, { entries: {} })
  }

  get(id: string): OfflineEntry | undefined {
    const entry = this.store.get().entries[id]
    return entry && existsSync(entry.localPath) ? entry : undefined
  }

  has(id: string): boolean {
    return !!this.get(id)
  }

  set(entry: OfflineEntry): void {
    this.store.set({ entries: { ...this.store.get().entries, [entry.id]: entry } })
  }

  remove(id: string): void {
    const entries = { ...this.store.get().entries }
    delete entries[id]
    this.store.set({ entries })
  }

  annotate<T extends DriveItem>(items: T[]): T[] {
    return items.map((item) => ({ ...item, offline: this.has(item.id) }))
  }
}

/** Local history of opened/downloaded files, powering the Recent view. */
export class RecentStore {
  private store: JsonStore<{ entries: RecentEntry[] }>

  constructor(scope: string) {
    this.store = new JsonStore(`recent-${scope}`, { entries: [] })
  }

  add(item: DriveItem, action: RecentEntry['action']): void {
    const entries = this.store.get().entries.filter((e) => e.item.id !== item.id)
    entries.unshift({ item: { ...item, offline: undefined }, at: new Date().toISOString(), action })
    this.store.set({ entries: entries.slice(0, 50) })
  }

  list(): RecentEntry[] {
    return this.store.get().entries
  }

  forget(ids: string[]): void {
    const drop = new Set(ids)
    this.store.set({ entries: this.store.get().entries.filter((e) => !drop.has(e.item.id)) })
  }

  clear(): void {
    this.store.set({ entries: [] })
  }
}
