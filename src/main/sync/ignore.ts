/** Folder inside the sync root where the engine keeps staging downloads. Never synced. */
export const STATE_DIR = '.lamboorg-sync'

const IGNORED_NAMES = new Set([STATE_DIR, '.DS_Store', 'Thumbs.db', 'desktop.ini', '.directory'])
const IGNORED_PREFIXES = ['.~lock.', '~$', '.goutputstream-', '.Trash-', '.#']
const IGNORED_SUFFIXES = ['.part', '.crdownload', '.partial', '.tmp', '.swp', '.swx', '~']

/** Temp/lock files from editors, browsers and file managers are never synced. */
export function isIgnored(name: string): boolean {
  if (IGNORED_NAMES.has(name)) return true
  if (IGNORED_PREFIXES.some((p) => name.startsWith(p))) return true
  if (IGNORED_SUFFIXES.some((s) => name.endsWith(s))) return true
  return name.includes('/') || name.includes('\0')
}
