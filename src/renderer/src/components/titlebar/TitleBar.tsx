import { LogoMark } from '../common/Logo'
import { TabStrip } from './TabStrip'
import { WindowControls } from './WindowControls'

/** Draggable title bar: logo block (sidebar width) · tabs · window buttons. */
export function TitleBar({ showTabs }: { showTabs: boolean }) {
  return (
    <header className="titlebar">
      <div className="titlebar__brand">
        <LogoMark size={20} className="titlebar__logo" />
      </div>
      {showTabs ? <TabStrip /> : <div className="titlebar__title">Lamboorg Drive</div>}
      <div className="titlebar__drag" />
      <WindowControls />
    </header>
  )
}
