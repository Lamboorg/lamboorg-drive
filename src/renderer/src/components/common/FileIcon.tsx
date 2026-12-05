import type { DriveItem } from '@shared/types'
import { categoryOf, iconFor } from '../../lib/fileTypes'

interface Props {
  item: Pick<DriveItem, 'type' | 'name' | 'mediaType'>
  size?: number
  tile?: boolean
}

/** File/folder glyph. `tile` wraps it in the rounded square used by cards. */
export function FileIcon({ item, size = 16, tile = false }: Props) {
  const Icon = iconFor(item)
  const cat = categoryOf(item)
  const glyph = <Icon size={size} strokeWidth={1.7} className={`ficon ficon--${cat}`} />
  if (!tile) return glyph
  return <span className={`ftile ftile--${cat}`}>{glyph}</span>
}
