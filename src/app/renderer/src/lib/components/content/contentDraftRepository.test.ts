import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createContentDraft } from './contentTemplates'
import { createContentDraftRepository } from './contentDraftRepository'

const withWebLocks = { skip: !globalThis.navigator?.locks && `Web Locks are unavailable in this Node version` }

test(`manual order survives edits/reopening and is scoped to the account and kind`, async () => {
  const name = `order-${crypto.randomUUID()}`
  const repository = createContentDraftRepository(name)
  const first = await repository.save(createContentDraft(`news`, 7, { id: `a` }), 0)
  await repository.save(createContentDraft(`news`, 7, { id: `b` }), 0)
  await repository.save(createContentDraft(`news`, 8, { id: `other` }), 0)
  await repository.reorder(7, `news`, [`b`, `a`])
  await repository.save({ ...first, title: `Edited`, updatedAt: `2027-01-01T00:00:00Z` }, first.revision)
  await repository.close()
  const reopened = createContentDraftRepository(name)
  assert.deepEqual((await reopened.list(7, `news`)).map(draft => draft.id), [`b`, `a`])
  await assert.rejects(reopened.reorder(7, `news`, [`other`, `a`]))
  assert.deepEqual((await reopened.list(8, `news`)).map(draft => draft.id), [`other`])
  await reopened.close()
})

test(`drafts and image bytes survive reopening and remain account scoped`, async () => {
  const name = `content-${crypto.randomUUID()}`
  const repository = createContentDraftRepository(name)
  const draft = createContentDraft(`news`, 7, { id: `post` })
  draft.title = `A caller-provided title`
  const saved = await repository.save(draft, 0)
  assert.equal(saved.revision, 1)
  await repository.putAsset({ id: `image`, accountId: 7, name: `image.png`, mimeType: `image/png`, byteSize: 3, blob: new Blob([`abc`], { type: `image/png` }), createdAt: draft.createdAt })
  repository.close()
  const reopened = createContentDraftRepository(name)
  assert.equal((await reopened.get(7, `post`))?.title, draft.title)
  assert.equal(await reopened.get(8, `post`), null)
  assert.deepEqual(await reopened.list(8, `news`), [])
  assert.equal(await reopened.getAsset(8, `image`), null)
  assert.equal(await (await reopened.getAsset(7, `image`))?.blob.text(), `abc`)
  reopened.close()
})

test(`expected revisions reject stale writes and preserve Trash on reopen`, async () => {
  const repository = createContentDraftRepository(`content-${crypto.randomUUID()}`)
  const original = createContentDraft(`release`, 7)
  const saved = await repository.save(original, 0)
  const latest = await repository.save({ ...saved, title: `Newer version` }, 1)
  await assert.rejects(repository.save({ ...saved, title: `Stale version` }, 1), { name: `ContentConflictError` })
  assert.equal((await repository.get(7, saved.id))?.title, `Newer version`)
  await repository.save({ ...latest, deletedAt: `2026-11-22T11:00:00Z` }, 2)
  assert.equal((await repository.list(7, `release`)).length, 0)
  assert.equal((await repository.list(7, `release`, true)).length, 1)
  repository.close()
})

test(`a failed database open can be retried and closing it does not reject`, async () => {
  const factory = indexedDB
  const original = factory.open
  let fail = true
  factory.open = function (...args: Parameters<IDBFactory[`open`]>) {
    if (fail) { fail = false
      throw new Error(`Temporary storage failure`) }
    return original.apply(factory, args)
  }
  const repository = createContentDraftRepository(`retry-${crypto.randomUUID()}`)
  try {
    await assert.rejects(repository.list(7, `news`))
    assert.deepEqual(await repository.list(7, `news`), [])
    await assert.doesNotReject(repository.close())
  } finally { factory.open = original }
})

test(`empty cleanup checks the exact revision and stays within the current account`, withWebLocks, async () => {
  const repository = createContentDraftRepository(`empty-revisions-${crypto.randomUUID()}`)
  try {
    const blank = await repository.save(createContentDraft(`news`, 7, { id: `same-id` }), 0)
    const other = await repository.save(createContentDraft(`news`, 8, { id: blank.id }), 0)
    await repository.save(blank, blank.revision)
    assert.equal(await repository.discardEmpty(7, blank.id, blank.revision, `2026-11-22`), false)
    assert.equal(await repository.discardEmpty(7, blank.id, blank.revision + 1, `2026-11-22`), true)
    assert.equal((await repository.get(8, other.id))?.deletedAt, null)
    assert.equal((await repository.get(7, blank.id))?.deletedAt, `2026-11-22`)
  } finally { await repository.close() }
})

test(`empty cleanup preserves authored draft details without requiring a title or visible body text`, withWebLocks, async () => {
  const repository = createContentDraftRepository(`empty-metadata-${crypto.randomUUID()}`)
  try {
    const template = createContentDraft(`release`, 7)
    for (const patch of [
      { title: `Untitled` }, { slug: `my-draft` }, { summary: `Useful context` }, { coverAssetId: `image` },
      { coverAlt: `View from the town gate` }, { coverPosition: 75 },
      { releaseDetails: { ...template.releaseDetails!, version: `3.11.0` } },
      { releaseDetails: { ...template.releaseDetails!, estimateType: `month` as const } },
      { releaseDetails: { ...template.releaseDetails!, estimate: `Q1 2027` } },
      { releaseDetails: { ...template.releaseDetails!, releasedOn: `2026-11-22` } },
      { discordTeaser: { ...template.discordTeaser, summaryOverride: `` } },
      { discordTeaser: { ...template.discordTeaser, coverMode: `none` as const } },
      { discordTeaser: { ...template.discordTeaser, coverAssetId: `custom-image` } },
      { body: { blocks: [{ type: `paragraph`, data: { text: `` }, tunes: { textVariant: `subtle` } }] } },
      { body: { blocks: [{ type: `paragraph`, data: { text: `<strong><br></strong>` } }] } },
      { body: { blocks: [{ type: `delimiter`, data: {} }] } },
      { body: { blocks: [{ type: `header`, data: { text: `Features`, level: 3 } }] } }
    ]) {
      const draft = await repository.save({ ...template, ...patch, id: crypto.randomUUID() }, 0)
      assert.equal(await repository.discardEmpty(7, draft.id, draft.revision, `2026-11-22`), false, JSON.stringify(patch))
      assert.equal((await repository.get(7, draft.id))?.deletedAt, null)
    }
  } finally { await repository.close() }
})
