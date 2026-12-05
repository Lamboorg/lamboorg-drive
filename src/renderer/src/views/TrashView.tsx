import { RotateCcw, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { DriveItem } from '@shared/types'
import { api } from '../api'
import { EmptyState } from '../components/common/EmptyState'
import { ItemsPane } from '../components/files/ItemsPane'
import { itemMenu } from '../components/files/menus'
import { useItemActions } from '../components/files/useItemActions'
import { PageHeader } from '../components/page/PageHeader'
import { StatusBar } from '../components/page/StatusBar'
import { Toolbar } from '../components/page/Toolbar'
import { formatBytes, plural } from '../lib/format'
import { useCommand } from '../state/commands'
import { useQuery } from '../state/query'
import { useSettings } from '../state/settings'

export function TrashView({ tabId, active }: { tabId: string; active: boolean }) {
  const { settings, update } = useSettings()
  const actions = useItemActions()
  const [search, setSearch] = useState('')
  const [selection, setSelection] = useState<DriveItem[]>([])
  const searchRef = useRef<HTMLInputElement>(null)
  const query = useQuery('trash', () => api.drive.trash(), active)
  const items = query.data
  const total = items?.reduce((s, i) => s + (i.size ?? 0), 0) ?? 0

  useCommand(active, { 'focus-search': () => searchRef.current?.focus(), refresh: () => query.refresh() })

  return (
    <div className="view">
      <PageHeader title="Trash" subtitle="Recently deleted files and folders. Restore them or delete them for good." />
      <Toolbar
        tabId={tabId}
        search={search}
        onSearch={setSearch}
        searchRef={searchRef}
        placeholder="Search trash"
        loading={query.loading && !!items}
        onRefresh={query.refresh}
      >
        <button className="btn" disabled={!items?.length} onClick={() => items && void actions.restore(items)}>
          <RotateCcw size={15} /> Restore all
        </button>
        <button
          className="btn btn--primary"
          disabled={!items?.length}
          onClick={() => items && void actions.emptyTrash(items.length)}
        >
          <Trash2 size={15} /> Empty trash
        </button>
      </Toolbar>
      <ItemsPane
        items={items}
        loading={query.loading}
        error={query.error}
        variant="trash"
        active={active}
        filter={search}
        viewMode={settings.viewMode}
        onViewMode={(viewMode) => void update({ viewMode })}
        title="Deleted files"
        onRetry={query.refresh}
        onOpen={() => {}}
        onSelectionChange={setSelection}
        onDelete={(sel) => void actions.deleteForever(sel)}
        buildMenu={(sel) => itemMenu(sel, { variant: 'trash', actions, open: () => {}, trail: [] })}
        emptyState={<EmptyState icon={Trash2} title="Trash is empty" text="Deleted items stay here until you empty the trash." />}
      />
      <StatusBar
        left={
          items ? (
            <>
              {plural(items.length, 'item')} · {formatBytes(total)}
              {selection.length > 0 && <span className="statusbar__sel">{selection.length} selected</span>}
            </>
          ) : (
            'Loading…'
          )
        }
      />
    </div>
  )
}
