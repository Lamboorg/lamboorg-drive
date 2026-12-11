import { createContext, ReactNode, useContext, useEffect, useMemo, useReducer } from 'react'
import { isProtonDocCreateUrl, PROTON_URLS } from '@shared/proton'
import type { Crumb } from '@shared/types'

/**
 * Browser-style tabs. Each tab has its own back/forward history of
 * "locations". The sidebar navigates the active tab; middle-click or
 * Ctrl+click opens things in a new tab.
 */

export const ROOT_CRUMB: Crumb = { id: '@root', ref: '@root', name: 'My files' }

export type Loc =
  | { kind: 'files'; root: 'my-files' | 'shared'; trail: Crumb[] }
  | { kind: 'shared' }
  | { kind: 'recent' }
  | { kind: 'trash' }
  | { kind: 'settings' }
  | {
      kind: 'web'
      url: string
      title: string
      /** Set once a "new document" tab has made its file: the address that opens it (see safeLoc). */
      openUrl?: string
    }

export type Section = 'files' | 'shared' | 'recent' | 'trash' | 'settings' | 'web'

export interface Tab {
  id: string
  history: Loc[]
  index: number
}

interface State {
  tabs: Tab[]
  activeId: string
  closed: Tab[]
}

type Action =
  | { type: 'new'; loc?: Loc; background?: boolean }
  | { type: 'close'; id?: string }
  | { type: 'close-others'; id: string }
  | { type: 'activate'; id: string }
  | { type: 'activate-index'; index: number }
  | { type: 'cycle'; delta: number }
  | { type: 'navigate'; loc: Loc; id?: string }
  | { type: 'replace'; loc: Loc; id?: string }
  | { type: 'back'; id?: string }
  | { type: 'forward'; id?: string }
  | { type: 'move'; id: string; toIndex: number }
  | { type: 'reopen' }
  | { type: 'open-singleton'; loc: Loc }

export const homeLoc = (): Loc => ({ kind: 'files', root: 'my-files', trail: [ROOT_CRUMB] })

let seq = 0
const newId = () => `tab-${Date.now().toString(36)}-${(seq++).toString(36)}`
const makeTab = (loc: Loc = homeLoc()): Tab => ({ id: newId(), history: [loc], index: 0 })

export const currentLoc = (tab: Tab): Loc => tab.history[tab.index]

/**
 * A docs.proton.me "create" link makes a new blank file every time it loads, so it must only run
 * from the New menu. Restored, reopened or duplicated tabs open the file it made instead, or
 * Proton Drive if it never got that far.
 */
export function safeLoc(loc: Loc): Loc {
  if (loc.kind !== 'web' || !isProtonDocCreateUrl(loc.url)) return loc
  if (loc.openUrl && !isProtonDocCreateUrl(loc.openUrl)) return { kind: 'web', url: loc.openUrl, title: loc.title }
  return { kind: 'web', url: PROTON_URLS.drive, title: 'Proton Drive' }
}

const safeTab = (tab: Tab): Tab => ({ ...tab, history: tab.history.map(safeLoc) })

function sameLoc(a: Loc, b: Loc): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'files' && b.kind === 'files') {
    return a.root === b.root && a.trail.at(-1)?.id === b.trail.at(-1)?.id
  }
  if (a.kind === 'web' && b.kind === 'web') return a.url === b.url
  return true
}

function updateTab(state: State, id: string | undefined, fn: (t: Tab) => Tab): State {
  const target = id ?? state.activeId
  return { ...state, tabs: state.tabs.map((t) => (t.id === target ? fn(t) : t)) }
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'new': {
      const tab = makeTab(action.loc)
      const at = state.tabs.findIndex((t) => t.id === state.activeId) + 1
      const tabs = [...state.tabs.slice(0, at), tab, ...state.tabs.slice(at)]
      return { ...state, tabs, activeId: action.background ? state.activeId : tab.id }
    }
    case 'close': {
      const closeId = action.id ?? state.activeId
      const idx = state.tabs.findIndex((t) => t.id === closeId)
      if (idx < 0) return state
      const closedTab = state.tabs[idx]
      let tabs = state.tabs.filter((t) => t.id !== closeId)
      if (tabs.length === 0) tabs = [makeTab()]
      let activeId = state.activeId
      if (activeId === closeId) activeId = (tabs[idx] ?? tabs[idx - 1] ?? tabs[0]).id
      return { tabs, activeId, closed: [closedTab, ...state.closed].slice(0, 20) }
    }
    case 'close-others': {
      const keep = state.tabs.find((t) => t.id === action.id)
      if (!keep) return state
      const closed = state.tabs.filter((t) => t.id !== action.id)
      return { tabs: [keep], activeId: keep.id, closed: [...closed, ...state.closed].slice(0, 20) }
    }
    case 'activate':
      return state.tabs.some((t) => t.id === action.id) ? { ...state, activeId: action.id } : state
    case 'activate-index': {
      const tab = action.index < 0 ? state.tabs.at(-1) : state.tabs[action.index]
      return tab ? { ...state, activeId: tab.id } : state
    }
    case 'cycle': {
      const idx = state.tabs.findIndex((t) => t.id === state.activeId)
      const next = (idx + action.delta + state.tabs.length) % state.tabs.length
      return { ...state, activeId: state.tabs[next].id }
    }
    case 'navigate':
      return updateTab(state, action.id, (t) => {
        if (sameLoc(currentLoc(t), action.loc)) return { ...t, history: replaceAt(t.history, t.index, action.loc) }
        const history = [...t.history.slice(0, t.index + 1), action.loc].slice(-50)
        return { ...t, history, index: history.length - 1 }
      })
    case 'replace':
      return updateTab(state, action.id, (t) => ({ ...t, history: replaceAt(t.history, t.index, action.loc) }))
    case 'back':
      return updateTab(state, action.id, (t) => ({ ...t, index: Math.max(0, t.index - 1) }))
    case 'forward':
      return updateTab(state, action.id, (t) => ({ ...t, index: Math.min(t.history.length - 1, t.index + 1) }))
    case 'move': {
      const from = state.tabs.findIndex((t) => t.id === action.id)
      if (from < 0) return state
      const to = Math.max(0, Math.min(state.tabs.length - 1, action.toIndex))
      if (from === to) return state
      const tabs = [...state.tabs]
      const [tab] = tabs.splice(from, 1)
      tabs.splice(to, 0, tab)
      return { ...state, tabs }
    }
    case 'reopen': {
      const [tab, ...rest] = state.closed
      if (!tab) return state
      const revived = { ...safeTab(tab), id: newId() }
      return { tabs: [...state.tabs, revived], activeId: revived.id, closed: rest }
    }
    case 'open-singleton': {
      const existing = state.tabs.find((t) => sameLoc(currentLoc(t), action.loc))
      if (existing) return { ...state, activeId: existing.id }
      return reducer(state, { type: 'new', loc: action.loc })
    }
  }
}

function replaceAt<T>(arr: T[], i: number, v: T): T[] {
  const copy = [...arr]
  copy[i] = v
  return copy
}

// ---------------------------------------------------------------- labels

export function locTitle(loc: Loc): string {
  switch (loc.kind) {
    case 'files':
      return loc.trail.at(-1)?.name ?? 'My files'
    case 'shared':
      return 'Shared'
    case 'recent':
      return 'Recent'
    case 'trash':
      return 'Trash'
    case 'settings':
      return 'Settings'
    case 'web':
      return loc.title || 'Proton'
  }
}

export function locSection(loc: Loc): Section {
  if (loc.kind === 'files') return loc.root === 'shared' ? 'shared' : 'files'
  return loc.kind
}

// ---------------------------------------------------------------- persistence

const storageKey = (scope: string) => `lamboorg.tabs.v1.${scope}`

function load(scope: string): State {
  try {
    const raw = localStorage.getItem(storageKey(scope))
    if (raw) {
      const parsed = JSON.parse(raw) as { tabs: Tab[]; activeId: string }
      if (parsed.tabs?.length) {
        const tabs = parsed.tabs.map((t) => ({ ...safeTab(t), id: newId(), index: Math.min(t.index, t.history.length - 1) }))
        const activeIdx = Math.max(0, parsed.tabs.findIndex((t) => t.id === parsed.activeId))
        return { tabs, activeId: tabs[activeIdx].id, closed: [] }
      }
    }
  } catch {
    /* corrupted or unavailable storage → fresh start */
  }
  const tab = makeTab()
  return { tabs: [tab], activeId: tab.id, closed: [] }
}

// ---------------------------------------------------------------- context

interface TabsCtx {
  tabs: Tab[]
  activeId: string
  active: Tab
  activeLoc: Loc
  canReopen: boolean
  dispatch: (a: Action) => void
  navigate: (loc: Loc, opts?: { newTab?: boolean; background?: boolean }) => void
}

const Ctx = createContext<TabsCtx | null>(null)

export function TabsProvider({ scope, children }: { scope: string; children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, scope, load)

  useEffect(() => {
    try {
      const slim = state.tabs.map((t) => ({ ...t, history: t.history.slice(-15), index: Math.min(t.index, 14) }))
      localStorage.setItem(storageKey(scope), JSON.stringify({ tabs: slim, activeId: state.activeId }))
    } catch {
      /* ignore quota / unavailable */
    }
  }, [state.tabs, state.activeId, scope])

  const value = useMemo<TabsCtx>(() => {
    const active = state.tabs.find((t) => t.id === state.activeId) ?? state.tabs[0]
    return {
      tabs: state.tabs,
      activeId: active.id,
      active,
      activeLoc: currentLoc(active),
      canReopen: state.closed.length > 0,
      dispatch,
      navigate: (loc, opts) => {
        if (opts?.newTab) dispatch({ type: 'new', loc, background: opts.background })
        else dispatch({ type: 'navigate', loc })
      }
    }
  }, [state])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useTabs(): TabsCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useTabs outside TabsProvider')
  return ctx
}

export function sectionLoc(section: Exclude<Section, 'web'>): Loc {
  switch (section) {
    case 'files':
      return homeLoc()
    case 'shared':
      return { kind: 'shared' }
    case 'recent':
      return { kind: 'recent' }
    case 'trash':
      return { kind: 'trash' }
    case 'settings':
      return { kind: 'settings' }
  }
}
