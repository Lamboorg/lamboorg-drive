import type { LucideIcon } from 'lucide-react'
import { Clock3, FileSpreadsheet, FileText, Folder, Globe, HardDrive, Settings2, Trash2, Users } from 'lucide-react'
import { protonDocKindOfUrl } from '@shared/proton'
import type { Loc } from '../../state/tabs'

export function tabIcon(loc: Loc): LucideIcon {
  switch (loc.kind) {
    case 'files':
      return loc.trail.length > 1 ? Folder : loc.root === 'shared' ? Users : HardDrive
    case 'shared':
      return Users
    case 'recent':
      return Clock3
    case 'trash':
      return Trash2
    case 'settings':
      return Settings2
    case 'web': {
      const doc = protonDocKindOfUrl(loc.url)
      return doc === 'sheet' ? FileSpreadsheet : doc === 'doc' ? FileText : Globe
    }
  }
}
