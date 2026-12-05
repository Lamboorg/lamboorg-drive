import { Sidebar } from './components/sidebar/Sidebar'
import { TitleBar } from './components/titlebar/TitleBar'
import { BackendProvider, useBackend } from './state/backend'
import { SettingsProvider } from './state/settings'
import { StatusProvider } from './state/status'
import { useShortcuts } from './state/shortcuts'
import { currentLoc, type Tab, TabsProvider, useTabs } from './state/tabs'
import { TransfersProvider } from './state/transfers'
import { UiProvider } from './state/ui'
import { FilesView } from './views/FilesView'
import { RecentView } from './views/RecentView'
import { SettingsView } from './views/SettingsView'
import { SharedView } from './views/SharedView'
import { StatusScreen } from './views/StatusScreens'
import { TrashView } from './views/TrashView'
import { WebView } from './views/WebView'

export function App() {
  return (
    <SettingsProvider>
      <UiProvider>
        <BackendProvider>
          <TransfersProvider>
            <StatusProvider>
              <Shell />
            </StatusProvider>
          </TransfersProvider>
        </BackendProvider>
      </UiProvider>
    </SettingsProvider>
  )
}

function Shell() {
  const { status, account } = useBackend()

  if (status?.state !== 'ready' || !account) {
    return (
      <div className="app">
        <TitleBar showTabs={false} />
        <div className="body">
          <main className="page page--gate">
            <StatusScreen />
          </main>
        </div>
      </div>
    )
  }

  // Tabs are remembered separately for demo and Proton mode.
  return (
    <TabsProvider key={account.mode} scope={account.mode}>
      <Workspace />
    </TabsProvider>
  )
}

function Workspace() {
  const { tabs, activeId } = useTabs()
  useShortcuts(activeId)

  return (
    <div className="app">
      <TitleBar showTabs />
      <div className="body">
        <Sidebar />
        <main className="page">
          {/* Every tab stays mounted (keeps scroll, webviews, state); only the active one is visible. */}
          {tabs.map((tab) => (
            <div key={tab.id} className={`tabpane${tab.id === activeId ? ' is-active' : ''}`} aria-hidden={tab.id !== activeId}>
              <TabContent tab={tab} active={tab.id === activeId} />
            </div>
          ))}
        </main>
      </div>
    </div>
  )
}

function TabContent({ tab, active }: { tab: Tab; active: boolean }) {
  const loc = currentLoc(tab)
  switch (loc.kind) {
    case 'files':
      return <FilesView key={`${loc.root}:${loc.trail.at(-1)?.id}`} loc={loc} tabId={tab.id} active={active} />
    case 'shared':
      return <SharedView tabId={tab.id} active={active} />
    case 'recent':
      return <RecentView tabId={tab.id} active={active} />
    case 'trash':
      return <TrashView tabId={tab.id} active={active} />
    case 'settings':
      return <SettingsView />
    case 'web':
      return <WebView key={loc.url} loc={loc} tabId={tab.id} />
  }
}
