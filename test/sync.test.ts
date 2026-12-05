import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { SyncEngine, type EngineOptions } from '../src/main/sync/engine'
import { MemoryProvider } from './memory-provider'

function setup(extra: Partial<EngineOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lamboorg-sync-'))
  const root = join(dir, 'local')
  const trash = join(dir, 'trash')
  mkdirSync(root)
  mkdirSync(trash)
  const remote = new MemoryProvider()
  let n = 0
  const make = (more: Partial<EngineOptions> = {}) =>
    new SyncEngine({
      provider: remote,
      localRoot: root,
      remoteRootRef: remote.rootRef(),
      stateFile: join(dir, 'state.json'),
      stableMs: 0,
      trashLocal: async (abs) => renameSync(abs, join(trash, `${++n}-${basename(abs)}`)),
      ...extra,
      ...more
    })
  const write = (rel: string, content: string, ageMs = 60_000) => {
    const abs = join(root, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content)
    const t = new Date(Date.now() - ageMs)
    utimesSync(abs, t, t)
  }
  const read = (rel: string) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : undefined)
  const files = (): string[] => {
    const out: string[] = []
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.name === '.lamboorg-sync') continue
        if (e.isDirectory()) walk(join(d, e.name))
        else out.push(relative(root, join(d, e.name)))
      }
    }
    walk(root)
    return out.sort()
  }
  const trashed = () => readdirSync(trash)
  return { dir, root, remote, engine: make(), make, write, read, files, trashed }
}

const ago = (ms: number) => new Date(Date.now() - ms)

test('first sync merges both sides and deletes nothing', async () => {
  const t = setup()
  t.write('a.txt', 'A')
  t.write('same.txt', 'S')
  t.write('diff.txt', 'local version', 3_600_000) // older
  t.remote.put('b.txt', 'B')
  t.remote.put('same.txt', 'S')
  t.remote.put('diff.txt', 'proton version', ago(600_000)) // newer
  t.remote.put('deep/nested/c.txt', 'C')

  await t.engine.cycle()
  await t.engine.cycle() // conflict copies travel in the next round

  assert.equal(t.read('b.txt'), 'B')
  assert.equal(t.read('deep/nested/c.txt'), 'C')
  assert.equal(t.remote.read('a.txt'), 'A')
  assert.equal(t.read('diff.txt'), 'proton version', 'newest change keeps the name')
  const copy = t.files().find((f) => f.startsWith('diff (conflict'))
  assert.ok(copy, 'the other version is kept as a copy')
  assert.equal(t.read(copy!), 'local version')
  assert.equal(t.remote.read(copy!), 'local version', 'copy is synced too')
  assert.equal(t.files().filter((f) => f.includes('same')).length, 1, 'identical files are not duplicated')
  assert.deepEqual(t.trashed(), [])
  assert.deepEqual(t.remote.trashedNames(), [])
})

test('a local edit uploads a new revision, a remote edit downloads', async () => {
  const t = setup()
  t.write('notes.txt', 'v1')
  await t.engine.cycle()
  t.write('notes.txt', 'v2 local', 5_000)
  await t.engine.cycle()
  assert.equal(t.remote.read('notes.txt'), 'v2 local')

  t.remote.put('notes.txt', 'v3 proton')
  await t.engine.cycle()
  assert.equal(t.read('notes.txt'), 'v3 proton')
  const second = await t.engine.cycle()
  assert.equal(second.operations, 0, 'nothing left to do')
})

test('both edited: the newest edit wins and the other is kept', async () => {
  const t = setup()
  t.write('plan.md', 'base')
  await t.engine.cycle()

  t.write('plan.md', 'edited here (newer)', 2_000)
  t.remote.put('plan.md', 'edited on proton (older)', ago(30_000))
  await t.engine.cycle()
  await t.engine.cycle()

  assert.equal(t.read('plan.md'), 'edited here (newer)')
  assert.equal(t.remote.read('plan.md'), 'edited here (newer)')
  const copy = t.files().find((f) => f.includes('conflict') && f.includes('Proton'))
  assert.ok(copy)
  assert.equal(t.read(copy!), 'edited on proton (older)')
  assert.equal(t.remote.read(copy!), 'edited on proton (older)')

  // and the other way round
  t.write('plan.md', 'here (older)', 60_000)
  t.remote.put('plan.md', 'proton (newer)', ago(1_000))
  await t.engine.cycle()
  assert.equal(t.read('plan.md'), 'proton (newer)')
  const localCopy = t.files().find((f) => f.includes('conflict') && f.includes('local'))
  assert.ok(localCopy)
  assert.equal(t.read(localCopy!), 'here (older)')
})

test('deletions are mirrored into a trash, never destroyed', async () => {
  const t = setup()
  t.write('a.txt', 'A')
  t.write('b.txt', 'B')
  t.write('keep.txt', 'K')
  await t.engine.cycle()

  rmSync(join(t.root, 'a.txt'))
  await t.engine.cycle()
  assert.equal(t.remote.find('a.txt'), undefined)
  assert.ok(t.remote.trashedNames().includes('a.txt'), 'remote copy went to Proton trash')

  await t.remote.trashItems([{ id: t.remote.find('b.txt')!.id, ref: `mem:${t.remote.find('b.txt')!.id}`, name: 'b.txt', type: 'file' }])
  await t.engine.cycle()
  assert.equal(t.read('b.txt'), undefined)
  assert.ok(t.trashed().some((f) => f.endsWith('b.txt')), 'local copy went to the trash')
  assert.equal(t.read('keep.txt'), 'K')
})

test('delete on one side + edit on the other keeps the edit', async () => {
  const t = setup()
  t.write('c.txt', 'C')
  t.write('d.txt', 'D')
  await t.engine.cycle()

  rmSync(join(t.root, 'c.txt'))
  t.remote.put('c.txt', 'C edited on proton')
  const d = t.remote.find('d.txt')!
  await t.remote.trashItems([{ id: d.id, ref: `mem:${d.id}`, name: 'd.txt', type: 'file' }])
  t.write('d.txt', 'D edited here', 1_000)

  await t.engine.cycle()
  assert.equal(t.read('c.txt'), 'C edited on proton', 'restored locally, not deleted on Proton')
  assert.equal(t.remote.read('d.txt'), 'D edited here', 're-uploaded, not deleted locally')
})

test('a large deletion waits for confirmation (allow)', async () => {
  const t = setup()
  for (let i = 0; i < 30; i++) t.write(`photos/img${i}.jpg`, `p${i}`)
  await t.engine.cycle()
  rmSync(join(t.root, 'photos'), { recursive: true })

  const r = await t.engine.cycle()
  assert.ok(r.held, 'held for confirmation')
  assert.equal(r.held!.remote, 30)
  assert.ok(t.remote.find('photos/img0.jpg'), 'nothing deleted yet')

  await t.engine.cycle({ allowDeletes: true })
  assert.equal(t.remote.find('photos'), undefined)
  assert.ok(t.remote.trashedNames().includes('photos'))
})

test('a large deletion can be restored instead', async () => {
  const t = setup()
  for (let i = 0; i < 30; i++) t.write(`docs/f${i}.txt`, `f${i}`)
  await t.engine.cycle()
  const folder = t.remote.find('docs')!
  await t.remote.trashItems([{ id: folder.id, ref: `mem:${folder.id}`, name: 'docs', type: 'folder' }])

  const r = await t.engine.cycle()
  assert.equal(r.held?.local, 30)
  assert.equal(t.files().length, 30, 'local files untouched')

  await t.engine.cycle({ restoreDeletes: true })
  assert.equal(t.remote.read('docs/f7.txt'), 'f7', 'copied back to Proton')
  assert.equal(t.files().length, 30)
})

test('a failed remote listing never deletes anything', async () => {
  const t = setup()
  t.write('x.txt', 'X')
  t.write('y.txt', 'Y')
  await t.engine.cycle()
  t.remote.failList = true
  await assert.rejects(t.engine.cycle(), /network down/)
  assert.deepEqual(t.files(), ['x.txt', 'y.txt'])
  t.remote.failList = false
  const r = await t.engine.cycle()
  assert.equal(r.operations, 0)
})

test('a missing sync folder pauses instead of deleting everything', async () => {
  const t = setup()
  t.write('x.txt', 'X')
  await t.engine.cycle()
  rmSync(t.root, { recursive: true })
  await assert.rejects(t.engine.cycle(), /missing/)
  assert.equal(t.remote.read('x.txt'), 'X')
  assert.deepEqual(t.remote.trashedNames(), [])
})

test('renames are replayed on the other side, not re-transferred', async () => {
  const t = setup()
  t.write('docs/a.txt', 'a')
  t.write('docs/b.txt', 'b')
  t.write('loose.txt', 'l')
  await t.engine.cycle()
  const uploads = t.remote.uploads
  const downloads = t.remote.downloads

  renameSync(join(t.root, 'docs'), join(t.root, 'papers'))
  renameSync(join(t.root, 'loose.txt'), join(t.root, 'papers', 'moved.txt'))
  await t.engine.cycle()
  assert.equal(t.remote.read('papers/a.txt'), 'a')
  assert.equal(t.remote.read('papers/moved.txt'), 'l')
  assert.equal(t.remote.find('docs'), undefined)
  assert.equal(t.remote.uploads, uploads, 'no re-upload')
  assert.deepEqual(t.remote.trashedNames(), [], 'nothing trashed')

  const papers = t.remote.find('papers')!
  await t.remote.rename({ id: papers.id, ref: `mem:${papers.id}`, name: 'papers', type: 'folder' }, 'archive')
  await t.engine.cycle()
  assert.equal(t.read('archive/a.txt'), 'a')
  assert.equal(existsSync(join(t.root, 'papers')), false)
  assert.equal(t.remote.downloads, downloads, 'no re-download')
  assert.equal((await t.engine.cycle()).operations, 0)
})

test('lost sync state recovers without duplicating files', async () => {
  const t = setup()
  t.write('one.txt', '1')
  t.write('dir/two.txt', '2')
  await t.engine.cycle()
  rmSync(join(t.dir, 'state.json'))
  const fresh = t.make()
  await fresh.cycle()
  assert.deepEqual(t.files(), ['dir/two.txt', 'one.txt'])
  assert.equal((await fresh.cycle()).operations, 0)
})

test('files still being written are left alone', async () => {
  const t = setup({ stableMs: 60_000 })
  t.write('done.txt', 'ok', 120_000)
  t.write('writing.mp4', 'partial', 0)
  const r = await t.engine.cycle()
  assert.equal(t.remote.read('done.txt'), 'ok')
  assert.equal(t.remote.find('writing.mp4'), undefined)
  assert.equal(r.again, true, 'asks for another round')
})

test('a folder deleted on Proton keeps local edits inside it', async () => {
  const t = setup()
  t.write('proj/x.txt', 'x')
  t.write('proj/y.txt', 'y')
  await t.engine.cycle()
  const proj = t.remote.find('proj')!
  await t.remote.trashItems([{ id: proj.id, ref: `mem:${proj.id}`, name: 'proj', type: 'folder' }])
  t.write('proj/x.txt', 'x edited', 1_000)

  await t.engine.cycle()
  assert.equal(t.remote.read('proj/x.txt'), 'x edited', 'folder re-created with the edit')
  assert.equal(t.read('proj/y.txt'), undefined, 'unchanged file follows the deletion')
  assert.ok(t.trashed().some((f) => f.endsWith('y.txt')))
})

test('ignored temp files never sync', async () => {
  const t = setup()
  t.write('.~lock.report.odt#', 'lock')
  t.write('movie.mkv.part', 'partial')
  t.write('report.odt', 'r')
  await t.engine.cycle()
  assert.equal(t.remote.find('report.odt')?.name, 'report.odt')
  assert.equal(t.remote.find('movie.mkv.part'), undefined)
  assert.equal(t.remote.find('.~lock.report.odt#'), undefined)
  assert.ok(statSync(join(t.root, 'movie.mkv.part')))
})
