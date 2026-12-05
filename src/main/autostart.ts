import { app } from 'electron'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** XDG autostart entry: starts Lamboorg Drive hidden in the tray when you log in. */
const file = () =>
  join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', 'lamboorg-drive.desktop')

/** Only installed builds can autostart (a dev checkout has no stable executable). */
export function canAutostart(): boolean {
  return app.isPackaged
}

export async function setAutostart(enabled: boolean): Promise<void> {
  if (!enabled) {
    await rm(file(), { force: true })
    return
  }
  if (!canAutostart()) return
  const exec = process.env.APPIMAGE || process.execPath
  const entry = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Lamboorg Drive',
    'Comment=Proton Drive sync in the background',
    `Exec="${exec.replace(/"/g, '\\"')}" --hidden`,
    'Icon=lamboorg-drive',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    ''
  ].join('\n')
  await mkdir(join(file(), '..'), { recursive: true })
  await writeFile(file(), entry)
}
