import type { LucideIcon } from 'lucide-react'
import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  Presentation
} from 'lucide-react'
import { protonDocKind } from '@shared/proton'
import type { DriveItem } from '@shared/types'

export type FileCategory =
  | 'folder'
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'doc'
  | 'sheet'
  | 'slides'
  | 'code'
  | 'archive'
  | 'text'
  | 'proton-doc'
  | 'proton-sheet'
  | 'other'

const EXT: Record<string, FileCategory> = {
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', heic: 'image', svg: 'image', bmp: 'image', avif: 'image',
  mp4: 'video', mkv: 'video', mov: 'video', webm: 'video', avi: 'video',
  mp3: 'audio', wav: 'audio', flac: 'audio', ogg: 'audio', m4a: 'audio', flp: 'audio',
  pdf: 'pdf',
  doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc',
  xls: 'sheet', xlsx: 'sheet', ods: 'sheet', csv: 'sheet',
  ppt: 'slides', pptx: 'slides', odp: 'slides', key: 'slides',
  zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive', xz: 'archive', zst: 'archive',
  md: 'text', txt: 'text', log: 'text',
  js: 'code', ts: 'code', tsx: 'code', jsx: 'code', kt: 'code', py: 'code', rs: 'code', go: 'code', c: 'code',
  cpp: 'code', h: 'code', java: 'code', json: 'code', html: 'code', css: 'code', sh: 'code', fish: 'code', toml: 'code', yml: 'code', yaml: 'code'
}

export function categoryOf(item: Pick<DriveItem, 'type' | 'name' | 'mediaType'>): FileCategory {
  if (item.type === 'folder') return 'folder'
  const mt = item.mediaType ?? ''
  if (protonDocKind(mt) === 'sheet') return 'proton-sheet'
  if (mt.startsWith('application/vnd.proton')) return 'proton-doc'
  const ext = item.name.split('.').pop()?.toLowerCase() ?? ''
  if (EXT[ext]) return EXT[ext]
  if (mt.startsWith('image/')) return 'image'
  if (mt.startsWith('video/')) return 'video'
  if (mt.startsWith('audio/')) return 'audio'
  if (mt === 'application/pdf') return 'pdf'
  if (mt.startsWith('text/')) return 'text'
  return 'other'
}

const ICONS: Record<FileCategory, LucideIcon> = {
  folder: Folder,
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  pdf: FileText,
  doc: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  code: FileCode,
  archive: FileArchive,
  text: FileText,
  'proton-doc': FileText,
  'proton-sheet': FileSpreadsheet,
  other: File
}

export function iconFor(item: Pick<DriveItem, 'type' | 'name' | 'mediaType'>): LucideIcon {
  return ICONS[categoryOf(item)]
}

const LABELS: Record<FileCategory, string> = {
  folder: 'Folder',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  pdf: 'PDF',
  doc: 'Document',
  sheet: 'Spreadsheet',
  slides: 'Presentation',
  code: 'Code',
  archive: 'Archive',
  text: 'Text',
  'proton-doc': 'Proton Doc',
  'proton-sheet': 'Proton Sheet',
  other: 'File'
}

export function kindLabel(item: Pick<DriveItem, 'type' | 'name' | 'mediaType'>): string {
  return LABELS[categoryOf(item)]
}

/** Proton Docs/Sheets open in docs.proton.me instead of being downloaded. */
export function isProtonDoc(item: Pick<DriveItem, 'type' | 'name' | 'mediaType'>): boolean {
  const cat = categoryOf(item)
  return cat === 'proton-doc' || cat === 'proton-sheet'
}
