import { useEffect, useRef } from 'react'

/**
 * Global keyboard shortcuts are handled once in App and broadcast as
 * commands; only the visible view reacts to them.
 */
export type Command =
  | 'focus-search'
  | 'refresh'
  | 'new-folder'
  | 'new-document'
  | 'new-spreadsheet'
  | 'upload'
  | 'select-all'

const EVENT = 'lamboorg:command'

export function sendCommand(cmd: Command): void {
  window.dispatchEvent(new CustomEvent<Command>(EVENT, { detail: cmd }))
}

export function useCommand(active: boolean, handlers: Partial<Record<Command, () => void>>): void {
  const ref = useRef(handlers)
  ref.current = handlers
  useEffect(() => {
    if (!active) return
    const listener = (e: Event) => ref.current[(e as CustomEvent<Command>).detail]?.()
    window.addEventListener(EVENT, listener)
    return () => window.removeEventListener(EVENT, listener)
  }, [active])
}
