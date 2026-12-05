import { CircleAlert, CircleCheck, Download, ExternalLink, HardDriveDownload, Upload, X } from 'lucide-react'
import { ReactNode, useEffect, useRef, useState } from 'react'
import type { Transfer } from '@shared/types'
import { api } from '../../api'
import { useTransfers } from '../../state/transfers'
import { Spinner } from '../common/Spinner'
import { SyncIndicator } from './SyncIndicator'

const KIND_ICON = { upload: Upload, download: Download, open: ExternalLink, offline: HardDriveDownload }
const KIND_VERB = { upload: 'Uploading', download: 'Downloading', open: 'Opening', offline: 'Saving offline' }

export function StatusBar({ left }: { left: ReactNode }) {
  return (
    <footer className="statusbar">
      <div className="statusbar__left">{left}</div>
      <div className="statusbar__right">
        <SyncIndicator />
        <TransferIndicator />
      </div>
    </footer>
  )
}

function TransferIndicator() {
  const transfers = useTransfers()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const running = transfers.filter((t) => t.state === 'running')
  const failed = transfers.filter((t) => t.state === 'error')

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  let content: ReactNode
  if (running.length) {
    content = (
      <>
        <Spinner size={12} />
        {running.length === 1 ? `${KIND_VERB[running[0].kind]} ${running[0].label}` : `${running.length} transfers running`}
      </>
    )
  } else if (failed.length) {
    content = (
      <>
        <CircleAlert size={14} className="danger" />
        {failed.length === 1 ? '1 transfer failed' : `${failed.length} transfers failed`}
      </>
    )
  } else {
    content = (
      <>
        <CircleCheck size={14} className="ok" />
        All changes saved
      </>
    )
  }

  return (
    <div className="xfer" ref={ref}>
      <button className="xfer__btn" onClick={() => transfers.length && setOpen((v) => !v)}>
        {content}
      </button>
      {open && transfers.length > 0 && (
        <div className="xfer__pop">
          <div className="xfer__head">
            <span>Transfers</span>
            <button className="link-btn" onClick={() => void api.transfers.clear()}>
              Clear finished
            </button>
          </div>
          {transfers.map((t) => (
            <TransferRow key={t.id} t={t} />
          ))}
        </div>
      )}
    </div>
  )
}

function TransferRow({ t }: { t: Transfer }) {
  const Icon = KIND_ICON[t.kind]
  return (
    <div className={`xfer__row is-${t.state}`}>
      <Icon size={14} className="xfer__kind" />
      <div className="xfer__text">
        <div className="xfer__label">{t.label}</div>
        <div className="xfer__state">
          {t.state === 'running' ? `${KIND_VERB[t.kind]}…` : t.state === 'error' ? t.error : t.state === 'cancelled' ? 'Cancelled' : 'Done'}
        </div>
      </div>
      {t.state === 'running' ? (
        <button className="icon-btn" aria-label="Cancel" onClick={() => void api.transfers.cancel(t.id)}>
          <X size={14} />
        </button>
      ) : t.state === 'done' ? (
        <CircleCheck size={14} className="ok" />
      ) : t.state === 'error' ? (
        <CircleAlert size={14} className="danger" />
      ) : null}
    </div>
  )
}
