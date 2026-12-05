import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { Crumb, DriveItem } from '@shared/types'

const ITEMS_MIME = 'application/x-lamboorg-items'

interface Props {
  crumbs: Crumb[]
  resolveRef: (ref: string) => string | null
  onGo: (index: number, newTab: boolean) => void
  /** Drop items onto a crumb to move them there. */
  onDropItems?: (ids: string[], target: DriveItem) => void
}

export function Breadcrumbs({ crumbs, resolveRef, onGo, onDropItems }: Props) {
  const [over, setOver] = useState<number | null>(null)
  if (crumbs.length < 2) return null
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1
        return (
          <span key={`${c.id}-${i}`} className="crumbs__part">
            <button
              className={`crumbs__btn${last ? ' is-current' : ''}${over === i ? ' is-drop' : ''}`}
              disabled={last}
              onClick={(e) => onGo(i, e.ctrlKey || e.metaKey)}
              onAuxClick={(e) => e.button === 1 && onGo(i, true)}
              onDragOver={(e) => {
                if (last || !onDropItems || !e.dataTransfer.types.includes(ITEMS_MIME)) return
                e.preventDefault()
                setOver(i)
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                setOver(null)
                const raw = e.dataTransfer.getData(ITEMS_MIME)
                const ref = resolveRef(c.ref)
                if (!raw || !ref || !onDropItems) return
                e.preventDefault()
                onDropItems(JSON.parse(raw) as string[], { id: c.id, ref, name: c.name, type: 'folder' })
              }}
            >
              {c.name}
            </button>
            {!last && <ChevronRight size={13} className="crumbs__sep" />}
          </span>
        )
      })}
    </nav>
  )
}
