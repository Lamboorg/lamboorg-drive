import { Download, ExternalLink, FolderOpen, GitBranch, LogOut, Moon, RefreshCw, RotateCw, Search, Sun } from 'lucide-react'
import { ReactNode } from 'react'
import { PROTON_URLS } from '@shared/proton'
import type { FileConflictStrategy, ThemeName } from '@shared/types'
import { api, errorMessage } from '../api'
import { formatRelative } from '../lib/format'
import { useStatus } from '../state/status'
import { LogoMark, Wordmark } from '../components/common/Logo'
import { useBackend } from '../state/backend'
import { useSettings } from '../state/settings'
import { useUi } from '../state/ui'

const SHORTCUTS: [string, string][] = [
  ['New tab', 'Ctrl+T'],
  ['Close tab', 'Ctrl+W'],
  ['Reopen closed tab', 'Ctrl+Shift+T'],
  ['Next / previous tab', 'Ctrl+Tab / Ctrl+Shift+Tab'],
  ['Jump to tab', 'Ctrl+1 … 9'],
  ['Back / forward', 'Alt+← / Alt+→'],
  ['My files · Shared · Recent · Trash', 'Alt+1 … 4'],
  ['Search', 'Ctrl+K'],
  ['Refresh', 'Ctrl+R'],
  ['New folder', 'Ctrl+Shift+N'],
  ['New document · spreadsheet', 'Ctrl+Alt+D · Ctrl+Alt+S'],
  ['Upload files', 'Ctrl+U'],
  ['Rename', 'F2'],
  ['Move to trash', 'Delete'],
  ['Open in new tab', 'Middle-click / Ctrl+Enter'],
  ['Settings', 'Ctrl+,']
]

export function SettingsView() {
  const { settings, update: updateSettings } = useSettings()
  const { status, account, setMode, refresh, signOut, checking, setStatus } = useBackend()
  const { sync, update, appInfo } = useStatus()
  const ui = useUi()

  const toggleSync = async (on: boolean) => {
    if (on) {
      const ok = await ui.confirm({
        title: 'Turn on two-way sync?',
        message: `"${settings.syncRemoteName}" on Proton and ${settings.syncLocalDir} will be kept identical. The first sync only merges: files on one side are copied to the other and nothing is deleted. Different versions of the same file are both kept.`,
        confirmLabel: 'Start syncing'
      })
      if (!ok) return
    }
    await api.sync.setEnabled(on)
    await update_({ syncEnabled: on })
  }
  const update_ = updateSettings

  const pickCli = async () => {
    try {
      setStatus(await api.backend.pickCli())
    } catch (err) {
      ui.toast(errorMessage(err), { kind: 'error' })
    }
  }

  const cliInfo =
    status?.state === 'ready' && account?.mode === 'proton'
      ? `Connected · ${account.cliVersion ?? 'proton-drive'}${account.cliUpdate ? ` · ${account.cliUpdate}` : ''}`
      : status?.state === 'signed-out'
        ? `Found at ${status.cliPath} · signed out`
        : status?.state === 'no-cli'
          ? 'Not found'
          : status?.state === 'error'
            ? status.message
            : account?.mode === 'demo'
              ? 'Not used in demo mode'
              : '…'

  return (
    <div className="view view--scroll">
      <div className="settings">
        <header className="settings__head">
          <h1 className="pagehead__title">Settings</h1>
          <p className="pagehead__sub">Lamboorg Drive preferences. Saved on this computer.</p>
        </header>

        <Section title="Appearance">
          <Row label="Theme" desc="Light is pure white with OLED-black controls. Dark is true black for OLED screens.">
            <div className="theme-cards">
              {(['light', 'dark'] as ThemeName[]).map((t) => (
                <button
                  key={t}
                  className={`theme-card theme-card--${t}${settings.theme === t ? ' is-on' : ''}`}
                  onClick={() => void updateSettings({ theme: t })}
                >
                  <span className="theme-card__preview">
                    <span className="tp-side" />
                    <span className="tp-main">
                      <span className="tp-line" />
                      <span className="tp-line tp-line--short" />
                      <span className="tp-btn" />
                    </span>
                  </span>
                  <span className="theme-card__label">
                    {t === 'light' ? <Sun size={13} /> : <Moon size={13} />} {t === 'light' ? 'Light' : 'Dark'}
                  </span>
                </button>
              ))}
            </div>
          </Row>
          <Row label="Sidebar label delay" desc="How long to hover a sidebar icon before its name appears.">
            <div className="range">
              <input
                type="range"
                min={150}
                max={2000}
                step={50}
                value={settings.tooltipDelay}
                onChange={(e) => void updateSettings({ tooltipDelay: Number(e.target.value) })}
              />
              <span className="range__value">{(settings.tooltipDelay / 1000).toFixed(2)} s</span>
            </div>
          </Row>
        </Section>

        <Section title="Account & connection">
          <Row label="Backend" desc="Proton uses the official proton-drive CLI. Demo uses fake local data, nothing leaves your PC.">
            <div className="segmented segmented--lg">
              <button className={settings.mode === 'proton' ? 'is-on' : ''} onClick={() => void setMode('proton')}>
                Proton
              </button>
              <button className={settings.mode === 'demo' ? 'is-on' : ''} onClick={() => void setMode('demo')}>
                Demo
              </button>
            </div>
          </Row>
          <Row label="proton-drive CLI" desc={settings.cliPath ? settings.cliPath : `Auto-detected on PATH and ~/.local/bin · ${cliInfo}`}>
            <div className="row-actions">
              <button className="btn" onClick={() => void pickCli()}>
                <Search size={14} /> Locate…
              </button>
              {settings.cliPath && (
                <button
                  className="btn"
                  onClick={() => void api.backend.resetCli().then(setStatus)}
                >
                  Auto-detect
                </button>
              )}
              <button className="btn" disabled={checking} onClick={() => void refresh()}>
                <RefreshCw size={14} /> Re-check
              </button>
            </div>
          </Row>
          <Row label="Sign in inside Lamboorg" desc="Open Proton's sign-in page in an app window instead of your browser.">
            <Toggle checked={settings.signInInApp} onChange={(v) => void updateSettings({ signInInApp: v })} />
          </Row>
          {account && (
            <Row label={account.email ?? 'Signed in'} desc={account.mode === 'demo' ? 'Demo account' : 'Proton account'}>
              <button className="btn btn--danger-ghost" onClick={() => void signOut()}>
                <LogOut size={14} /> {account.mode === 'demo' ? 'Leave demo' : 'Sign out'}
              </button>
            </Row>
          )}
        </Section>

        <Section title="Two-way sync">
          {!sync?.available ? (
            <Row label="Sign in to use sync" desc="Sync keeps a folder on this PC identical to your Proton Drive. It needs your Proton account (not demo mode)." />
          ) : (
            <>
              <Row
                label="Keep a folder in sync"
                desc="Changes on either side show up on the other. Newest edit wins, the other version is kept as a copy. Deletions go to a trash."
              >
                <Toggle checked={settings.syncEnabled} onChange={(v) => void toggleSync(v)} />
              </Row>
              <Row label="Folder on this PC" desc={settings.syncLocalDir}>
                <div className="row-actions">
                  <button className="btn" onClick={() =>
                      void api.sync.pickLocalDir().then((d) => {
                        if (d) void updateSettings({ syncLocalDir: d })
                      })
                    }>
                    Change…
                  </button>
                  <button className="btn" onClick={() => void api.sync.openFolder()}>
                    <FolderOpen size={14} /> Open
                  </button>
                </div>
              </Row>
              <Row
                label="Proton folder"
                desc={settings.syncRemoteRef ? `${settings.syncRemoteName} (right-click any folder → Sync this folder)` : 'My files (whole drive). Right-click a folder to sync just that one.'}
              >
                {settings.syncRemoteRef && (
                  <button className="btn" onClick={() => void api.sync.setRemote(null, 'My files').then(() => updateSettings({ syncRemoteRef: null, syncRemoteName: 'My files' }))}>
                    Use whole drive
                  </button>
                )}
              </Row>
              <Row label="Check Proton for changes" desc="Changes on this PC are picked up right away.">
                <select
                  className="select"
                  value={settings.syncIntervalSec}
                  onChange={(e) => void updateSettings({ syncIntervalSec: Number(e.target.value) })}
                >
                  <option value={60}>Every minute</option>
                  <option value={120}>Every 2 minutes</option>
                  <option value={300}>Every 5 minutes</option>
                  <option value={900}>Every 15 minutes</option>
                </select>
              </Row>
              <Row label="Ask before deleting more than" desc="If one round would delete more files than this, sync pauses and asks you first.">
                <select
                  className="select"
                  value={settings.syncMaxDeletes}
                  onChange={(e) => void updateSettings({ syncMaxDeletes: Number(e.target.value) })}
                >
                  {[5, 10, 25, 50, 100, 500].map((n) => (
                    <option key={n} value={n}>
                      {n} files
                    </option>
                  ))}
                </select>
              </Row>
              {settings.syncEnabled && (
                <Row
                  label={sync.state === 'syncing' ? 'Syncing…' : sync.state === 'error' ? 'Sync error' : sync.state === 'needs-confirm' ? 'Waiting for you' : 'Up to date'}
                  desc={sync.message ?? (sync.lastSyncAt ? `${sync.tracked} files tracked · last sync ${formatRelative(sync.lastSyncAt)}` : 'First sync starting…')}
                >
                  <button className="btn" disabled={sync.state === 'syncing'} onClick={() => void api.sync.now()}>
                    <RefreshCw size={14} /> Sync now
                  </button>
                </Row>
              )}
            </>
          )}
        </Section>

        <Section title="Background">
          <Row
            label="Keep running in the tray when closed"
            desc="Closing the window keeps sync going. Quit from the tray icon or with Ctrl+Q. On GNOME the tray needs the AppIndicator extension."
          >
            <Toggle checked={settings.runInBackground} onChange={(v) => void updateSettings({ runInBackground: v })} />
          </Row>
          <Row
            label="Start on login"
            desc={appInfo?.canAutostart ? 'Starts hidden in the tray and syncs in the background.' : 'Available in the installed app (AppImage or pacman package).'}
          >
            <Toggle
              checked={settings.startOnLogin}
              onChange={(v) => appInfo?.canAutostart && void updateSettings({ startOnLogin: v })}
            />
          </Row>
        </Section>

        <Section title="Updates">
          <Row
            label={
              !update?.supported
                ? 'Updates'
                : update.state === 'ready'
                  ? `Version ${update.version} is ready`
                  : update.state === 'downloading'
                    ? `Downloading ${update.version ?? 'update'}… ${update.percent ?? 0}%`
                    : update.state === 'available'
                      ? `Version ${update.version} is available`
                      : update.state === 'checking'
                        ? 'Checking for updates…'
                        : update.state === 'error'
                          ? 'Update check failed'
                          : 'Lamboorg Drive is up to date'
            }
            desc={
              !update?.supported
                ? 'Self-updating works in the installed app (AppImage or pacman). This is a dev build: git pull instead.'
                : update.state === 'error'
                  ? update.message
                  : `You have ${update.currentVersion}${update.checkedAt ? ` · checked ${formatRelative(update.checkedAt)}` : ''}. Updates come from GitHub Releases.`
            }
          >
            {update?.supported &&
              (update.state === 'ready' ? (
                <button className="btn btn--primary" onClick={() => void api.update.install()}>
                  <RotateCw size={14} /> Restart to update
                </button>
              ) : update.state === 'available' ? (
                <button className="btn btn--primary" onClick={() => void api.update.download()}>
                  <Download size={14} /> Download
                </button>
              ) : (
                <button className="btn" disabled={update.state === 'checking' || update.state === 'downloading'} onClick={() => void api.update.check()}>
                  <RefreshCw size={14} /> Check now
                </button>
              ))}
          </Row>
          <Row label="Download updates automatically" desc="New versions download in the background and install when you restart.">
            <Toggle checked={settings.autoUpdate} onChange={(v) => void updateSettings({ autoUpdate: v })} />
          </Row>
        </Section>

        <Section title="Files">
          <Row label="Offline folder" desc={settings.offlineDir}>
            <div className="row-actions">
              <button className="btn" onClick={() =>
                  void api.drive.pickOfflineDir().then((d) => {
                    if (d) void updateSettings({ offlineDir: d })
                  })
                }>
                Change…
              </button>
              <button className="btn" onClick={() => void api.shell.showInFolder(settings.offlineDir)}>
                <FolderOpen size={14} /> Show
              </button>
            </div>
          </Row>
          <Row label="When an uploaded file already exists" desc="Proton keeps old versions when you upload a new revision.">
            <select
              className="select"
              value={settings.uploadConflict}
              onChange={(e) => void updateSettings({ uploadConflict: e.target.value as FileConflictStrategy })}
            >
              <option value="create-new-revision">Upload as new version</option>
              <option value="rename">Keep both (rename)</option>
              <option value="skip">Skip</option>
            </select>
          </Row>
          <Row label="Skip image thumbnails" desc="Faster uploads; Proton won't show previews for new images.">
            <Toggle checked={settings.skipThumbnails} onChange={(v) => void updateSettings({ skipThumbnails: v })} />
          </Row>
          <Row label="Confirm before moving to trash">
            <Toggle checked={settings.confirmTrash} onChange={(v) => void updateSettings({ confirmTrash: v })} />
          </Row>
        </Section>

        <Section title="Keyboard">
          <div className="shortcuts">
            {SHORTCUTS.map(([label, keys]) => (
              <div key={label} className="shortcuts__row">
                <span>{label}</span>
                <kbd>{keys}</kbd>
              </div>
            ))}
          </div>
        </Section>

        <Section title="About">
          <div className="about">
            <LogoMark size={36} className="about__logo" />
            <div>
              <Wordmark />
              <p className="muted">
                Version {__APP_VERSION__} · Unofficial client, not affiliated with Proton AG.
              </p>
            </div>
            <div className="row-actions about__links">
              <button className="btn" onClick={() => void api.shell.openExternal('https://github.com/Lamboorg/lamboorg-drive')}>
                <GitBranch size={14} /> GitHub
              </button>
              <button className="btn" onClick={() => void api.shell.openExternal(PROTON_URLS.cliDownload)}>
                <ExternalLink size={14} /> Proton CLI
              </button>
            </div>
          </div>
        </Section>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings__section">
      <h2 className="settings__title">{title}</h2>
      <div className="settings__card">{children}</div>
    </section>
  )
}

function Row({ label, desc, children }: { label: string; desc?: string; children?: ReactNode }) {
  return (
    <div className="setting">
      <div className="setting__text">
        <div className="setting__label">{label}</div>
        {desc && <div className="setting__desc">{desc}</div>}
      </div>
      <div className="setting__control">{children}</div>
    </div>
  )
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      className={`toggle${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle__knob" />
    </button>
  )
}
