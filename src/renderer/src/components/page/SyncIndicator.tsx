import type { LucideIcon } from 'lucide-react'
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  CloudOff,
  FolderOpen,
  FolderPlus,
  GitCompareArrows,
  PencilLine,
  RefreshCw,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { SyncActivity } from '@shared/types'
import { api } from '../../api'
import { formatRelative } from '../../lib/format'
import { useStatus } from '../../state/status'
import { useUi } from '../../state/ui'
import { Spinner } from '../common/Spinner'

const ACTIVITY_ICON: Record<SyncActivity['kind'], LucideIcon> = {
  upload: ArrowUp,
  download: ArrowDown,
  'trash-local': Trash2,
  'trash-remote': Trash2,
  rename: PencilLine,
  conflict: GitCompareArrows,
  mkdir: FolderPlus,
  error: CircleAlert
}

/** Status-bar button showing two-way sync state, with a panel for details and decisions. */
export function SyncIndicator() {
  const { sync, syncPanelOpen: open, setSyncPanelOpen: setOpen } = useStatus()
  const ui = useUi()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('.toast')) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open, setOpen])

  if (!sync || !sync.available) return null

  let icon = <RefreshCw size={13} />
  let label = 'Synced'
  let cls = ''
  if (!sync.enabled) {
    icon = <CloudOff size={13} />
    label = 'Sync off'
    cls = 'is-muted'
  } else if (sync.state === 'syncing') {
    icon = <Spinner size={11} />
    label = sync.progress && sync.progress.total ? `Syncing ${sync.progress.done}/${sync.progress.total}` : 'Syncing…'
  } else if (sync.state === 'needs-confirm') {
    icon = <TriangleAlert size={13} />
    label = 'Sync needs you'
    cls = 'is-warn'
  } else if (sync.state === 'error') {
    icon = <CircleAlert size={13} />
    label = 'Sync error'
    cls = 'is-error'
  } else if (sync.lastSyncAt) {
    label = `Synced ${formatRelative(sync.lastSyncAt)}`
  }

  const enable = async () => {
    const ok = await ui.confirm({
      title: 'Turn on two-way sync?',
      message: `"${sync.remoteName}" on Proton and ${sync.localDir} will be kept identical. The first sync only merges: files that exist on one side are copied to the other, nothing gets deleted. If both sides have different versions of a file, both are kept.`,
      confirmLabel: 'Start syncing'
    })
    if (ok) await api.sync.setEnabled(true)
  }

  return (
    <div className="xfer" ref={ref}>
      <button className={`xfer__btn syncbtn ${cls}`} onClick={() => setOpen(!open)}>
        {icon}
        {label}
      </button>
      {open && (
        <div className="xfer__pop syncpop">
          <div className="xfer__head">
            <span>Two-way sync</span>
            <button
              role="switch"
              aria-checked={sync.enabled}
              className={`toggle${sync.enabled ? ' is-on' : ''}`}
              onClick={() => void (sync.enabled ? api.sync.setEnabled(false) : enable())}
            >
              <span className="toggle__knob" />
            </button>
          </div>

          <div className="syncpop__pair">
            <button className="syncpop__side" onClick={() => void api.sync.openFolder()}>
              <span className="muted">This PC</span>
              <span className="syncpop__path">{sync.localDir}</span>
            </button>
            <GitCompareArrows size={14} className="muted" />
            <div className="syncpop__side">
              <span className="muted">Proton</span>
              <span className="syncpop__path">{sync.remoteName}</span>
            </div>
          </div>

          {sync.held && (
            <div className="syncpop__alert">
              <div className="syncpop__alert-title">
                <TriangleAlert size={14} /> Large deletion on hold
              </div>
              <p>
                {sync.held.remote > 0 && `${sync.held.remote} files were deleted on this PC. `}
                {sync.held.local > 0 && `${sync.held.local} files were deleted on Proton. `}
                Mirror that deletion, or put the files back?
              </p>
              <ul className="syncpop__examples">
                {sync.held.examples.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              <div className="row-actions">
                <button className="btn btn--small" onClick={() => void api.sync.resolveDeletes('restore')}>
                  Restore them
                </button>
                <button className="btn btn--small btn--danger" onClick={() => void api.sync.resolveDeletes('allow')}>
                  Delete (to trash)
                </button>
              </div>
            </div>
          )}

          {sync.state === 'error' && sync.message && <div className="syncpop__error">{sync.message}</div>}
          {sync.state !== 'error' && sync.message && <div className="syncpop__note">{sync.message}</div>}

          <div className="syncpop__meta">
            <span className="muted">
              {sync.enabled
                ? `${sync.tracked} files tracked${sync.lastSyncAt ? ` · last sync ${formatRelative(sync.lastSyncAt)}` : ''}`
                : 'Sync is off'}
            </span>
            <div className="row-actions">
              <button className="btn btn--small" onClick={() => void api.sync.openFolder()}>
                <FolderOpen size={13} /> Folder
              </button>
              <button
                className="btn btn--small btn--primary"
                disabled={!sync.enabled || sync.state === 'syncing'}
                onClick={() => void api.sync.now()}
              >
                <RefreshCw size={13} /> Sync now
              </button>
            </div>
          </div>

          {sync.activity.length > 0 && (
            <div className="syncpop__activity">
              {sync.activity.slice(0, 18).map((a, i) => {
                const Icon = ACTIVITY_ICON[a.kind]
                return (
                  <div key={`${a.at}-${i}`} className={`xfer__row is-${a.kind}`} title={a.detail}>
                    <Icon size={13} className="xfer__kind" />
                    <div className="xfer__text">
                      <div className="xfer__label">{a.path || 'Sync'}</div>
                      <div className="xfer__state">{a.detail ?? activityVerb(a.kind)}</div>
                    </div>
                    <span className="muted syncpop__time">{formatRelative(a.at)}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function activityVerb(kind: SyncActivity['kind']): string {
  switch (kind) {
    case 'upload':
      return 'Uploaded to Proton'
    case 'download':
      return 'Downloaded to this PC'
    case 'mkdir':
      return 'Folder created'
    default:
      return ''
  }
}
