import { useEffect } from 'react'
import { api } from '../api'
import { sendCommand } from './commands'
import { sectionLoc, useTabs } from './tabs'

const SECTIONS = ['files', 'shared', 'recent', 'trash'] as const

interface Keys {
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
  /** AltGr reads as Ctrl+Alt on some systems; it types characters, so it's never a shortcut. */
  altGraph?: boolean
}

/** Browser-like keyboard + mouse shortcuts for the whole window. */
export function useShortcuts(activeId: string): void {
  const { dispatch, navigate } = useTabs()

  useEffect(() => {
    // Returns true when the key combo was a shortcut.
    const run = ({ key: rawKey, ctrl, shift, alt, altGraph }: Keys): boolean => {
      const key = rawKey.toLowerCase()
      if (ctrl && !shift && key === 't') dispatch({ type: 'new' })
      else if (ctrl && shift && key === 't') dispatch({ type: 'reopen' })
      else if (ctrl && key === 'w') dispatch({ type: 'close' })
      else if (ctrl && key === 'tab') dispatch({ type: 'cycle', delta: shift ? -1 : 1 })
      else if (ctrl && key === 'pagedown') dispatch({ type: 'cycle', delta: 1 })
      else if (ctrl && key === 'pageup') dispatch({ type: 'cycle', delta: -1 })
      else if (ctrl && /^[1-9]$/.test(key)) dispatch({ type: 'activate-index', index: key === '9' ? -1 : Number(key) - 1 })
      else if (alt && key === 'arrowleft') dispatch({ type: 'back' })
      else if (alt && key === 'arrowright') dispatch({ type: 'forward' })
      else if (alt && /^[1-4]$/.test(key)) navigate(sectionLoc(SECTIONS[Number(key) - 1]))
      else if (ctrl && (key === 'k' || key === 'f')) sendCommand('focus-search')
      else if ((ctrl && key === 'r') || key === 'f5') sendCommand('refresh')
      else if (ctrl && shift && key === 'n') sendCommand('new-folder')
      else if (ctrl && alt && !shift && !altGraph && key === 'd') sendCommand('new-document')
      else if (ctrl && alt && !shift && !altGraph && key === 's') sendCommand('new-spreadsheet')
      else if (ctrl && key === 'u') sendCommand('upload')
      else if (ctrl && key === ',') dispatch({ type: 'open-singleton', loc: { kind: 'settings' } })
      else return false
      return true
    }

    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.modal-backdrop')) return // let dialogs own the keyboard
      const altGraph = e.getModifierState('AltGraph')
      if (run({ key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, altGraph })) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    // Mouse back/forward buttons, like a browser.
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) dispatch({ type: 'back' })
      if (e.button === 4) dispatch({ type: 'forward' })
    }

    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mouseup', onMouseUp)
    const offWebview = api.onWebviewShortcut((k) => void run(k))
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mouseup', onMouseUp)
      offWebview()
    }
  }, [dispatch, navigate])

  // Switching tabs pulls focus out of the old tab (e.g. a Proton webview).
  useEffect(() => {
    const el = document.activeElement as HTMLElement | null
    if (el && el !== document.body) el.blur()
  }, [activeId])
}
