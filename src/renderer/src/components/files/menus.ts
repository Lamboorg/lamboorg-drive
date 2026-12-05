import {
  Download,
  ExternalLink,
  FolderOpen,
  FolderSearch,
  HardDriveDownload,
  HardDriveUpload,
  Link2,
  PanelTopOpen,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle
} from 'lucide-react'
import type { DriveItem } from '@shared/types'
import { plural } from '../../lib/format'
import type { MenuEntry } from '../../state/ui'
import type { ItemActions } from './useItemActions'
import type { Variant } from './ItemsPane'

interface MenuCtx {
  variant: Variant
  actions: ItemActions
  open: (item: DriveItem, opts: { newTab: boolean }) => void
  /** Folder names from the drive root to the current folder (for offline copies). */
  trail: string[]
}

/** Right-click / "⋯" menu for a selection. */
export function itemMenu(sel: DriveItem[], { variant, actions, open, trail }: MenuCtx): MenuEntry[] {
  if (sel.length === 0) return []
  const one = sel.length === 1 ? sel[0] : null

  if (variant === 'trash') {
    return [
      { label: one ? 'Restore' : `Restore ${plural(sel.length, 'item')}`, icon: RotateCcw, onSelect: () => void actions.restore(sel) },
      { separator: true },
      {
        label: 'Delete forever',
        icon: XCircle,
        danger: true,
        hint: 'Del',
        onSelect: () => void actions.deleteForever(sel)
      }
    ]
  }

  if (!one) {
    return [
      { label: `Download ${plural(sel.length, 'item')}`, icon: Download, onSelect: () => void actions.download(sel) },
      { separator: true },
      {
        label: `Move ${plural(sel.length, 'item')} to trash`,
        icon: Trash2,
        danger: true,
        hint: 'Del',
        onSelect: () => void actions.trash(sel)
      }
    ]
  }

  const entries: MenuEntry[] = []
  if (one.type === 'folder') {
    entries.push(
      { label: 'Open', icon: FolderOpen, hint: 'Enter', onSelect: () => open(one, { newTab: false }) },
      { label: 'Open in new tab', icon: PanelTopOpen, hint: 'Middle-click', onSelect: () => open(one, { newTab: true }) }
    )
    if (variant === 'files') {
      entries.push({ label: 'Sync this folder to this PC…', icon: RefreshCw, onSelect: () => void actions.syncFolder(one) })
    }
  } else {
    entries.push({ label: 'Open', icon: ExternalLink, hint: 'Enter', onSelect: () => open(one, { newTab: false }) })
  }
  entries.push(
    { separator: true },
    { label: 'Download…', icon: Download, onSelect: () => void actions.download([one]) },
    one.offline
      ? {
          label: 'Remove offline copy',
          icon: HardDriveUpload,
          onSelect: () => void actions.setOffline(one, false, trail)
        }
      : {
          label: 'Make available offline',
          icon: HardDriveDownload,
          onSelect: () => void actions.setOffline(one, true, trail)
        }
  )
  if (one.offline) entries.push({ label: 'Show offline copy', icon: FolderSearch, onSelect: () => actions.reveal(one) })
  entries.push(
    { label: 'Copy share link', icon: Link2, onSelect: () => void actions.shareLink(one) },
    { separator: true },
    { label: 'Rename…', icon: Pencil, hint: 'F2', onSelect: () => void actions.rename(one) },
    { label: 'Move to trash', icon: Trash2, danger: true, hint: 'Del', onSelect: () => void actions.trash([one]) }
  )
  return entries
}
