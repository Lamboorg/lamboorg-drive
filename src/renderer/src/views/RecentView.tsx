import { Clock3 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { DriveItem } from '@shared/types'
import { api } from '../api'
import { EmptyState } from '../components/common/EmptyState'
import { ItemsPane } from '../components/files/ItemsPane'
import { itemMenu } from '../components/files/menus'
import { useItemActions } from '../components/files/useItemActions'
import { PageHeader } from '../components/page/PageHeader'
import { StatusBar } from '../components/page/StatusBar'
import { Toolbar } from '../components/page/Toolbar'
import { plural } from '../lib/format'
import { useCommand } from '../state/commands'
import { useQuery } from '../state/query'
import { useSettings } from '../state/settings'

export function RecentView({ tabId, active }: { tabId: string; active: boolean }) {
  const { settings, update } = useSettings()
  const actions = useItemActions()
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const query = useQuery('recent', () => api.drive.recent(), active)

  const { items, openedAt } = useMemo(() => {
    const entries = query.data ?? []
    return {
      items: query.data ? entries.map((e) => e.item) : undefined,
      openedAt: new Map(entries.map((e) => [e.item.id, e.at]))
    }
  }, [query.data])

  const open = (item: DriveItem) => void actions.openFile(item)
  useCommand(active, { 'focus-search': () => searchRef.current?.focus(), refresh: () => query.refresh() })

  return (
    <div className="view">
      <PageHeader title="Recent" subtitle="Pick up where you left off." />
      <Toolbar
        tabId={tabId}
        search={search}
        onSearch={setSearch}
        searchRef={searchRef}
        placeholder="Search recent files"
        loading={query.loading && !!items}
        onRefresh={query.refresh}
      />
      <ItemsPane
        items={items}
        loading={query.loading}
        error={query.error}
        variant="recent"
        active={active}
        filter={search}
        viewMode={settings.viewMode}
        onViewMode={(viewMode) => void update({ viewMode })}
        title="Recently opened"
        dateLabel="Opened"
        dateOf={(i) => openedAt.get(i.id)}
        onRetry={query.refresh}
        onOpen={open}
        onDelete={(sel) => void actions.trash(sel)}
        onRename={(item) => void actions.rename(item)}
        buildMenu={(sel) => itemMenu(sel, { variant: 'recent', actions, open, trail: [] })}
        emptyState={<EmptyState icon={Clock3} title="No recent files" text="Files you open or download from Lamboorg Drive appear here." />}
      />
      <StatusBar left={items ? plural(items.length, 'file') : 'Loading…'} />
    </div>
  )
}
