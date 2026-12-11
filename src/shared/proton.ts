/** Proton web URLs used by the profile menu and the wrapped settings tab. */
export const PROTON_URLS = {
  drive: 'https://drive.proton.me',
  docs: 'https://docs.proton.me',
  accountSettings: 'https://account.proton.me/drive',
  storage: 'https://account.proton.me/drive/dashboard',
  cliDownload: 'https://proton.me/download/drive/cli/index.html'
} as const

/** Hosts that may be loaded inside the app (webview tabs, sign-in window). */
export function isProtonUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && (url.hostname === 'proton.me' || url.hostname.endsWith('.proton.me'))
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- node uids

/** Matches Drive node uids (`volumeId~nodeId`). Same regex the CLI uses. */
export const UID_RE =
  /^([a-zA-Z0-9=_-]{88,108}|[a-zA-Z0-9_-]{22})~([a-zA-Z0-9=_-]{88,108}|[a-zA-Z0-9_-]{22})$/

export function splitNodeUid(uid: string): { volumeId: string; nodeId: string } | null {
  const m = UID_RE.exec(uid)
  return m ? { volumeId: m[1], nodeId: m[2] } : null
}

// ---------------------------------------------------------------- Docs & Sheets

/** Proton Docs (`doc`) and Proton Sheets (`sheet`). Both live on docs.proton.me. */
export type ProtonDocKind = 'doc' | 'sheet'

export const PROTON_DOC_MIME: Record<ProtonDocKind, string> = {
  doc: 'application/vnd.proton.doc',
  sheet: 'application/vnd.proton.sheet'
}

export function protonDocKind(mediaType: string | undefined): ProtonDocKind | null {
  if (mediaType === PROTON_DOC_MIME.doc) return 'doc'
  if (mediaType === PROTON_DOC_MIME.sheet) return 'sheet'
  return null
}

/**
 * Link into Proton Docs, built the same way Proton Drive web does it
 * (WebClients: applications/drive/src/app/utils/docs/openInDocs.ts):
 *   create → docs.proton.me/<kind>?mode=create&volumeId=…&parentLinkId=…  (new blank file in that folder)
 *   open   → docs.proton.me/<kind>?mode=open&volumeId=…&linkId=…
 * Returns null when `uid` isn't a Drive node uid.
 */
export function protonDocUrl(kind: ProtonDocKind, mode: 'create' | 'open', uid: string): string | null {
  const parts = splitNodeUid(uid)
  if (!parts) return null
  const url = new URL(`${PROTON_URLS.docs}/${kind}`)
  url.searchParams.set('mode', mode)
  url.searchParams.set('volumeId', parts.volumeId)
  url.searchParams.set(mode === 'create' ? 'parentLinkId' : 'linkId', parts.nodeId)
  return url.toString()
}

/** Which kind of Proton doc a docs.proton.me URL points at, if any. */
export function protonDocKindOfUrl(raw: string): ProtonDocKind | null {
  try {
    const url = new URL(raw)
    if (url.hostname !== new URL(PROTON_URLS.docs).hostname) return null
    // Paths look like /doc, /sheet, or /u/0/doc when Proton adds the account slot.
    const last = url.pathname.split('/').filter(Boolean).at(-1)
    return last === 'doc' || last === 'sheet' ? last : null
  } catch {
    return null
  }
}

/** A docs.proton.me link that creates a new file when loaded. */
export function isProtonDocCreateUrl(raw: string): boolean {
  if (!protonDocKindOfUrl(raw)) return false
  return new URL(raw).searchParams.get('mode') === 'create'
}
