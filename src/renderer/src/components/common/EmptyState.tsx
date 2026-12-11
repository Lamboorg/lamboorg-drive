import type { LucideIcon } from 'lucide-react'
import { ReactNode } from 'react'

/** Empty state with an inky blob behind the icon. */
export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty__art">
        <svg className="empty__blob" viewBox="0 0 120 120" aria-hidden="true">
          <path d="M60 8c19 0 38 9 45 27s3 35-6 50-23 27-41 27-36-9-44-26S7 49 16 33 41 8 60 8Z" />
        </svg>
        <Icon size={28} strokeWidth={1.6} className="empty__icon" />
      </div>
      <p className="empty__title">{title}</p>
      {text && <p className="empty__text">{text}</p>}
      {action && <div className="empty__actions">{action}</div>}
    </div>
  )
}
