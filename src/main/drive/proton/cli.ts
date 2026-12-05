import { spawn } from 'node:child_process'
import { accessSync, chmodSync, constants, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { DriveError } from '../../errors'
import type { Cancellable } from '../provider'

/**
 * Thin wrapper around Proton's official `proton-drive` CLI
 * (https://github.com/ProtonDriveApps/sdk/tree/main/cli).
 *
 * Every call spawns the binary with an argument array (never a shell), adds
 * `--json`, and parses the structured output. User-supplied values always go
 * after a `--` separator so a file called "-rf" can't turn into a flag.
 */

const CLI_NAME = 'proton-drive'

export function findCli(explicit: string | null): string | null {
  if (explicit) return isExecutable(explicit) ? explicit : null
  const candidates = (process.env.PATH ?? '')
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, CLI_NAME))
  candidates.push(
    join(homedir(), '.local', 'bin', CLI_NAME),
    join(homedir(), 'bin', CLI_NAME),
    `/usr/local/bin/${CLI_NAME}`,
    `/usr/bin/${CLI_NAME}`,
    `/opt/${CLI_NAME}/${CLI_NAME}`
  )
  return candidates.find(isExecutable) ?? null
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export interface RunOptions {
  /** Kill the process after this long. 0 = no timeout. */
  timeoutMs?: number
  /** Called for each complete stdout line (used for the sign-in URL). */
  onStdoutLine?: (line: string) => void
  /** Hide xdg-open from the CLI so it doesn't open a browser on its own. */
  suppressBrowser?: boolean
  /** Queue lane. Metadata calls are limited so we don't spawn 20 processes at once. */
  lane?: 'meta' | 'transfer' | 'auth'
}

export interface RunOutput {
  stdout: string
  stderr: string
}

const LANE_LIMITS = { meta: 4, transfer: 2, auth: 1 } as const

export class ProtonCli {
  private running = { meta: 0, transfer: 0, auth: 0 }
  private waiting = { meta: [] as (() => void)[], transfer: [] as (() => void)[], auth: [] as (() => void)[] }
  private shimDir: string

  constructor(
    readonly bin: string,
    dataDir: string
  ) {
    this.shimDir = join(dataDir, 'cli-shim')
  }

  /** Run a command; resolves with raw output, rejects with a DriveError. */
  run(args: string[], opts: RunOptions = {}): Cancellable<RunOutput> {
    const lane = opts.lane ?? 'meta'
    let cancelled = false
    let kill: (() => void) | null = null

    const promise = this.acquire(lane).then(
      () =>
        new Promise<RunOutput>((resolve, reject) => {
          if (cancelled) {
            this.release(lane)
            reject(new DriveError('Cancelled', 'CANCELLED'))
            return
          }
          const env: NodeJS.ProcessEnv = {
            ...process.env,
            NO_COLOR: '1',
            FORCE_COLOR: '0',
            PROTON_DRIVE_LOG_LEVEL: process.env.PROTON_DRIVE_LOG_LEVEL ?? 'INFO'
          }
          if (opts.suppressBrowser) env.PATH = `${this.ensureShim()}${delimiter}${env.PATH ?? ''}`

          const child = spawn(this.bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
          let stdout = ''
          let stderr = ''
          let lineBuf = ''
          let settled = false
          let timer: NodeJS.Timeout | null = null

          const finish = (fn: () => void) => {
            if (settled) return
            settled = true
            if (timer) clearTimeout(timer)
            this.release(lane)
            fn()
          }

          kill = () => {
            cancelled = true
            child.kill('SIGTERM')
            setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 3000).unref()
          }

          if (opts.timeoutMs) {
            timer = setTimeout(() => {
              kill?.()
              finish(() => reject(new DriveError('proton-drive took too long to respond', 'CLI_ERROR')))
            }, opts.timeoutMs)
          }

          child.stdout.setEncoding('utf8')
          child.stderr.setEncoding('utf8')
          child.stdout.on('data', (chunk: string) => {
            stdout += chunk
            if (opts.onStdoutLine) {
              lineBuf += chunk
              const lines = lineBuf.split('\n')
              lineBuf = lines.pop() ?? ''
              lines.forEach((l) => l.trim() && opts.onStdoutLine?.(l.trim()))
            }
          })
          child.stderr.on('data', (chunk: string) => (stderr += chunk))

          child.on('error', (err) =>
            finish(() => reject(new DriveError(`Could not start proton-drive: ${err.message}`, 'NO_CLI')))
          )
          child.on('close', (code) =>
            finish(() => {
              if (cancelled) return reject(new DriveError('Cancelled', 'CANCELLED'))
              if (code === 0) return resolve({ stdout, stderr })
              reject(toDriveError(stderr, stdout))
            })
          )
        })
    )

    return {
      promise,
      cancel: () => {
        cancelled = true
        kill?.()
      }
    }
  }

  /** Run with `--json` and parse the result. Positionals go after `--`. */
  json<T>(command: [string, string], positionals: string[] = [], flags: string[] = [], opts: RunOptions = {}) {
    const handle = this.run([...command, ...flags, '--json', '--', ...positionals], opts)
    return {
      cancel: handle.cancel,
      promise: handle.promise.then(({ stdout }) => parseJsonOutput<T>(stdout))
    }
  }

  /** `proton-drive version` prints the CLI/SDK versions and, if one exists, an update notice. */
  async version(): Promise<{ version?: string; update?: string }> {
    try {
      const { stdout } = await this.run(['version'], { timeoutMs: 20_000 }).promise
      const lines = stdout.split('\n').map((l) => l.trim())
      return {
        version: lines.find((l) => /\d+\.\d+/.test(l)),
        update: lines.find((l) => /newer version/i.test(l))
      }
    } catch {
      return {}
    }
  }

  /** A fake `xdg-open` that does nothing, put first on PATH for `auth login`. */
  private ensureShim(): string {
    mkdirSync(this.shimDir, { recursive: true })
    const shim = join(this.shimDir, 'xdg-open')
    writeFileSync(shim, '#!/bin/sh\nexit 0\n')
    chmodSync(shim, 0o755)
    return this.shimDir
  }

  private acquire(lane: keyof typeof LANE_LIMITS): Promise<void> {
    if (this.running[lane] < LANE_LIMITS[lane]) {
      this.running[lane]++
      return Promise.resolve()
    }
    return new Promise((resolve) =>
      this.waiting[lane].push(() => {
        this.running[lane]++
        resolve()
      })
    )
  }

  private release(lane: keyof typeof LANE_LIMITS): void {
    this.running[lane]--
    this.waiting[lane].shift()?.()
  }
}

/** The CLI streams arrays as `[\n{..},\n{..}\n]` and objects as one line. */
export function parseJsonOutput<T>(stdout: string): T {
  const text = stdout.trim()
  // e.g. `sharing status` on a node that isn't shared prints a bare `undefined`.
  if (!text || text === 'undefined' || text === 'null') return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    // Some commands print a human line before the JSON; find where it starts.
    const start = text.search(/^[[{]/m)
    if (start > 0) {
      try {
        return JSON.parse(text.slice(start)) as T
      } catch {
        /* fall through */
      }
    }
    const last = text.split('\n').filter(Boolean).pop() ?? ''
    try {
      return JSON.parse(last) as T
    } catch {
      throw new DriveError('Unexpected output from proton-drive', 'CLI_ERROR')
    }
  }
}

const AUTH_RE = /you need to log ?in first|not logged in|session (has )?expired|invalid (access|refresh) token/i

export function toDriveError(stderr: string, stdout: string): DriveError {
  const raw = `${stderr}\n${stdout}`
  if (AUTH_RE.test(raw)) return new DriveError('You are signed out of Proton', 'AUTH_REQUIRED')
  return new DriveError(extractMessage(stderr || stdout), 'CLI_ERROR')
}

export function extractMessage(text: string): string {
  // eslint-disable-next-line no-control-regex
  const lines = text
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^=+$/.test(l) && !l.startsWith('at ') && !l.startsWith('Error details'))
  const trace = lines.find((l) => l.startsWith('Trace:'))
  const pick = trace ? trace.replace(/^Trace:\s*/, '') : (lines.find((l) => /error/i.test(l)) ?? lines[0])
  return (pick ?? 'proton-drive failed').replace(/^[A-Za-z]*Error:\s*/, '').slice(0, 300)
}
