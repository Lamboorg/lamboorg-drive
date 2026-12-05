/** Proton web URLs used by the profile menu and the wrapped settings tab. */
export const PROTON_URLS = {
  drive: 'https://drive.proton.me',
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
