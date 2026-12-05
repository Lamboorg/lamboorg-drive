import { Share2, Users } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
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
import { useTabs } from '../state/tabs'

export function SharedView({ tabId, active }: { tabId: string; active: boolean }) {
  const { dispatch } = useTabs()
  const { settings, update } = useSettings()
  const actions = useItemActions()
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'withMe' | 'byMe'>('withMe')
  const [selection, setSelection] = useState<DriveItem[]>([])
  const searchRef = useRef<HTMLInputElement>(null)
  const query = useQuery('shared', () => api.drive.shared(), active)
  const items = query.data?.[tab]

  const open = useCallback(
    (item: DriveItem, opts: { newTab: boolean }) => {
      if (item.type !== 'folder') return void actions.openFile(item)
      const loc = {
        kind: 'files' as const,
        root: tab === 'withMe' ? ('shared' as const) : ('my-files' as const),
        trail:
          tab === 'withMe'
            ? [{ id: item.id, ref: item.ref, name: item.name }]
            : [{ id: '@root', ref: '@root', name: 'My files' }, { id: item.id, ref: item.ref, name: item.name }]
      }
      dispatch(opts.newTab ? { type: 'new', loc, background: true } : { type: 'navigate', loc, id: tabId })
    },
    [actions, dispatch, tab, tabId]
  )

  useCommand(active, { 'focus-search': () => searchRef.current?.focus(), refresh: () => query.refresh() })

  return (
    <div className="view">
      <PageHeader title="Shared" subtitle="Files shared with you, and links you've shared with others." />
      <Toolbar
        tabId={tabId}
        search={search}
        onSearch={setSearch}
        searchRef={searchRef}
        placeholder="Search shared items"
        loading={query.loading && !!items}
        onRefresh={query.refresh}
      >
        <div className="segmented segmented--lg">
          <button className={tab === 'withMe' ? 'is-on' : ''} onClick={() => setTab('withMe')}>
            Shared with me {query.data && <span className="count">{query.data.withMe.length}</span>}
          </button>
          <button className={tab === 'byMe' ? 'is-on' : ''} onClick={() => setTab('byMe')}>
            Shared by me {query.data && <span className="count">{query.data.byMe.length}</span>}
          </button>
        </div>
      </Toolbar>
      <ItemsPane
        key={tab}
        items={items}
        loading={query.loading}
        error={query.error}
        variant="shared"
        active={active}
        filter={search}
        viewMode={settings.viewMode}
        onViewMode={(viewMode) => void update({ viewMode })}
        folderCards={tab === 'withMe'}
        title={tab === 'withMe' ? 'Shared files' : 'Shared links'}
        onRetry={query.refresh}
        onOpen={open}
        onSelectionChange={setSelection}
        onDelete={(sel) => void actions.trash(sel)}
        onRename={(item) => void actions.rename(item)}
        buildMenu={(sel) => itemMenu(sel, { variant: 'shared', actions, open, trail: [] })}
        emptyState={
          tab === 'withMe' ? (
            <EmptyState icon={Users} title="Nothing shared with you yet" text="Folders and files people share with you show up here." />
          ) : (
            <EmptyState icon={Share2} title="You haven't shared anything" text="Right-click a file and choose Copy share link." />
          )
        }
      />
      <StatusBar
        left={
          items ? (
            <>
              {plural(items.length, 'item')}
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
