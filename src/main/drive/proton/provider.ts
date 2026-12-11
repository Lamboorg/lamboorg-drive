import type {
  AccountInfo,
  DriveItem,
  ItemRef,
  Listing,
  SharedListing,
  StorageInfo,
  TransferResult
} from '@shared/types'
import { DriveError } from '../../errors'
import type { Cancellable, DownloadOptions, DriveProvider, UploadOptions } from '../provider'
import { ProtonCli } from './cli'
import { type CliNode, escapeSegment, findUrl, nodeName, nodeRef, toItem, UID_RE } from './mapper'

const ROOT = '/my-files'
const META_TIMEOUT = 120_000

type NodeResult = { uid: string; ok: boolean }

export class ProtonProvider implements DriveProvider {
  readonly mode = 'proton' as const
  private versionPromise: Promise<{ version?: string; update?: string }>
  /** uid of My files, learned from the account lookup at startup. */
  private rootUid?: string

  constructor(private cli: ProtonCli) {
    this.versionPromise = cli.version()
  }

  rootRef(): string {
    return ROOT
  }

  async cliVersion(): Promise<string | undefined> {
    return (await this.versionPromise).version
  }

  async nodeUid(ref: string): Promise<string> {
    const direct = /^\/my-files\/([^/]+)$/.exec(ref)?.[1]
    if (direct && UID_RE.test(direct)) return direct
    if (ref === ROOT && this.rootUid) return this.rootUid
    const node = await this.cli.json<CliNode>(['filesystem', 'info'], [ref], [], { timeoutMs: 60_000 }).promise
    if (!node?.uid || !UID_RE.test(node.uid)) throw new DriveError("Couldn't look up this folder on Proton.", 'CLI_ERROR')
    if (ref === ROOT) this.rootUid = node.uid
    return node.uid
  }

  async account(): Promise<AccountInfo> {
    const root = await this.cli.json<CliNode>(['filesystem', 'info'], [ROOT], [], { timeoutMs: 60_000 }).promise
    if (root?.uid && UID_RE.test(root.uid)) this.rootUid = root.uid
    const email = root?.ownedBy?.email
    return {
      mode: 'proton',
      email,
      displayName: email?.split('@')[0],
      cliVersion: (await this.versionPromise).version,
      cliUpdate: (await this.versionPromise).update
    }
  }

  async storage(): Promise<StorageInfo> {
    // The CLI has no quota command yet; folder size of /my-files is the best we have.
    try {
      const info = await this.cli.json<{ size?: number }>(['filesystem', 'size'], [ROOT], [], {
        timeoutMs: 180_000
      }).promise
      return { usedBytes: info?.size }
    } catch {
      return {}
    }
  }

  async list(ref: string): Promise<Listing> {
    const nodes = await this.cli.json<CliNode[]>(['filesystem', 'list'], [ref], [], { timeoutMs: META_TIMEOUT })
      .promise
    return {
      folder: { id: ref, ref, name: '' },
      items: (nodes ?? []).map((n) => toItem(n, nodeRef(n, ref)))
    }
  }

  async shared(): Promise<SharedListing> {
    const [byMe, withMe] = await Promise.all([
      this.cli.json<CliNode[]>(['filesystem', 'list'], ['/shared-by-me'], [], { timeoutMs: META_TIMEOUT }).promise,
      this.cli.json<CliNode[]>(['filesystem', 'list'], ['/shared-with-me'], [], { timeoutMs: META_TIMEOUT }).promise
    ])
    return {
      byMe: (byMe ?? []).map((n) => toItem(n, nodeRef(n, ROOT))),
      withMe: (withMe ?? []).map((n) => toItem(n, nodeRef(n, '/shared-with-me')))
    }
  }

  async trash(): Promise<DriveItem[]> {
    const nodes = await this.cli.json<CliNode[]>(['filesystem', 'list'], ['/trash'], [], { timeoutMs: META_TIMEOUT })
      .promise
    // Trashed items can only be addressed by name.
    return (nodes ?? []).map((n) => toItem(n, `/trash/${escapeSegment(nodeName(n))}`))
  }

  async createFolder(parentRef: string, name: string): Promise<void> {
    await this.cli.json(['filesystem', 'create-folder'], [parentRef, name], [], { timeoutMs: META_TIMEOUT }).promise
  }

  async rename(item: ItemRef, newName: string): Promise<void> {
    await this.cli.json(['filesystem', 'rename'], [item.ref, newName], [], { timeoutMs: META_TIMEOUT }).promise
  }

  async move(items: ItemRef[], targetRef: string): Promise<void> {
    const results = await this.cli.json<NodeResult[]>(
      ['filesystem', 'move'],
      [...items.map((i) => i.ref), targetRef],
      [],
      { timeoutMs: META_TIMEOUT }
    ).promise
    assertAllOk(results, 'move')
  }

  async trashItems(items: ItemRef[]): Promise<void> {
    const results = await this.cli.json<NodeResult[]>(['filesystem', 'trash'], items.map((i) => i.ref), [], {
      timeoutMs: META_TIMEOUT
    }).promise
    assertAllOk(results, 'move to trash')
  }

  async restore(items: ItemRef[]): Promise<void> {
    // Accept original refs too (used by "Undo" right after trashing).
    const refs = items.map((i) => (i.ref.startsWith('/trash/') ? i.ref : `/trash/${escapeSegment(i.name)}`))
    const results = await this.cli.json<NodeResult[]>(['filesystem', 'restore'], refs, [], {
      timeoutMs: META_TIMEOUT
    }).promise
    assertAllOk(results, 'restore')
  }

  async deleteForever(items: ItemRef[]): Promise<void> {
    const results = await this.cli.json<NodeResult[]>(['filesystem', 'delete'], items.map((i) => i.ref), [], {
      timeoutMs: META_TIMEOUT
    }).promise
    assertAllOk(results, 'delete')
  }

  async emptyTrash(): Promise<void> {
    await this.cli.json(['filesystem', 'empty-trash'], [], [], { timeoutMs: META_TIMEOUT }).promise
  }

  async shareLink(item: ItemRef): Promise<string> {
    // Reuse an existing link first: set-url would reset its password/expiry.
    const status = await this.cli.json<unknown>(['sharing', 'status'], [item.ref], [], { timeoutMs: META_TIMEOUT })
      .promise
    const existing = findUrl(status)
    if (existing) return existing
    const created = await this.cli.json<unknown>(['sharing', 'set-url'], [item.ref], [], {
      timeoutMs: META_TIMEOUT
    }).promise
    const url = findUrl(created)
    if (!url) throw new DriveError('Proton did not return a link', 'CLI_ERROR')
    return url
  }

  upload(localPaths: string[], parentRef: string, opts: UploadOptions): Cancellable<TransferResult> {
    const flags = ['--file-conflict-strategy', opts.conflict, '--folder-conflict-strategy', 'merge']
    if (opts.skipThumbnails) flags.push('--skip-thumbnails')
    return this.cli.json<TransferResult>(['filesystem', 'upload'], [...localPaths, parentRef], flags, {
      lane: 'transfer'
    })
  }

  download(items: ItemRef[], localDir: string, opts: DownloadOptions): Cancellable<TransferResult> {
    const flags = [
      '--file-conflict-strategy',
      opts.conflict === 'replace' ? 'remove' : 'rename',
      '--folder-conflict-strategy',
      'merge',
      '--preserve',
      'timestamps'
    ]
    return this.cli.json<TransferResult>(['filesystem', 'download'], [...items.map((i) => i.ref), localDir], flags, {
      lane: 'transfer'
    })
  }

  /** Browser sign-in. The URL is reported through onUrl; the app decides where to open it. */
  signIn(onUrl: (url: string) => void): Cancellable<void> {
    const handle = this.cli.run(['auth', 'login', '--json'], {
      lane: 'auth',
      suppressBrowser: true,
      timeoutMs: 15 * 60_000,
      onStdoutLine: (line) => {
        try {
          const parsed = JSON.parse(line) as { signInUrl?: string }
          if (parsed.signInUrl) onUrl(parsed.signInUrl)
        } catch {
          /* not JSON */
        }
      }
    })
    return { cancel: handle.cancel, promise: handle.promise.then(() => undefined) }
  }

  async signOut(): Promise<void> {
    this.rootUid = undefined
    await this.cli.run(['auth', 'logout'], { lane: 'auth', timeoutMs: 60_000 }).promise
  }

  dispose(): void {}
}

function assertAllOk(results: NodeResult[] | undefined, verb: string): void {
  const failed = (results ?? []).filter((r) => !r.ok)
  if (failed.length) {
    throw new DriveError(`Could not ${verb} ${failed.length} item${failed.length > 1 ? 's' : ''}`, 'CLI_ERROR')
  }
}
