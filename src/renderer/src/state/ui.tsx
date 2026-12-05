import { createContext, ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ContextMenu } from '../components/common/ContextMenu'
import { ConfirmModal, PromptModal } from '../components/common/Modal'
import { Toasts } from '../components/common/Toasts'

export type MenuEntry =
  | {
      label: string
      icon?: LucideIcon
      onSelect: () => void
      danger?: boolean
      disabled?: boolean
      hint?: string
    }
  | { separator: true }

export interface ToastOptions {
  kind?: 'info' | 'success' | 'error'
  action?: { label: string; run: () => void }
  duration?: number
}

export interface Toast extends ToastOptions {
  id: number
  message: string
}

export interface PromptOptions {
  title: string
  label?: string
  initial?: string
  confirmLabel?: string
  /** Select only the part before the extension (rename). */
  selectStem?: boolean
}

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
}

interface UiCtx {
  toast: (message: string, opts?: ToastOptions) => void
  prompt: (opts: PromptOptions) => Promise<string | null>
  confirm: (opts: ConfirmOptions) => Promise<boolean>
  openMenu: (pos: { x: number; y: number }, items: MenuEntry[]) => void
}

const Ctx = createContext<UiCtx | null>(null)

type ModalState =
  | { kind: 'prompt'; opts: PromptOptions; resolve: (v: string | null) => void }
  | { kind: 'confirm'; opts: ConfirmOptions; resolve: (v: boolean) => void }

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [modal, setModal] = useState<ModalState | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; key: number } | null>(null)
  const seq = useRef(0)

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  const toast = useCallback(
    (message: string, opts: ToastOptions = {}) => {
      const id = ++seq.current
      setToasts((t) => [...t.slice(-3), { id, message, ...opts }])
      const duration = opts.duration ?? (opts.kind === 'error' ? 7000 : opts.action ? 6000 : 3500)
      window.setTimeout(() => dismiss(id), duration)
    },
    [dismiss]
  )

  const prompt = useCallback(
    (opts: PromptOptions) => new Promise<string | null>((resolve) => setModal({ kind: 'prompt', opts, resolve })),
    []
  )
  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setModal({ kind: 'confirm', opts, resolve })),
    []
  )
  const openMenu = useCallback(
    (pos: { x: number; y: number }, items: MenuEntry[]) => setMenu({ ...pos, items, key: ++seq.current }),
    []
  )

  const value = useMemo(() => ({ toast, prompt, confirm, openMenu }), [toast, prompt, confirm, openMenu])

  return (
    <Ctx.Provider value={value}>
      {children}
      {menu && <ContextMenu key={menu.key} x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {modal?.kind === 'prompt' && (
        <PromptModal
          {...modal.opts}
          onDone={(v) => {
            modal.resolve(v)
            setModal(null)
          }}
        />
      )}
      {modal?.kind === 'confirm' && (
        <ConfirmModal
          {...modal.opts}
          onDone={(v) => {
            modal.resolve(v)
            setModal(null)
          }}
        />
      )}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </Ctx.Provider>
  )
}

export function useUi(): UiCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useUi outside UiProvider')
  return ctx
}
