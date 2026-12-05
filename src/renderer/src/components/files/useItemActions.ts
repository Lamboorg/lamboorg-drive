import { useMemo } from 'react'
import { PROTON_URLS } from '@shared/proton'
import type { DriveItem } from '@shared/types'
import { api, errorCode, errorMessage, notifyIfSignedOut, toRef } from '../../api'
import { categoryOf } from '../../lib/fileTypes'
import { plural } from '../../lib/format'
import { invalidate } from '../../state/query'
import { useSettings } from '../../state/settings'
import { useTabs } from '../../state/tabs'
import { useUi } from '../../state/ui'

/** All item operations, with toasts, confirmations and cache invalidation. */
export function useItemActions() {
  const ui = useUi()
  const { settings } = useSettings()
  const { dispatch } = useTabs()

  return useMemo(() => {
    const run = async (fn: () => Promise<unknown>, success?: string, undo?: () => void) => {
      try {
        await fn()
        invalidate((k) => k !== 'storage')
        if (success) ui.toast(success, { kind: 'success', action: undo ? { label: 'Undo', run: undo } : undefined })
        return true
      } catch (err) {
        notifyIfSignedOut(err)
        if (errorCode(err) !== 'CANCELLED') ui.toast(errorMessage(err), { kind: 'error' })
        return false
      }
    }

    const actions = {
      async openFile(item: DriveItem) {
        if (categoryOf(item) === 'proton-doc') {
          dispatch({ type: 'open-singleton', loc: { kind: 'web', url: PROTON_URLS.drive, title: 'Proton Drive' } })
          return
        }
        try {
          await api.drive.open(item)
          invalidate((k) => k === 'recent')
        } catch (err) {
          if (errorCode(err) !== 'CANCELLED') ui.toast(`Couldn't open "${item.name}": ${errorMessage(err)}`, { kind: 'error' })
        }
      },

      async download(items: DriveItem[]) {
        try {
          const dir = await api.drive.download(items.map(toRef))
          if (!dir) return
          invalidate((k) => k === 'recent')
          ui.toast(`Downloaded ${items.length === 1 ? `"${items[0].name}"` : plural(items.length, 'item')}`, {
            kind: 'success',
            action: { label: 'Show', run: () => void api.shell.showInFolder(dir) }
          })
        } catch (err) {
          if (errorCode(err) !== 'CANCELLED') ui.toast(errorMessage(err), { kind: 'error' })
        }
      },

      async rename(item: DriveItem) {
        const name = await ui.prompt({
          title: `Rename ${item.type}`,
          initial: item.name,
          selectStem: item.type === 'file',
          confirmLabel: 'Rename'
        })
        if (name && name !== item.name) await run(() => api.drive.rename(toRef(item), name))
      },

      async newFolder(parentRef: string) {
        const name = await ui.prompt({ title: 'New folder', initial: 'Untitled folder', confirmLabel: 'Create' })
        if (name) await run(() => api.drive.createFolder(parentRef, name), `Created "${name}"`)
      },

      async trash(items: DriveItem[]) {
        if (settings.confirmTrash) {
          const ok = await ui.confirm({
            title: 'Move to trash?',
            message: `${items.length === 1 ? `"${items[0].name}"` : plural(items.length, 'item')} will be moved to trash. You can restore from Trash later.`,
            confirmLabel: 'Move to trash'
          })
          if (!ok) return
        }
        const refs = items.map(toRef)
        await run(
          () => api.drive.trashItems(refs),
          `Moved ${items.length === 1 ? `"${items[0].name}"` : plural(items.length, 'item')} to trash`,
          () => void run(() => api.drive.restore(refs), 'Restored')
        )
      },

      async restore(items: DriveItem[]) {
        await run(() => api.drive.restore(items.map(toRef)), `Restored ${plural(items.length, 'item')}`)
      },

      async deleteForever(items: DriveItem[]) {
        const ok = await ui.confirm({
          title: 'Delete forever?',
          message: `${items.length === 1 ? `"${items[0].name}"` : plural(items.length, 'item')} will be permanently deleted. This can't be undone.`,
          confirmLabel: 'Delete forever',
          danger: true
        })
        if (ok) await run(() => api.drive.deleteForever(items.map(toRef)), 'Deleted permanently')
      },

      async emptyTrash(count: number) {
        const ok = await ui.confirm({
          title: 'Empty trash?',
          message: `All ${plural(count, 'item')} in trash will be permanently deleted. This can't be undone.`,
          confirmLabel: 'Empty trash',
          danger: true
        })
        if (ok) await run(() => api.drive.emptyTrash(), 'Trash emptied')
      },

      async shareLink(item: DriveItem) {
        try {
          await api.drive.shareLink(toRef(item))
          invalidate((k) => k === 'shared')
          ui.toast(`Link to "${item.name}" copied`, { kind: 'success' })
        } catch (err) {
          ui.toast(errorMessage(err), { kind: 'error' })
        }
      },

      async setOffline(item: DriveItem, enabled: boolean, trail: string[]) {
        await run(
          () => api.drive.setOffline(item, enabled, trail),
          enabled ? `"${item.name}" is available offline` : `Removed offline copy of "${item.name}"`
        )
      },

      async syncFolder(item: DriveItem) {
        const status = await api.sync.status()
        if (!status.available) return ui.toast('Sync needs your Proton account (not demo mode).', { kind: 'error' })
        const ok = await ui.confirm({
          title: `Sync "${item.name}"?`,
          message: `"${item.name}" will be kept identical with ${status.localDir} (instead of your whole drive). The first sync only merges: nothing gets deleted, different versions are both kept.`,
          confirmLabel: 'Start syncing'
        })
        if (!ok) return
        await api.sync.setRemote(item.ref, item.name)
        await api.sync.setEnabled(true)
        ui.toast(`Syncing "${item.name}" with ${status.localDir}`, { kind: 'success' })
      },

      reveal(item: DriveItem) {
        void api.drive.revealOffline(toRef(item))
      },

      async move(items: DriveItem[], target: DriveItem) {
        const movable = items.filter((i) => i.id !== target.id)
        if (!movable.length) return
        await run(
          () => api.drive.move(movable.map(toRef), target.ref),
          `Moved ${movable.length === 1 ? `"${movable[0].name}"` : plural(movable.length, 'item')} to "${target.name}"`
        )
      },

      async pickAndUpload(parentRef: string, kind: 'files' | 'folder') {
        try {
          await api.drive.pickAndUpload(parentRef, kind)
        } catch (err) {
          ui.toast(errorMessage(err), { kind: 'error' })
        }
      },

      uploadPaths(parentRef: string, paths: string[], targetName?: string) {
        if (!paths.length) return
        ui.toast(`Uploading ${plural(paths.length, 'item')}${targetName ? ` to "${targetName}"` : ''}…`)
        api.drive.upload(parentRef, paths).catch((err) => {
          if (errorCode(err) !== 'CANCELLED') ui.toast(`Upload failed: ${errorMessage(err)}`, { kind: 'error' })
        })
      }
    }
    return actions
  }, [ui, settings.confirmTrash, dispatch])
}

export type ItemActions = ReturnType<typeof useItemActions>
