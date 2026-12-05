import { ExternalLink, FolderOpen, GitBranch, LogOut, Moon, RefreshCw, Search, Sun } from 'lucide-react'
import { ReactNode } from 'react'
import { PROTON_URLS } from '@shared/proton'
import type { FileConflictStrategy, ThemeName } from '@shared/types'
import { api, errorMessage } from '../api'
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
  ['Upload files', 'Ctrl+U'],
  ['Rename', 'F2'],
  ['Move to trash', 'Delete'],
  ['Open in new tab', 'Middle-click / Ctrl+Enter'],
  ['Settings', 'Ctrl+,']
]

export function SettingsView() {
  const { settings, update } = useSettings()
  const { status, account, setMode, refresh, signOut, checking, setStatus } = useBackend()
  const ui = useUi()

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
                  onClick={() => void update({ theme: t })}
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
                onChange={(e) => void update({ tooltipDelay: Number(e.target.value) })}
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
            <Toggle checked={settings.signInInApp} onChange={(v) => void update({ signInInApp: v })} />
          </Row>
          {account && (
            <Row label={account.email ?? 'Signed in'} desc={account.mode === 'demo' ? 'Demo account' : 'Proton account'}>
              <button className="btn btn--danger-ghost" onClick={() => void signOut()}>
                <LogOut size={14} /> {account.mode === 'demo' ? 'Leave demo' : 'Sign out'}
              </button>
            </Row>
          )}
        </Section>

        <Section title="Files">
          <Row label="Offline folder" desc={settings.offlineDir}>
            <div className="row-actions">
              <button className="btn" onClick={() =>
                  void api.drive.pickOfflineDir().then((d) => {
                    if (d) void update({ offlineDir: d })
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
              onChange={(e) => void update({ uploadConflict: e.target.value as FileConflictStrategy })}
            >
              <option value="create-new-revision">Upload as new version</option>
              <option value="rename">Keep both (rename)</option>
              <option value="skip">Skip</option>
            </select>
          </Row>
          <Row label="Skip image thumbnails" desc="Faster uploads; Proton won't show previews for new images.">
            <Toggle checked={settings.skipThumbnails} onChange={(v) => void update({ skipThumbnails: v })} />
          </Row>
          <Row label="Confirm before moving to trash">
            <Toggle checked={settings.confirmTrash} onChange={(v) => void update({ confirmTrash: v })} />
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
