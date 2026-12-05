import { ExternalLink, HardDrive, LogOut, Moon, Settings2, ShieldCheck, Sun } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { PROTON_URLS } from '@shared/proton'
import { api } from '../../api'
import { formatBytes } from '../../lib/format'
import { useBackend } from '../../state/backend'
import { useQuery } from '../../state/query'
import { useSettings } from '../../state/settings'
import { useTabs } from '../../state/tabs'

/**
 * Account popover. Proton's own settings are wrapped into the client as a
 * tab (a sandboxed webview), with an escape hatch to the real browser.
 */
export function ProfileMenu({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const { account, signOut } = useBackend()
  const { settings, update } = useSettings()
  const { dispatch } = useTabs()
  const storage = useQuery('storage', () => api.drive.storage())

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!ref.current?.contains(target) && !target.closest('.avatar')) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const go = (fn: () => void) => () => {
    onClose()
    fn()
  }

  const isDemo = account?.mode === 'demo'
  const used = storage.data?.usedBytes
  const total = storage.data?.totalBytes
  const pct = used !== undefined && total ? Math.min(100, (used / total) * 100) : null
  const initial = (account?.displayName || account?.email || 'L').charAt(0).toUpperCase()

  return (
    <div ref={ref} className="profile" role="menu">
      <div className="profile__head">
        <span className="avatar avatar--lg">{initial}</span>
        <div className="profile__who">
          <div className="profile__name">{account?.displayName ?? 'Proton account'}</div>
          <div className="profile__email">{account?.email ?? 'Signed in with proton-drive'}</div>
        </div>
        <span className={`pill ${isDemo ? 'pill--warn' : ''}`}>{isDemo ? 'Demo' : 'Proton'}</span>
      </div>

      <div className="profile__storage">
        <div className="profile__storage-row">
          <span>Storage</span>
          <span className="muted">
            {storage.loading && used === undefined
              ? 'Calculating…'
              : used === undefined
                ? 'Unavailable'
                : total
                  ? `${formatBytes(used)} of ${formatBytes(total)}`
                  : `${formatBytes(used)} used`}
          </span>
        </div>
        <div className="meter">
          <span className={`meter__fill${pct === null ? ' is-unknown' : ''}`} style={{ width: `${pct ?? 100}%` }} />
        </div>
      </div>

      <div className="profile__items">
        <button
          className="menu__item"
          onClick={go(() => dispatch({ type: 'open-singleton', loc: { kind: 'settings' } }))}
        >
          <Settings2 size={15} strokeWidth={1.8} />
          <span className="menu__label">Client settings</span>
          <kbd className="menu__hint">Ctrl+,</kbd>
        </button>
        <button
          className="menu__item"
          disabled={isDemo}
          onClick={go(() =>
            dispatch({
              type: 'open-singleton',
              loc: { kind: 'web', url: PROTON_URLS.accountSettings, title: 'Proton settings' }
            })
          )}
        >
          <ShieldCheck size={15} strokeWidth={1.8} />
          <span className="menu__label">Proton Drive settings</span>
          <span className="menu__tag">in app</span>
        </button>
        <button
          className="menu__item"
          disabled={isDemo}
          onClick={go(() =>
            dispatch({ type: 'open-singleton', loc: { kind: 'web', url: PROTON_URLS.storage, title: 'Storage' } })
          )}
        >
          <HardDrive size={15} strokeWidth={1.8} />
          <span className="menu__label">Manage storage</span>
          <span className="menu__tag">in app</span>
        </button>
        <button className="menu__item" onClick={go(() => void api.shell.openExternal(PROTON_URLS.drive))}>
          <ExternalLink size={15} strokeWidth={1.8} />
          <span className="menu__label">Open Proton Drive in browser</span>
        </button>
      </div>

      <div className="profile__theme">
        <span>Theme</span>
        <div className="segmented">
          <button
            className={settings.theme === 'light' ? 'is-on' : ''}
            onClick={() => void update({ theme: 'light' })}
          >
            <Sun size={13} /> Light
          </button>
          <button className={settings.theme === 'dark' ? 'is-on' : ''} onClick={() => void update({ theme: 'dark' })}>
            <Moon size={13} /> Dark
          </button>
        </div>
      </div>

      <div className="profile__items profile__items--last">
        <button className="menu__item is-danger" onClick={go(() => void signOut())}>
          <LogOut size={15} strokeWidth={1.8} />
          <span className="menu__label">{isDemo ? 'Leave demo mode' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  )
}
