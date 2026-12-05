import { ArrowLeft, ArrowRight, ExternalLink, Lock, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { Spinner } from '../components/common/Spinner'
import { type Loc, useTabs } from '../state/tabs'

type WebLoc = Extract<Loc, { kind: 'web' }>

// Proton's web app is happier with a plain Chrome user agent.
const USER_AGENT = navigator.userAgent.replace(/\s(Electron|lamboorg-drive|Lamboorg Drive)\/\S+/gi, '')

interface WebviewEl extends HTMLElement {
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  getURL(): string
}

/**
 * A Proton web page wrapped into a tab (account settings, storage…). Runs in
 * a sandboxed <webview> with its own session; the main process only allows
 * https://*.proton.me here.
 */
export function WebView({ loc, tabId }: { loc: WebLoc; tabId: string }) {
  const ref = useRef<WebviewEl>(null)
  const { dispatch } = useTabs()
  const [url, setUrl] = useState(loc.url)
  const [loading, setLoading] = useState(true)
  const [nav, setNav] = useState({ back: false, forward: false })
  // Only set src once: later navigations happen inside the webview.
  const [initialSrc] = useState(loc.url)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const sync = () => {
      try {
        setUrl(el.getURL())
        setNav({ back: el.canGoBack(), forward: el.canGoForward() })
      } catch {
        /* not ready yet */
      }
    }
    const onStart = () => setLoading(true)
    const onStop = () => {
      setLoading(false)
      sync()
    }
    const onTitle = (e: Event) => {
      const title = (e as Event & { title?: string }).title
      if (title) dispatch({ type: 'replace', id: tabId, loc: { ...loc, title: title.replace(/\s*\|\s*Proton.*$/, '') } })
    }
    el.addEventListener('did-start-loading', onStart)
    el.addEventListener('did-stop-loading', onStop)
    el.addEventListener('did-navigate', sync)
    el.addEventListener('did-navigate-in-page', sync)
    el.addEventListener('page-title-updated', onTitle)
    return () => {
      el.removeEventListener('did-start-loading', onStart)
      el.removeEventListener('did-stop-loading', onStop)
      el.removeEventListener('did-navigate', sync)
      el.removeEventListener('did-navigate-in-page', sync)
      el.removeEventListener('page-title-updated', onTitle)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId])

  let host = url
  try {
    const u = new URL(url)
    host = u.host + (u.pathname === '/' ? '' : u.pathname)
  } catch {
    /* keep raw */
  }

  return (
    <div className="view view--web">
      <div className="webbar">
        <button className="icon-btn" disabled={!nav.back} onClick={() => ref.current?.goBack()} aria-label="Back">
          <ArrowLeft size={16} />
        </button>
        <button className="icon-btn" disabled={!nav.forward} onClick={() => ref.current?.goForward()} aria-label="Forward">
          <ArrowRight size={16} />
        </button>
        <button className="icon-btn" onClick={() => ref.current?.reload()} aria-label="Reload">
          {loading ? <Spinner size={13} /> : <RotateCw size={15} />}
        </button>
        <div className="webbar__url">
          <Lock size={12} />
          <span>{host}</span>
        </div>
        <button className="btn btn--small" onClick={() => void api.shell.openExternal(url)}>
          <ExternalLink size={14} /> Open in browser
        </button>
      </div>
      <webview ref={ref} className="webview" src={initialSrc} partition="persist:proton-web" useragent={USER_AGENT} />
    </div>
  )
}
