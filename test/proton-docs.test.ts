import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isProtonDocCreateUrl,
  protonDocKind,
  protonDocKindOfUrl,
  protonDocUrl,
  splitNodeUid
} from '@shared/proton'
import { safeLoc } from '../src/renderer/src/state/tabs'

const VOL = 'v'.repeat(88)
const NODE = 'n'.repeat(88)
const UID = `${VOL}~${NODE}`

test('splitNodeUid only accepts real Drive uids', () => {
  assert.deepEqual(splitNodeUid(UID), { volumeId: VOL, nodeId: NODE })
  assert.equal(splitNodeUid('@root'), null)
  assert.equal(splitNodeUid('/my-files'), null)
  assert.equal(splitNodeUid(`${VOL}~${NODE}~x`), null)
})

test('create links match Proton Drive web (mode, volumeId, parentLinkId)', () => {
  assert.equal(
    protonDocUrl('doc', 'create', UID),
    `https://docs.proton.me/doc?mode=create&volumeId=${VOL}&parentLinkId=${NODE}`
  )
  assert.equal(
    protonDocUrl('sheet', 'create', UID),
    `https://docs.proton.me/sheet?mode=create&volumeId=${VOL}&parentLinkId=${NODE}`
  )
  assert.equal(protonDocUrl('doc', 'create', '@root'), null)
})

test('open links use linkId', () => {
  assert.equal(protonDocUrl('sheet', 'open', UID), `https://docs.proton.me/sheet?mode=open&volumeId=${VOL}&linkId=${NODE}`)
})

test('mime types and URLs map to doc / sheet', () => {
  assert.equal(protonDocKind('application/vnd.proton.doc'), 'doc')
  assert.equal(protonDocKind('application/vnd.proton.sheet'), 'sheet')
  assert.equal(protonDocKind('application/pdf'), null)
  assert.equal(protonDocKindOfUrl('https://docs.proton.me/u/0/sheet?mode=open'), 'sheet')
  assert.equal(protonDocKindOfUrl('https://drive.proton.me/doc'), null)
})

test('only create links count as create links', () => {
  assert.equal(isProtonDocCreateUrl(protonDocUrl('doc', 'create', UID) as string), true)
  assert.equal(isProtonDocCreateUrl(protonDocUrl('doc', 'open', UID) as string), false)
  assert.equal(isProtonDocCreateUrl('https://drive.proton.me/?mode=create'), false)
  assert.equal(isProtonDocCreateUrl('not a url'), false)
})
test('restored "new document" tabs never create a second file', () => {
  const create = protonDocUrl('doc', 'create', UID) as string
  const open = protonDocUrl('doc', 'open', UID) as string
  assert.deepEqual(safeLoc({ kind: 'web', url: create, title: 'New document' }), {
    kind: 'web',
    url: 'https://drive.proton.me',
    title: 'Proton Drive'
  })
  assert.deepEqual(safeLoc({ kind: 'web', url: create, title: 'Notes', openUrl: open }), { kind: 'web', url: open, title: 'Notes' })
  const files = { kind: 'files', root: 'my-files', trail: [] } as const
  assert.equal(safeLoc(files), files)
})
