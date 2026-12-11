import { CopyPlus, Plus, RotateCcw, X, XSquare } from 'lucide-react'
import { useRef } from 'react'
import { currentLoc, locTitle, safeLoc, useTabs } from '../../state/tabs'
import { useUi } from '../../state/ui'
import { Tooltip } from '../common/Tooltip'
import { tabIcon } from './tabIcon'

const TAB_MIME = 'application/x-lamboorg-tab'

/**
 * Chrome-style tabs living in the title bar. The active tab shares the page
 * background and has curved "flares" at its feet, so it melts into the page.
 * Drag to reorder, middle-click to close, right-click for more.
 */
export function TabStrip() {
  const { tabs, activeId, dispatch, canReopen } = useTabs()
  const { openMenu } = useUi()
  const dragging = useRef<string | null>(null)
  const lastHover = useRef<string | null>(null)

  const activeIndex = tabs.findIndex((t) => t.id === activeId)

  return (
    <div className="tabstrip" role="tablist">
      {tabs.map((tab, i) => {
        const loc = currentLoc(tab)
        const title = locTitle(loc)
        const Icon = tabIcon(loc)
        const isActive = tab.id === activeId
        const beforeActive = i === activeIndex - 1
        return (
          <Tooltip key={tab.id} label={title} side="bottom" delay={900}>
            <div
              role="tab"
              aria-selected={isActive}
              className={`tab${isActive ? ' is-active' : ''}${beforeActive ? ' is-before-active' : ''}`}
              draggable
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  dispatch({ type: 'close', id: tab.id })
                } else if (e.button === 0) {
                  dispatch({ type: 'activate', id: tab.id })
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                openMenu({ x: e.clientX, y: e.clientY }, [
                  { label: 'New tab', icon: Plus, hint: 'Ctrl+T', onSelect: () => dispatch({ type: 'new' }) },
                  { label: 'Duplicate', icon: CopyPlus, onSelect: () => dispatch({ type: 'new', loc: safeLoc(loc) }) },
                  { separator: true },
                  { label: 'Close tab', icon: X, hint: 'Ctrl+W', onSelect: () => dispatch({ type: 'close', id: tab.id }) },
                  {
                    label: 'Close other tabs',
                    icon: XSquare,
                    disabled: tabs.length < 2,
                    onSelect: () => dispatch({ type: 'close-others', id: tab.id })
                  },
                  {
                    label: 'Reopen closed tab',
                    icon: RotateCcw,
                    hint: 'Ctrl+Shift+T',
                    disabled: !canReopen,
                    onSelect: () => dispatch({ type: 'reopen' })
                  }
                ])
              }}
              onDragStart={(e) => {
                dragging.current = tab.id
                e.dataTransfer.setData(TAB_MIME, tab.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => {
                dragging.current = null
                lastHover.current = null
              }}
              onDragOver={(e) => {
                if (!dragging.current || !e.dataTransfer.types.includes(TAB_MIME)) return
                e.preventDefault()
                if (lastHover.current === tab.id || dragging.current === tab.id) return
                lastHover.current = tab.id
                dispatch({ type: 'move', id: dragging.current, toIndex: i })
              }}
              onDrop={(e) => e.preventDefault()}
            >
              <Icon className="tab__icon" size={14} strokeWidth={1.9} />
              <span className="tab__title">{title}</span>
              <button
                className="tab__close"
                aria-label={`Close ${title}`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  dispatch({ type: 'close', id: tab.id })
                }}
              >
                <X size={12} strokeWidth={2.2} />
              </button>
            </div>
          </Tooltip>
        )
      })}
      <Tooltip label="New tab" hint="Ctrl+T" side="bottom">
        <button className="tabstrip__new" onClick={() => dispatch({ type: 'new' })}>
          <Plus size={15} strokeWidth={2} />
        </button>
      </Tooltip>
    </div>
  )
}
