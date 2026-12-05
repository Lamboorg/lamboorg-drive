/** Helpers for root-relative POSIX paths ("Folder/Sub/file.txt"). Root is "". */

export function parentOf(rel: string): string {
  const i = rel.lastIndexOf('/')
  return i < 0 ? '' : rel.slice(0, i)
}

export function nameOf(rel: string): string {
  const i = rel.lastIndexOf('/')
  return i < 0 ? rel : rel.slice(i + 1)
}

export function joinRel(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name
}

export function depth(rel: string): number {
  return rel === '' ? 0 : rel.split('/').length
}

/** True if `rel` is `ancestor` itself or lies inside it. */
export function isWithin(rel: string, ancestor: string): boolean {
  return rel === ancestor || rel.startsWith(`${ancestor}/`)
}

/** Move every key equal to / under `from` so it lives under `to`. */
export function rewritePrefix<T>(map: Map<string, T>, from: string, to: string, fix?: (value: T, newRel: string) => T): void {
  const moved: [string, T][] = []
  for (const [rel, value] of map) {
    if (isWithin(rel, from)) moved.push([to + rel.slice(from.length), value])
  }
  for (const [rel] of map) if (isWithin(rel, from)) map.delete(rel)
  for (const [rel, value] of moved) map.set(rel, fix ? fix(value, rel) : value)
}

export function byDepthThenName(a: string, b: string): number {
  return depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0)
}

/** "notes.txt" → "notes (conflict 2026-12-05 1403 local).txt" */
export function conflictName(name: string, side: string, when = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}${pad(when.getMinutes())}`
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  return `${stem} (conflict ${stamp} ${side})${ext}`
}
