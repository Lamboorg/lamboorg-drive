import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import type { Toast } from '../../state/ui'

const ICON = { info: Info, success: CircleCheck, error: CircleAlert }

export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return createPortal(
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => {
        const Icon = ICON[t.kind ?? 'info']
        return (
          <div key={t.id} className={`toast toast--${t.kind ?? 'info'}`}>
            <Icon size={16} strokeWidth={2} className="toast__icon" />
            <span className="toast__msg">{t.message}</span>
            {t.action && (
              <button
                className="toast__action"
                onClick={() => {
                  t.action?.run()
                  onDismiss(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
            <button className="toast__close" aria-label="Dismiss" onClick={() => onDismiss(t.id)}>
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>,
    document.body
  )
}
