import { ChevronDown, FilePlus2, FolderUp, Plus, UploadCloud } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import type { ProtonDocKind } from '@shared/proton'
import type { DriveItem } from '@shared/types'
import { api } from '../api'
import { EmptyState } from '../components/common/EmptyState'
import { ItemsPane } from '../components/files/ItemsPane'
import { itemMenu, newMenu } from '../components/files/menus'
import { useItemActions } from '../components/files/useItemActions'
import { Breadcrumbs } from '../components/page/Breadcrumbs'
import { PageHeader } from '../components/page/PageHeader'
import { StatusBar } from '../components/page/StatusBar'
import { Toolbar } from '../components/page/Toolbar'
import { formatBytes, plural } from '../lib/format'
import { useBackend } from '../state/backend'
import { useCommand } from '../state/commands'
import { useQuery } from '../state/query'
import { useSettings } from '../state/settings'
import { type Loc, useTabs } from '../state/tabs'
import { useUi } from '../state/ui'

type FilesLoc = Extract<Loc, { kind: 'files' }>

/** A folder: My files root, any subfolder, or a folder shared with you. */
export function FilesView({ loc, tabId, active }: { loc: FilesLoc; tabId: string; active: boolean }) {
  const { rootRef } = useBackend()
  const { dispatch } = useTabs()
  const { settings, update } = useSettings()
  const { openMenu } = useUi()
  const actions = useItemActions()
  const [search, setSearch] = useState('')
  const [selection, setSelection] = useState<DriveItem[]>([])
  const [dropping, setDropping] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  const current = loc.trail[loc.trail.length - 1]
  const resolveRef = useCallback((ref: string) => (ref === '@root' ? rootRef : ref), [rootRef])
  const ref = resolveRef(current.ref)
  const query = useQuery(ref ? `list:${ref}` : null, () => api.drive.list(ref as string), active)
  const items = query.data?.items

  // Folder names below the drive root, used to mirror structure for offline copies.
  const trailNames = useMemo(
    () => loc.trail.slice(loc.root === 'my-files' ? 1 : 0).map((c) => c.name),
    [loc.trail, loc.root]
  )

  const open = useCallback(
    (item: DriveItem, opts: { newTab: boolean }) => {
      if (item.type === 'folder') {
        const next: Loc = { ...loc, trail: [...loc.trail, { id: item.id, ref: item.ref, name: item.name }] }
        dispatch(opts.newTab ? { type: 'new', loc: next, background: true } : { type: 'navigate', loc: next, id: tabId })
      } else {
        void actions.openFile(item)
      }
    },
    [loc, dispatch, tabId, actions]
  )

  const goCrumb = (index: number, newTab: boolean) => {
    const next: Loc = { ...loc, trail: loc.trail.slice(0, index + 1) }
    dispatch(newTab ? { type: 'new', loc: next, background: true } : { type: 'navigate', loc: next, id: tabId })
  }

  const showUploadMenu = (e: React.MouseEvent) => {
    if (!ref) return
    const r = e.currentTarget.getBoundingClientRect()
    openMenu({ x: r.right - 190, y: r.bottom + 6 }, [
      { label: 'Upload files…', icon: FilePlus2, hint: 'Ctrl+U', onSelect: () => void actions.pickAndUpload(ref, 'files') },
      { label: 'Upload folder…', icon: FolderUp, onSelect: () => void actions.pickAndUpload(ref, 'folder') }
    ])
  }

  const newDoc = (kind: ProtonDocKind) => ref && void actions.newProtonDoc({ id: current.id, ref }, kind)

  const buildNewMenu = (withUpload: boolean) =>
    newMenu({
      newFolder: () => ref && void actions.newFolder(ref),
      newDoc,
      upload: withUpload ? (kind) => ref && void actions.pickAndUpload(ref, kind) : undefined
    })

  const showNewMenu = (e: React.MouseEvent) => {
    if (!ref) return
    const r = e.currentTarget.getBoundingClientRect()
    openMenu({ x: r.left, y: r.bottom + 6 }, buildNewMenu(false))
  }

  useCommand(active, {
    'focus-search': () => searchRef.current?.focus(),
    refresh: () => query.refresh(),
    'new-folder': () => ref && void actions.newFolder(ref),
    'new-document': () => newDoc('doc'),
    'new-spreadsheet': () => newDoc('sheet'),
    upload: () => ref && void actions.pickAndUpload(ref, 'files')
  })

  // Drop files from the file manager anywhere on the page to upload here.
  const isExternal = (e: React.DragEvent) =>
    e.dataTransfer.types.includes('Files') && !e.dataTransfer.types.includes('application/x-lamboorg-items')

  const title = current.ref === '@root' ? 'My files' : current.name
  const subtitle =
    loc.root === 'shared' ? 'Shared with you' : current.ref === '@root' ? 'All your files in one place, end-to-end encrypted.' : undefined
  const fileCount = items?.filter((i) => i.type === 'file').length ?? 0
  const folderCount = items?.filter((i) => i.type === 'folder').length ?? 0
  const totalSize = items?.reduce((s, i) => s + (i.size ?? 0), 0) ?? 0

  return (
    <div
      className="view"
      onDragEnter={(e) => {
        if (!isExternal(e)) return
        dragDepth.current++
        setDropping(true)
      }}
      onDragOver={(e) => {
        if (isExternal(e)) e.preventDefault()
      }}
      onDragLeave={(e) => {
        if (!isExternal(e)) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDropping(false)
      }}
      onDrop={(e) => {
        dragDepth.current = 0
        setDropping(false)
        if (!isExternal(e) || !ref) return
        e.preventDefault()
        const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean)
        actions.uploadPaths(ref, paths, title)
      }}
    >
      <PageHeader
        title={title}
        subtitle={subtitle}
        above={
          <Breadcrumbs
            crumbs={loc.root === 'shared' ? [{ id: '@shared', ref: '@shared', name: 'Shared' }, ...loc.trail] : loc.trail}
            resolveRef={(r) => (r === '@shared' ? null : resolveRef(r))}
            onGo={(i, newTab) => {
              if (loc.root === 'shared') {
                if (i === 0) dispatch(newTab ? { type: 'new', loc: { kind: 'shared' } } : { type: 'navigate', loc: { kind: 'shared' }, id: tabId })
                else goCrumb(i - 1, newTab)
              } else goCrumb(i, newTab)
            }}
            onDropItems={(ids, target) => {
              const set = new Set(ids)
              const dragged = (items ?? []).filter((i) => set.has(i.id))
              if (dragged.length) void actions.move(dragged, target)
            }}
          />
        }
      />

      <Toolbar
        tabId={tabId}
        search={search}
        onSearch={setSearch}
        searchRef={searchRef}
        placeholder={`Search in ${title}`}
        loading={query.loading && !!items}
        onRefresh={query.refresh}
      >
        <button className="btn" onClick={showNewMenu} disabled={!ref}>
          <Plus size={15} /> New <ChevronDown size={14} className="btn__chev" />
        </button>
        <button className="btn btn--primary" onClick={showUploadMenu}>
          <UploadCloud size={15} /> Upload <ChevronDown size={14} className="btn__chev" />
        </button>
      </Toolbar>

      <ItemsPane
        items={items}
        loading={query.loading}
        error={query.error}
        variant="files"
        active={active}
        filter={search}
        viewMode={settings.viewMode}
        onViewMode={(viewMode) => void update({ viewMode })}
        folderCards
        onRetry={query.refresh}
        onOpen={open}
        onSelectionChange={setSelection}
        onMove={(dragged, target) => void actions.move(dragged, target)}
        onUploadInto={(target, paths) => actions.uploadPaths(target.ref, paths, target.name)}
        onDelete={(sel) => void actions.trash(sel)}
        onRename={(item) => void actions.rename(item)}
        buildMenu={(sel) => itemMenu(sel, { variant: 'files', actions, open, trail: trailNames })}
        backgroundMenu={ref ? () => buildNewMenu(true) : undefined}
        emptyState={
          <EmptyState
            icon={UploadCloud}
            title="This folder is empty"
            text="Drop files here, upload, or start a new document."
            action={
              <>
                <button className="btn btn--primary" onClick={() => ref && void actions.pickAndUpload(ref, 'files')}>
                  <UploadCloud size={15} /> Upload files
                </button>
                <button className="btn" onClick={showNewMenu}>
                  <Plus size={15} /> New <ChevronDown size={14} className="btn__chev" />
                </button>
              </>
            }
          />
        }
      />

      <StatusBar
        left={
          items ? (
            <>
              {folderCount > 0 && `${plural(folderCount, 'folder')} · `}
              {plural(fileCount, 'file')} · {formatBytes(totalSize)}
              {selection.length > 0 && <span className="statusbar__sel">{selection.length} selected</span>}
            </>
          ) : (
            'Loading…'
          )
        }
      />

      {dropping && (
        <div className="dropzone">
          <div className="dropzone__card">
            <UploadCloud size={28} strokeWidth={1.6} />
            <span>
              Drop to upload to <strong>{title}</strong>
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
