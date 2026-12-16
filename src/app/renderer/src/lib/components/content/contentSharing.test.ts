import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createContentShareInput, createSharedContentPreview } from './contentSharing'
import { createContentDraftRepository } from './contentDraftRepository'
import { createContentDraft } from './contentTemplates'
import { spellbookDownloadUrl } from '@spellbook/shared/appLinks'

test(`sharing includes only referenced images and reopens the full snapshot with its cover position`, async () => {
  const repository = createContentDraftRepository(`share-${crypto.randomUUID()}`)
  const draft = createContentDraft(`news`, 7)
  draft.title = `Snapshot title`
  draft.coverAssetId = `cover`
  draft.coverPosition = 20
  const png = new Blob([new Uint8Array([137,80,78,71,13,10,26,10])], { type: `image/png` })
  for (const id of [`cover`, `unused`]) await repository.putAsset({ id, accountId: 7, name: `cover.png`, mimeType: `image/png`, byteSize: png.size, blob: png, createdAt: draft.createdAt })
  const payload = await createContentShareInput(draft, repository)
  assert.deepEqual(payload.assets.map(asset => asset.id), [`cover`])
  const shared = await createSharedContentPreview(payload)
  assert.equal(shared.preview.website.title, `Snapshot title`)
  assert.equal(shared.preview.website.coverPosition, 20)
  assert.equal(shared.preview.website.downloadUrl, null)
  assert.ok(shared.preview.website.coverUrl?.startsWith(`blob:`))
  shared.dispose()
  await repository.close()
})

test(`a shared release derives the latest download without adding article blocks or snapshot fields`, async () => {
  const repository = createContentDraftRepository(`share-${crypto.randomUUID()}`)
  const draft = createContentDraft(`release`, 7)
  const payload = await createContentShareInput(draft, repository)
  const shared = await createSharedContentPreview(payload)
  try {
    assert.equal(shared.preview.website.downloadUrl, spellbookDownloadUrl)
    assert.deepEqual(payload.article.body, draft.body)
    assert.equal(`downloadUrl` in payload.article, false)
  } finally {
    shared.dispose()
    await repository.close()
  }
})

test(`comparison sharing collects both nested images and deduplicates reused assets`, async () => {
  const repository = createContentDraftRepository(`share-compare-${crypto.randomUUID()}`)
  const draft = createContentDraft(`news`, 7)
  const before = { url: `spellbook-asset:before`, alt: `Old view`, label: `` }
  const after = { url: `spellbook-asset:after`, alt: `New view`, label: `After` }
  draft.body = { blocks: [{ type: `imageCompare`, data: { before, after, caption: `Same view`, position: 0 } }, { type: `imageCompare`, data: { before, after: before, caption: `Reused`, position: 100 } }] }
  const png = new Blob([new Uint8Array([137,80,78,71,13,10,26,10])], { type: `image/png` })
  try {
    for (const id of [`before`, `after`, `unused`]) await repository.putAsset({ id, accountId: 7, name: `${id}.png`, mimeType: `image/png`, byteSize: png.size, blob: png, createdAt: draft.createdAt })
    const payload = await createContentShareInput(draft, repository)
    assert.deepEqual(payload.assets.map(asset => asset.id).sort(), [`after`, `before`])
    assert.deepEqual(payload.article.body, draft.body)
  } finally { await repository.close() }
})
