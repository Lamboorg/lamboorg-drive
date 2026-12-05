import { EventEmitter } from 'node:events'
import type { Transfer, TransferKind } from '@shared/types'

type Internal = Transfer & { cancel?: () => void }

/** Tracks uploads/downloads so the UI can show progress and cancel them. */
export class TransferManager extends EventEmitter {
  private transfers = new Map<string, Internal>()
  private seq = 0

  start(kind: TransferKind, label: string, cancel?: () => void, bytes?: number): string {
    const id = `t${++this.seq}`
    this.transfers.set(id, { id, kind, label, state: 'running', startedAt: Date.now(), cancel, bytes })
    this.changed()
    return id
  }

  setCancel(id: string, cancel: () => void): void {
    const t = this.transfers.get(id)
    if (t) t.cancel = cancel
  }

  finish(id: string, error?: unknown): void {
    const t = this.transfers.get(id)
    if (!t || t.state !== 'running') return
    const code = (error as { code?: string } | undefined)?.code
    t.state = error ? (code === 'CANCELLED' ? 'cancelled' : 'error') : 'done'
    t.error = error instanceof Error ? error.message : error ? String(error) : undefined
    t.finishedAt = Date.now()
    delete t.cancel
    this.changed()
    // Forget finished transfers after a while.
    setTimeout(() => {
      this.transfers.delete(id)
      this.changed()
    }, 60_000).unref()
  }

  cancel(id: string): void {
    this.transfers.get(id)?.cancel?.()
  }

  clearFinished(): void {
    for (const [id, t] of this.transfers) if (t.state !== 'running') this.transfers.delete(id)
    this.changed()
  }

  list(): Transfer[] {
    return [...this.transfers.values()].map(({ cancel: _cancel, ...t }) => t)
  }

  private changed(): void {
    this.emit('change', this.list())
  }
}
