import { Check, Copy, ExternalLink, FlaskConical, LogIn, RefreshCw, Search, TriangleAlert } from 'lucide-react'
import { ReactNode, useEffect, useState } from 'react'
import { PROTON_URLS } from '@shared/proton'
import type { SignInEvent } from '@shared/types'
import { api, errorMessage } from '../api'
import { LogoMark, Wordmark } from '../components/common/Logo'
import { Spinner } from '../components/common/Spinner'
import { useBackend } from '../state/backend'
import { useSettings } from '../state/settings'
import { useUi } from '../state/ui'

const INSTALL_CMD = `mkdir -p ~/.local/bin
curl -fL -o ~/.local/bin/proton-drive https://proton.me/download/drive/cli/0.9.0/linux-x64/proton-drive
chmod +x ~/.local/bin/proton-drive
~/.local/bin/proton-drive version`

/** Everything shown before the drive is usable: loading, missing CLI, sign-in, errors. */
export function StatusScreen() {
  const { status } = useBackend()
  if (!status) return <Loading />
  switch (status.state) {
    case 'no-cli':
      return <NoCli />
    case 'signed-out':
      return <SignIn cliVersion={status.cliVersion} />
    case 'error':
      return <ErrorScreen message={status.message} />
    default:
      return <Loading />
  }
}

function Frame({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="gate">
      <div className={`gate__card${wide ? ' gate__card--wide' : ''}`}>
        <div className="gate__brand">
          <span className="gate__logo">
            <LogoMark size={30} />
          </span>
          <Wordmark />
        </div>
        {children}
      </div>
    </div>
  )
}

function Loading() {
  return (
    <div className="gate">
      <div className="gate__loading">
        <span className="gate__logo gate__logo--pulse">
          <LogoMark size={34} />
        </span>
        <span className="muted">Connecting to Proton Drive…</span>
      </div>
    </div>
  )
}

function DemoLink() {
  const { setMode } = useBackend()
  return (
    <button className="link-btn gate__demo" onClick={() => void setMode('demo')}>
      <FlaskConical size={14} /> Explore with demo data instead
    </button>
  )
}

function SignIn({ cliVersion }: { cliVersion?: string }) {
  const { refresh } = useBackend()
  const { settings } = useSettings()
  const ui = useUi()
  const [phase, setPhase] = useState<'idle' | 'waiting'>('idle')
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(
    () =>
      api.backend.onSignInEvent((e: SignInEvent) => {
        if (e.type === 'url') setUrl(e.url)
        if (e.type === 'done') {
          setPhase('idle')
          void refresh()
        }
        if (e.type === 'error') {
          setPhase('idle')
          ui.toast(`Sign-in failed: ${e.message}`, { kind: 'error' })
        }
      }),
    [refresh, ui]
  )

  const start = async (inApp: boolean) => {
    setUrl(null)
    setPhase('waiting')
    try {
      await api.backend.signIn(inApp)
    } catch (err) {
      setPhase('idle')
      ui.toast(errorMessage(err), { kind: 'error' })
    }
  }

  const cancel = async () => {
    await api.backend.cancelSignIn()
    setPhase('idle')
  }

  return (
    <Frame>
      <h1 className="gate__title">Sign in to Proton</h1>
      <p className="gate__text">
        Lamboorg Drive runs on Proton's official <code>proton-drive</code> CLI
        {cliVersion ? ` (${cliVersion})` : ''}. You sign in on Proton's own page. Your password never touches this app,
        and the session is kept in your system keyring.
      </p>

      {phase === 'idle' ? (
        <div className="gate__actions">
          <button className="btn btn--primary btn--lg" onClick={() => void start(settings.signInInApp)}>
            <LogIn size={16} /> {settings.signInInApp ? 'Sign in' : 'Sign in with browser'}
          </button>
          <button className="btn btn--lg" onClick={() => void start(!settings.signInInApp)}>
            {settings.signInInApp ? 'Use my browser instead' : 'Sign in inside Lamboorg'}
          </button>
        </div>
      ) : (
        <div className="gate__waiting">
          <div className="gate__waiting-row">
            <Spinner size={16} />
            <span>Finish signing in on the Proton page. This screen continues on its own.</span>
          </div>
          {url && (
            <div className="codebox codebox--url">
              <span className="codebox__text">{url}</span>
              <button
                className="icon-btn"
                aria-label="Copy link"
                onClick={() => {
                  void navigator.clipboard.writeText(url)
                  setCopied(true)
                  window.setTimeout(() => setCopied(false), 1500)
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
              <button className="icon-btn" aria-label="Open in browser" onClick={() => void api.shell.openExternal(url)}>
                <ExternalLink size={14} />
              </button>
            </div>
          )}
          <button className="btn" onClick={() => void cancel()}>
            Cancel
          </button>
        </div>
      )}
      <DemoLink />
    </Frame>
  )
}

function NoCli() {
  const { refresh, checking, setStatus } = useBackend()
  const ui = useUi()
  const [copied, setCopied] = useState(false)

  return (
    <Frame wide>
      <h1 className="gate__title">Install the Proton Drive CLI</h1>
      <p className="gate__text">
        Lamboorg Drive talks to Proton through Proton's official <code>proton-drive</code> command-line tool. It wasn't
        found on your PATH or in <code>~/.local/bin</code>. Install it with this (works in fish and bash):
      </p>
      <div className="codebox">
        <pre className="codebox__pre">{INSTALL_CMD}</pre>
        <button
          className="icon-btn codebox__copy"
          aria-label="Copy commands"
          onClick={() => {
            void navigator.clipboard.writeText(INSTALL_CMD)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
      <p className="gate__hint">
        Newer version out? Grab it from Proton's download page and compare the SHA-512 shown there with{' '}
        <code>sha512sum ~/.local/bin/proton-drive</code>.
      </p>
      <div className="gate__actions">
        <button className="btn btn--primary btn--lg" disabled={checking} onClick={() => void refresh()}>
          <RefreshCw size={16} /> I installed it, check again
        </button>
        <button
          className="btn btn--lg"
          onClick={() =>
            void api.backend
              .pickCli()
              .then(setStatus)
              .catch((err) => ui.toast(errorMessage(err), { kind: 'error' }))
          }
        >
          <Search size={16} /> Locate binary…
        </button>
        <button className="btn btn--lg" onClick={() => void api.shell.openExternal(PROTON_URLS.cliDownload)}>
          <ExternalLink size={16} /> Download page
        </button>
      </div>
      <DemoLink />
    </Frame>
  )
}

function ErrorScreen({ message }: { message: string }) {
  const { refresh, checking } = useBackend()
  return (
    <Frame>
      <h1 className="gate__title">
        <TriangleAlert size={20} /> Can't reach Proton Drive
      </h1>
      <p className="gate__text">The proton-drive CLI reported an error:</p>
      <div className="codebox">
        <pre className="codebox__pre">{message}</pre>
      </div>
      <div className="gate__actions">
        <button className="btn btn--primary btn--lg" disabled={checking} onClick={() => void refresh()}>
          {checking ? <Spinner size={14} /> : <RefreshCw size={16} />} Try again
        </button>
      </div>
      <DemoLink />
    </Frame>
  )
}
