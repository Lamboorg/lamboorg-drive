import { ArrowDown, ArrowUp, Cloud, CloudCheck, HardDriveDownload, LayoutGrid, Link2, List, MoreHorizontal } from 'lucide-react'
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import type { DriveItem } from '@shared/types'
import { api } from '../../api'
import { formatBytes, formatDate, formatShortDate } from '../../lib/format'
import { kindLabel } from '../../lib/fileTypes'
import type { MenuEntry } from '../../state/ui'
import { useUi } from '../../state/ui'
import { FileIcon } from '../common/FileIcon'

export type Variant = 'files' | 'shared' | 'recent' | 'trash'
type SortKey = 'name' | 'date' | 'size'

const ITEMS_MIME = 'application/x-lamboorg-items'

interface Props {
  items: DriveItem[] | undefined
  loading: boolean
  error?: Error
  variant: Variant
  /** Is this tab visible? Keyboard shortcuts only apply to the visible pane. */
  active: boolean
  filter: string
  viewMode: 'list' | 'grid'
  onViewMode: (m: 'list' | 'grid') => void
  /** Show folders as cards above the file table (My files style). */
  folderCards?: boolean
  title?: string
  emptyState: ReactNode
  /** Per-item override for the date column (e.g. "opened" time in Recent). */
  dateOf?: (item: DriveItem) => string | undefined
  dateLabel?: string
  onRetry?: () => void
  onOpen: (item: DriveItem, opts: { newTab: boolean }) => void
  buildMenu: (selection: DriveItem[]) => MenuEntry[]
  /** Right-click on empty space (e.g. New folder / document / upload). */
  backgroundMenu?: () => MenuEntry[]
  onMove?: (items: DriveItem[], target: DriveItem) => void
  onUploadInto?: (target: DriveItem, paths: string[]) => void
  onDelete?: (items: DriveItem[]) => void
  onRename?: (item: DriveItem) => void
  onSelectionChange?: (items: DriveItem[]) => void
}

export function ItemsPane(props: Props) {
  const {
    items,
    loading,
    error,
    variant,
    active,
    filter,
    viewMode,
    folderCards,
    emptyState,
    onOpen,
    buildMenu,
    onMove,
    onUploadInto,
    onSelectionChange
  } = props
  const { openMenu } = useUi()
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const anchor = useRef<string | null>(null)
  const paneRef = useRef<HTMLDivElement>(null)

  const dateOf = props.dateOf ?? ((i: DriveItem) => (variant === 'trash' ? i.trashed : i.modified))

  // Filter + sort. Folders always first.
  const { folders, files, ordered } = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const list = (items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q))
    const cmp = (a: DriveItem, b: DriveItem) => {
      let r = 0
      if (sort.key === 'size') r = (a.size ?? -1) - (b.size ?? -1)
      else if (sort.key === 'date') r = (dateOf(a) ?? '').localeCompare(dateOf(b) ?? '')
      if (r === 0) r = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      return r * sort.dir
    }
    const folders = list.filter((i) => i.type === 'folder').sort(cmp)
    const files = list.filter((i) => i.type === 'file').sort(cmp)
    return { folders, files, ordered: [...folders, ...files] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, filter, sort, variant, props.dateOf])

  // Drop selection entries that disappeared after a refresh.
  useEffect(() => {
    setSelected((sel) => {
      const ids = new Set(ordered.map((i) => i.id))
      const next = new Set([...sel].filter((id) => ids.has(id)))
      return next.size === sel.size ? sel : next
    })
  }, [ordered])

  const selection = useMemo(() => ordered.filter((i) => selected.has(i.id)), [ordered, selected])
  useEffect(() => onSelectionChange?.(selection), [selection, onSelectionChange])

  const selectOnly = (id: string) => {
    setSelected(new Set([id]))
    anchor.current = id
  }

  const onItemClick = (e: React.MouseEvent, item: DriveItem) => {
    e.stopPropagation()
    paneRef.current?.focus({ preventScroll: true })
    if (e.shiftKey && anchor.current) {
      const a = ordered.findIndex((i) => i.id === anchor.current)
      const b = ordered.findIndex((i) => i.id === item.id)
      const [from, to] = a < b ? [a, b] : [b, a]
      setSelected(new Set(ordered.slice(from, to + 1).map((i) => i.id)))
    } else if (e.ctrlKey || e.metaKey) {
      setSelected((sel) => {
        const next = new Set(sel)
        if (next.has(item.id)) next.delete(item.id)
        else next.add(item.id)
        return next
      })
      anchor.current = item.id
    } else {
      selectOnly(item.id)
    }
  }

  const onItemContext = (e: React.MouseEvent, item: DriveItem) => {
    e.preventDefault()
    e.stopPropagation()
    let sel = selection
    if (!selected.has(item.id)) {
      selectOnly(item.id)
      sel = [item]
    }
    openMenu({ x: e.clientX, y: e.clientY }, buildMenu(sel))
  }

  const onMoreClick = (e: React.MouseEvent, item: DriveItem) => {
    e.stopPropagation()
    const sel = selected.has(item.id) ? selection : [item]
    if (!selected.has(item.id)) selectOnly(item.id)
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    openMenu({ x: r.right - 200, y: r.bottom + 4 }, buildMenu(sel))
  }

  const onOpenItem = (e: React.MouseEvent, item: DriveItem) => {
    e.stopPropagation()
    onOpen(item, { newTab: false })
  }

  const onAux = (e: React.MouseEvent, item: DriveItem) => {
    if (e.button === 1 && item.type === 'folder') {
      e.preventDefault()
      onOpen(item, { newTab: true })
    }
  }

  // ---- drag & drop (move into folders, or upload files from the file manager into a folder)
  const dragProps = (item: DriveItem) =>
    variant === 'trash'
      ? {}
      : {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            const dragged = selected.has(item.id) ? selection : [item]
            if (!selected.has(item.id)) selectOnly(item.id)
            e.dataTransfer.setData(ITEMS_MIME, JSON.stringify(dragged.map((d) => d.id)))
            e.dataTransfer.effectAllowed = 'move'
          }
        }

  const dropProps = (target: DriveItem) =>
    target.type !== 'folder' || variant === 'trash'
      ? {}
      : {
          onDragOver: (e: React.DragEvent) => {
            const internal = e.dataTransfer.types.includes(ITEMS_MIME) && !!onMove
            const external = e.dataTransfer.types.includes('Files') && !!onUploadInto
            if (!internal && !external) return
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = internal ? 'move' : 'copy'
            if (dropTarget !== target.id) setDropTarget(target.id)
          },
          onDragLeave: () => setDropTarget((t) => (t === target.id ? null : t)),
          onDrop: (e: React.DragEvent) => {
            e.preventDefault()
            e.stopPropagation()
            setDropTarget(null)
            const raw = e.dataTransfer.getData(ITEMS_MIME)
            if (raw && onMove) {
              const ids = new Set(JSON.parse(raw) as string[])
              const dragged = ordered.filter((i) => ids.has(i.id) && i.id !== target.id)
              if (dragged.length) onMove(dragged, target)
            } else if (e.dataTransfer.files.length && onUploadInto) {
              const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean)
              onUploadInto(target, paths)
            }
          }
        }

  // ---- keyboard
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!active || (e.target as HTMLElement).closest('input, textarea')) return
    const idx = ordered.findIndex((i) => i.id === anchor.current)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      const next = ordered[Math.max(0, Math.min(ordered.length - 1, idx + step))]
      if (!next) return
      if (e.shiftKey) setSelected((s) => new Set([...s, next.id]))
      else setSelected(new Set([next.id]))
      anchor.current = next.id
      document.querySelector(`[data-item-id="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && selection.length === 1) {
      onOpen(selection[0], { newTab: e.ctrlKey })
    } else if (e.key === 'Delete' && selection.length && props.onDelete) {
      props.onDelete(selection)
    } else if (e.key === 'F2' && selection.length === 1 && props.onRename) {
      props.onRename(selection[0])
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      setSelected(new Set(ordered.map((i) => i.id)))
    } else if (e.key === 'Escape') {
      setSelected(new Set())
    } else if (e.key === 'F10' && e.shiftKey && selection.length) {
      const el = document.querySelector(`[data-item-id="${CSS.escape(selection[0].id)}"]`)
      const r = el?.getBoundingClientRect()
      if (r) openMenu({ x: r.left + 40, y: r.bottom }, buildMenu(selection))
    }
  }

  // ---- render helpers
  const rowClass = (item: DriveItem) =>
    `${selected.has(item.id) ? ' is-selected' : ''}${dropTarget === item.id ? ' is-drop' : ''}`

  const sortHeader = (key: SortKey, label: string, align?: 'end') => (
    <button
      className={`thead__cell thead__sort${sort.key === key ? ' is-sorted' : ''}${align ? ' is-end' : ''}`}
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((s.dir * -1) as 1 | -1) : 1 }))}
    >
      {label}
      {sort.key === key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
    </button>
  )

  const dateLabel = props.dateLabel ?? (variant === 'trash' ? 'Deleted' : 'Last modified')
  const showAvailability = variant === 'files' || variant === 'recent'
  const showOwner = variant === 'shared'
  const tableItems = folderCards && viewMode === 'list' ? files : ordered
  const cols = `grid-cols--${variant}`

  if (error && !items) {
    return (
      <div className="pane-state">
        <p className="pane-state__title">Couldn't load this folder</p>
        <p className="pane-state__text">{error.message}</p>
        {props.onRetry && (
          <button className="btn" onClick={props.onRetry}>
            Try again
          </button>
        )}
      </div>
    )
  }

  const isEmpty = !loading && items && ordered.length === 0

  return (
    <div
      ref={paneRef}
      className="pane"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onClick={() => setSelected(new Set())}
      onContextMenu={(e) => {
        const target = e.target as HTMLElement
        if (!props.backgroundMenu || target.closest('button, input, a')) {
          if (e.target === e.currentTarget) e.preventDefault()
          return
        }
        e.preventDefault()
        setSelected(new Set())
        openMenu({ x: e.clientX, y: e.clientY }, props.backgroundMenu())
      }}
    >
      {folderCards && viewMode === 'list' && folders.length > 0 && (
        <section className="pane__section">
          <div className="section-head">
            <h3 className="section-head__title">Folders</h3>
          </div>
          <div className="cards">
            {folders.map((f) => (
              <div
                key={f.id}
                data-item-id={f.id}
                className={`card${rowClass(f)}`}
                onClick={(e) => onItemClick(e, f)}
                onDoubleClick={(e) => onOpenItem(e, f)}
                onAuxClick={(e) => onAux(e, f)}
                onContextMenu={(e) => onItemContext(e, f)}
                {...dragProps(f)}
                {...dropProps(f)}
              >
                <FileIcon item={f} size={18} tile />
                <div className="card__text">
                  <div className="card__name">{f.name}</div>
                  <div className="card__meta">
                    {f.isShared ? 'Shared · ' : ''}Edited {formatShortDate(f.modified)}
                  </div>
                </div>
                <button className="icon-btn card__more" aria-label="More" onClick={(e) => onMoreClick(e, f)}>
                  <MoreHorizontal size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="pane__section pane__section--grow">
        <div className="section-head">
          <h3 className="section-head__title">
            {props.title ?? (folderCards && viewMode === 'list' ? 'Files' : 'All items')}
          </h3>
          <div className="viewtoggle" onClick={(e) => e.stopPropagation()}>
            <button
              className={viewMode === 'list' ? 'is-on' : ''}
              aria-label="List view"
              onClick={() => props.onViewMode('list')}
            >
              <List size={15} />
            </button>
            <button
              className={viewMode === 'grid' ? 'is-on' : ''}
              aria-label="Grid view"
              onClick={() => props.onViewMode('grid')}
            >
              <LayoutGrid size={14} />
            </button>
          </div>
        </div>

        {loading && !items ? (
          <Skeleton />
        ) : isEmpty ? (
          <div className="pane-empty">{filter ? <p className="muted">No matches for “{filter}”</p> : emptyState}</div>
        ) : viewMode === 'grid' ? (
          <div className="tiles">
            {ordered.map((item) => (
              <div
                key={item.id}
                data-item-id={item.id}
                className={`tile${rowClass(item)}`}
                onClick={(e) => onItemClick(e, item)}
                onDoubleClick={(e) => onOpenItem(e, item)}
                onAuxClick={(e) => onAux(e, item)}
                onContextMenu={(e) => onItemContext(e, item)}
                {...dragProps(item)}
                {...dropProps(item)}
              >
                <div className={`tile__art tile__art--${item.type}`}>
                  <FileIcon item={item} size={30} />
                  {item.synced ? (
                    <CloudCheck className="tile__badge" size={13} />
                  ) : (
                    item.offline && <HardDriveDownload className="tile__badge" size={13} />
                  )}
                </div>
                <div className="tile__name" title={item.name}>
                  {item.name}
                </div>
                <div className="tile__meta">
                  {item.type === 'folder' ? 'Folder' : `${kindLabel(item)} · ${formatBytes(item.size)}`}
                </div>
              </div>
            ))}
          </div>
        ) : tableItems.length === 0 ? (
          <div className="pane-empty pane-empty--small">
            <p className="muted">No files here yet, just folders.</p>
          </div>
        ) : (
          <div className="table" role="grid">
            <div className={`thead ${cols}`}>
              {sortHeader('name', 'Name')}
              {showOwner && <span className="thead__cell">Owner</span>}
              {sortHeader('date', dateLabel)}
              {sortHeader('size', 'Size')}
              {showAvailability && <span className="thead__cell">Availability</span>}
              <span />
            </div>
            {tableItems.map((item) => (
              <div
                key={item.id}
                role="row"
                data-item-id={item.id}
                className={`trow ${cols}${rowClass(item)}`}
                onClick={(e) => onItemClick(e, item)}
                onDoubleClick={(e) => onOpenItem(e, item)}
                onAuxClick={(e) => onAux(e, item)}
                onContextMenu={(e) => onItemContext(e, item)}
                {...dragProps(item)}
                {...dropProps(item)}
              >
                <span className="tcell tcell--name">
                  <FileIcon item={item} size={16} />
                  <span className="tcell__text">{item.name}</span>
                  {item.isShared && variant !== 'shared' && <Link2 className="tcell__flag" size={13} />}
                </span>
                {showOwner && <span className="tcell muted">{item.owner ?? '—'}</span>}
                <span className="tcell muted">{formatDate(dateOf(item))}</span>
                <span className="tcell muted">{item.type === 'folder' ? '—' : formatBytes(item.size)}</span>
                {showAvailability && (
                  <span className={`tcell avail${item.offline || item.synced ? ' is-offline' : ''}`}>
                    {item.synced ? <CloudCheck size={14} /> : item.offline ? <HardDriveDownload size={14} /> : <Cloud size={14} />}
                    {item.synced ? 'Synced' : item.offline ? 'Available offline' : 'Online only'}
                  </span>
                )}
                <span className="tcell tcell--actions">
                  <button className="icon-btn" aria-label="More" onClick={(e) => onMoreClick(e, item)}>
                    <MoreHorizontal size={16} />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function Skeleton() {
  return (
    <div className="table">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="trow trow--skeleton">
          <span className="skel" style={{ width: `${40 + ((i * 17) % 35)}%` }} />
        </div>
      ))}
    </div>
  )
}
