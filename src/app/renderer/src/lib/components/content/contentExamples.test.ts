import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { ensureContentExamples } from './examples/contentExamples'
import { createContentDraftRepository } from './contentDraftRepository'
import { createContentDraft } from './contentTemplates'
import { createContentAssetSession } from './contentAssets'
import { createContentPreview } from './contentPreviewModel'

const loadImage = async () => new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: `image/png` })

test(`example content adds six releases and three news with durable cover and inline images`, async () => {
  const repository = createContentDraftRepository(`examples-${crypto.randomUUID()}`)
  await ensureContentExamples(repository, 7, loadImage)
  const releases = await repository.list(7, `release`)
  const news = await repository.list(7, `news`)
  assert.equal(releases.length, 6)
  assert.equal(news.length, 3)
  const session = createContentAssetSession(repository, 7)
  for (const draft of [...releases, ...news]) {
    assert.equal(draft.deletedAt, null)
    assert.equal(draft.revision, 1)
    assert.ok(draft.coverAssetId && draft.coverAlt)
    assert.ok(draft.discordTeaser.summaryOverride)
    assert.ok(draft.body.blocks.some(block => block.type === `image` || block.type === `imageCompare`))
    const preview = await createContentPreview(draft, session)
    assert.ok(preview.website.coverUrl?.startsWith(`blob:`))
    assert.ok(preview.website.bodyHtml.includes(`blob:`))
  }
  session.dispose()
  await repository.close()
})

test(`the comparison example preserves both screenshot assets, labels and divider through sharing and reopening`, async () => {
  const name = `comparison-example-${crypto.randomUUID()}`
  const repository = createContentDraftRepository(name)
  await ensureContentExamples(repository, 7, loadImage)
  const draft = (await repository.list(7, `release`)).find(article => article.slug === `before-and-after`)
  assert.ok(draft)
  const block = draft.body.blocks.find(block => block.type === `imageCompare`)!
  assert.equal(block.data.position, 50)
  const { createContentShareInput, createSharedContentPreview } = await import('./contentSharing')
  const payload = await createContentShareInput(draft, repository)
  assert.ok(payload.assets.some(asset => asset.id.includes(`compareDrafts`)))
  assert.ok(payload.assets.some(asset => asset.id.includes(`compareLayers`)))
  const shared = await createSharedContentPreview(payload)
  assert.ok(shared.preview.website.bodyHtml.includes(`Drafts view`))
  assert.ok(shared.preview.website.bodyHtml.includes(`Layers view`))
  shared.dispose()
  await repository.close()
  const reopened = createContentDraftRepository(name)
  assert.deepEqual((await reopened.get(7, draft.id))?.body, draft.body)
  await reopened.close()
})

test(`the editor tools article retains code, nested disclosures, link metadata and video data through sharing`, async () => {
  const repository = createContentDraftRepository(`tools-${crypto.randomUUID()}`)
  await ensureContentExamples(repository, 7, loadImage)
  const draft = (await repository.list(7, `release`)).find(article => article.slug === `editor-tools-stress-test`)
  assert.ok(draft)
  for (const tool of [`code`, `toggle`, `bookmark`, `embed`]) assert.ok(draft.body.blocks.some(block => block.type === tool))
  const { createContentShareInput, createSharedContentPreview } = await import('./contentSharing')
  const payload = await createContentShareInput(draft, repository)
  const shared = await createSharedContentPreview(payload)
  assert.deepEqual(payload.article.body, draft.body)
  assert.ok(shared.preview.website.bodyHtml.includes(`chivalry2.dev`))
  assert.ok(shared.preview.website.bodyHtml.includes(`A small server configuration`))
  shared.dispose()
  await repository.close()
})

test(`the stress article retains its nested content and image references through storage, preview and sharing`, async () => {
  const repository = createContentDraftRepository(`stress-${crypto.randomUUID()}`)
  await ensureContentExamples(repository, 7, loadImage)
  const draft = (await repository.list(7, `release`)).find(article => article.slug === `layout-stress-test`)
  assert.ok(draft)
  const originalBody = structuredClone(draft.body)
  const blocks = new Map(draft.body.blocks.map(block => [block.id, block]))
  for (const block of blocks.values()) {
    for (const id of block.content ?? []) assert.equal(blocks.get(id)?.parent, block.id)
    if (block.parent) assert.ok(blocks.has(block.parent))
    if (block.type === `table`) {
      for (const row of block.data.content as { blocks: string[] }[][]) {
        for (const cell of row) for (const id of cell.blocks) assert.ok(blocks.has(id))
      }
    }
  }
  const session = createContentAssetSession(repository, 7)
  const hydrated = await session.hydrate(draft.body)
  assert.deepEqual(session.normalize(hydrated), originalBody)
  const preview = await createContentPreview(draft, session)
  assert.ok(preview.website.bodyHtml.includes(`blob:`))
  const { createContentShareInput, createSharedContentPreview } = await import('./contentSharing')
  const payload = await createContentShareInput(draft, repository)
  const shared = await createSharedContentPreview(payload)
  assert.deepEqual(payload.article.body, originalBody)
  assert.equal(shared.preview.website.bodyHtml.includes(`spellbook-asset:`), false)
  assert.deepEqual(draft.body, originalBody)
  shared.dispose()
  session.dispose()
  await repository.close()
})

test(`reloading examples preserves edits, Trash, manual drafts and account ownership`, async () => {
  const repository = createContentDraftRepository(`examples-${crypto.randomUUID()}`)
  await ensureContentExamples(repository, 7, loadImage)
  const draft = (await repository.list(7, `release`))[0]
  const saved = await repository.save({ ...draft, title: `My changes`, deletedAt: `2026-11-22T11:00:00Z` }, draft.revision)
  const manual = await repository.save({ ...createContentDraft(`news`, 7), title: `Keep my own article` }, 0)
  await ensureContentExamples(repository, 7, async () => { throw new Error(`Existing examples must not reload their images`) })
  assert.deepEqual(await repository.get(7, draft.id), saved)
  assert.equal((await repository.get(7, manual.id))?.title, manual.title)
  assert.equal((await repository.list(7, `news`)).length, 4)
  assert.equal(await repository.get(8, draft.id), null)
  await ensureContentExamples(repository, 8, loadImage)
  assert.equal((await repository.get(8, draft.id))?.deletedAt, null)
  assert.notEqual((await repository.get(8, draft.id))?.title, `My changes`)
  await repository.close()
})

test(`leaving an account during example image loading cancels subsequent writes`, async () => {
  const repository = createContentDraftRepository(`examples-${crypto.randomUUID()}`)
  const image = Promise.withResolvers<Blob>()
  const started = Promise.withResolvers<void>()
  let current = true
  const seeding = ensureContentExamples(repository, 7, async () => { started.resolve()
    return image.promise }, () => current)
  await started.promise
  current = false
  image.resolve(await loadImage())
  await seeding
  assert.deepEqual(await repository.list(7, `release`), [])
  assert.deepEqual(await repository.list(7, `news`), [])
  await repository.close()
})
