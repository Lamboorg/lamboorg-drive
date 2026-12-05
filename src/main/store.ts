import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Tiny JSON-file store in the app's userData dir (~/.config/Lamboorg Drive). */
export class JsonStore<T extends object> {
  private data: T
  readonly file: string

  constructor(name: string, defaults: T) {
    this.file = join(app.getPath('userData'), `${name}.json`)
    this.data = { ...defaults, ...this.read() }
  }

  get(): T {
    return this.data
  }

  set(next: T): T {
    this.data = next
    this.write()
    return this.data
  }

  patch(partial: Partial<T>): T {
    return this.set({ ...this.data, ...partial })
  }

  private read(): Partial<T> {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as Partial<T>
    } catch {
      return {}
    }
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}
