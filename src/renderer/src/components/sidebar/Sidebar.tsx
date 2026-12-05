import type { LucideIcon } from 'lucide-react'
import { Clock3, HardDrive, Moon, Sun, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { useBackend } from '../../state/backend'
import { useSettings } from '../../state/settings'
import { locSection, sectionLoc, useTabs, type Section } from '../../state/tabs'
import { Tooltip } from '../common/Tooltip'
import { ProfileMenu } from './ProfileMenu'

const NAV: { section: Exclude<Section, 'web' | 'settings'>; label: string; icon: LucideIcon; hint: string }[] = [
  { section: 'files', label: 'My files', icon: HardDrive, hint: 'Alt+1' },
  { section: 'shared', label: 'Shared', icon: Users, hint: 'Alt+2' },
  { section: 'recent', label: 'Recent', icon: Clock3, hint: 'Alt+3' },
  { section: 'trash', label: 'Trash', icon: Trash2, hint: 'Alt+4' }
]

/** Icon-only navigation rail. Labels appear as tooltips after a long hover. */
export function Sidebar() {
  const { activeLoc, navigate } = useTabs()
  const { settings, update } = useSettings()
  const { account } = useBackend()
  const [profileOpen, setProfileOpen] = useState(false)

  const current = locSection(activeLoc)
  const activeIndex = NAV.findIndex((n) => n.section === current)
  const nextTheme = settings.theme === 'dark' ? 'light' : 'dark'
  const initial = (account?.displayName || account?.email || 'L').charAt(0).toUpperCase()

  return (
    <nav className="sidebar" aria-label="Sections">
      <div className="sidebar__nav" style={{ '--active': activeIndex } as React.CSSProperties}>
        {activeIndex >= 0 && <span className="sidebar__indicator" key={activeIndex} />}
        {NAV.map(({ section, label, icon: Icon, hint }) => (
          <Tooltip key={section} label={label} hint={hint}>
            <button
              className={`navbtn${current === section ? ' is-active' : ''}`}
              onClick={(e) => navigate(sectionLoc(section), { newTab: e.ctrlKey || e.metaKey })}
              onAuxClick={(e) => e.button === 1 && navigate(sectionLoc(section), { newTab: true })}
            >
              <Icon size={19} strokeWidth={1.8} />
            </button>
          </Tooltip>
        ))}
      </div>

      <div className="sidebar__bottom">
        <Tooltip label={`Switch to ${nextTheme}`}>
          <button className="navbtn navbtn--quiet" onClick={() => void update({ theme: nextTheme })}>
            {settings.theme === 'dark' ? <Sun size={18} strokeWidth={1.8} /> : <Moon size={18} strokeWidth={1.8} />}
          </button>
        </Tooltip>
        <Tooltip label={account?.email ?? 'Account'}>
          <button
            className={`avatar${profileOpen ? ' is-open' : ''}`}
            onClick={() => setProfileOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
          >
            {initial}
            {account?.mode === 'demo' && <span className="avatar__badge" />}
          </button>
        </Tooltip>
      </div>

      {profileOpen && <ProfileMenu onClose={() => setProfileOpen(false)} />}
    </nav>
  )
}
