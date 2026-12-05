import { FlaskConical, Lock } from 'lucide-react'
import { ReactNode } from 'react'
import { useBackend } from '../../state/backend'

export function PageHeader({ title, subtitle, above }: { title: string; subtitle?: ReactNode; above?: ReactNode }) {
  const { account } = useBackend()
  return (
    <header className="pagehead">
      <div className="pagehead__text">
        {above}
        <h1 className="pagehead__title">{title}</h1>
        {subtitle && <p className="pagehead__sub">{subtitle}</p>}
      </div>
      <div className="pagehead__aside">
        {account?.mode === 'demo' ? (
          <span className="pill pill--warn">
            <FlaskConical size={13} /> Demo mode
          </span>
        ) : (
          <span className="pill">
            <Lock size={12} /> End-to-end encrypted
          </span>
        )}
      </div>
    </header>
  )
}
