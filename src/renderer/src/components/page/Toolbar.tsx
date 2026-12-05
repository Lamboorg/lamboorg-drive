import { ArrowLeft, ArrowRight, RotateCw, Search, X } from 'lucide-react'
import { ReactNode, RefObject } from 'react'
import { useTabs } from '../../state/tabs'
import { Spinner } from '../common/Spinner'
import { Tooltip } from '../common/Tooltip'

interface Props {
  tabId: string
  search: string
  onSearch: (v: string) => void
  searchRef: RefObject<HTMLInputElement | null>
  placeholder: string
  loading?: boolean
  onRefresh: () => void
  children?: ReactNode
}

/** Back / forward / refresh · search · view-specific actions. */
export function Toolbar({ tabId, search, onSearch, searchRef, placeholder, loading, onRefresh, children }: Props) {
  const { tabs, dispatch } = useTabs()
  const tab = tabs.find((t) => t.id === tabId)
  const canBack = !!tab && tab.index > 0
  const canForward = !!tab && tab.index < tab.history.length - 1

  return (
    <div className="toolbar">
      <div className="toolbar__nav">
        <Tooltip label="Back" hint="Alt+←" side="bottom">
          <button className="icon-btn" disabled={!canBack} onClick={() => dispatch({ type: 'back', id: tabId })}>
            <ArrowLeft size={16} />
          </button>
        </Tooltip>
        <Tooltip label="Forward" hint="Alt+→" side="bottom">
          <button className="icon-btn" disabled={!canForward} onClick={() => dispatch({ type: 'forward', id: tabId })}>
            <ArrowRight size={16} />
          </button>
        </Tooltip>
        <Tooltip label="Refresh" hint="Ctrl+R" side="bottom">
          <button className="icon-btn" onClick={onRefresh}>
            {loading ? <Spinner size={13} /> : <RotateCw size={15} />}
          </button>
        </Tooltip>
      </div>

      <label className="search">
        <Search size={15} className="search__icon" />
        <input
          ref={searchRef}
          className="search__input"
          value={search}
          placeholder={placeholder}
          spellCheck={false}
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onSearch('')
              e.currentTarget.blur()
            }
          }}
        />
        {search ? (
          <button className="search__clear" aria-label="Clear search" onClick={() => onSearch('')}>
            <X size={13} />
          </button>
        ) : (
          <kbd className="search__kbd">Ctrl K</kbd>
        )}
      </label>

      <div className="toolbar__actions">{children}</div>
    </div>
  )
}
