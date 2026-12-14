import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createContentDraftRepository } from './contentDraftRepository'
import { createContentAssetSession, validateContentImage } from './contentAssets'

test(`local image references round-trip without losing block metadata or saving blob URLs`, async () => {
  const repository = createContentDraftRepository(`assets-${crypto.randomUUID()}`)
  await repository.putAsset({ id: `a`, accountId: 7, name: `a.png`, mimeType: `image/png`, byteSize: 1, blob: new Blob([`a`]), createdAt: `` })
  const revoked: string[] = []
  const session = createContentAssetSession(repository, 7, { create: () => `blob:session-a`, revoke: url => revoked.push(url) })
  const body = { blocks: [{ id: `image-block`, type: `image`, data: { url: `spellbook-asset:a`, caption: `My image`, width: 65 } }] }
  const hydrated = await session.hydrate(body)
  assert.equal(hydrated.blocks[0].data.url, `blob:session-a`)
  assert.deepEqual(session.normalize(hydrated), body)
  session.dispose()
  assert.deepEqual(revoked, [`blob:session-a`])
  await repository.close()
})

test(`missing or other-account assets cannot hydrate into a document`, async () => {
  const repository = createContentDraftRepository(`assets-${crypto.randomUUID()}`)
  const session = createContentAssetSession(repository, 8)
  await assert.rejects(session.resolve(`private-image`))
  assert.throws(() => session.normalize({ blocks: [{ type: `image`, data: { url: `blob:unknown` } }] }))
  session.dispose()
  await repository.close()
})

test(`both comparison images normalize back to persistent nested references`, async () => {
  const repository = createContentDraftRepository(`compare-assets-${crypto.randomUUID()}`)
  for (const id of [`before`, `after`]) await repository.putAsset({ id, accountId: 7, name: `${id}.png`, mimeType: `image/png`, byteSize: 1, blob: new Blob([id]), createdAt: `` })
  let sequence = 0
  const session = createContentAssetSession(repository, 7, { create: () => `blob:comparison-${++sequence}`, revoke: () => {} })
  const body = { blocks: [{ id: `comparison`, type: `imageCompare`, data: { before: { url: `spellbook-asset:before`, alt: `Original`, label: `` }, after: { url: `spellbook-asset:after`, alt: `Updated`, label: `After` }, caption: `Comparison`, position: 0 } }] }
  try {
    const hydrated = await session.hydrate(body)
    const data = hydrated.blocks[0].data as typeof body.blocks[0][`data`]
    assert.notEqual(data.before.url, data.after.url)
    assert.deepEqual(session.normalize(hydrated), body)
  } finally { session.dispose()
    await repository.close() }
})

test(`unsupported or oversized images are rejected before storage`, async () => {
  await assert.rejects(validateContentImage(new File([`<svg/>`], `image.svg`, { type: `image/svg+xml` })))
  await assert.rejects(validateContentImage(new File([new Uint8Array(10 * 1024 * 1024 + 1)], `image.png`, { type: `image/png` })))
  await assert.rejects(validateContentImage(new File([`wrong bytes`], `image.png`, { type: `image/png` })))
})
