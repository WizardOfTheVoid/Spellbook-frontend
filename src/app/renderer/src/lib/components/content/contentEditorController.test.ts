import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from 'svelte/store'
import { createContentDraftRepository } from './contentDraftRepository'
import { createContentEditorController } from './contentEditorController'
import { createContentDraft } from './contentTemplates'
import type { ContentDraft } from './contentTypes'

const withWebLocks = { skip: !globalThis.navigator?.locks && `Web Locks are unavailable in this Node version` }

function setup(overrides = {}) {
  const repository = createContentDraftRepository(`controller-${crypto.randomUUID()}`)
  const controller = createContentEditorController({ accountId: 7, repository, canLeave: async () => false, autosaveMs: 60_000, ...overrides })
  return { repository, controller, async close() { await controller.dispose()
    await repository.close() } }
}

test(`drag order survives saving the selected draft and dropping it in Trash flushes edits`, async () => {
  const { controller, repository, close } = setup()
  await controller.create(`news`)
  controller.patch({ title: `First draft` })
  const first = (await controller.flush())!.id
  await controller.create(`news`)
  controller.patch({ title: `Second draft` })
  const second = (await controller.flush())!.id
  assert.equal(await controller.reorder([first, second]), true)
  controller.patch({ title: `Edited after sorting` })
  await controller.flush()
  assert.deepEqual(get(controller).items.map(item => item.id), [first, second])
  controller.patch({ title: `Before drop` })
  await controller.trash(second)
  assert.equal((await repository.get(7, second))?.title, `Before drop`)
  assert.ok((await repository.get(7, second))?.deletedAt)
  await close()
})

test(`manual Save serializes the latest body before a document switch`, async () => {
  const { controller, repository, close } = setup()
  await controller.create(`news`)
  const id = get(controller).draft!.id
  controller.patch({ title: `My article` })
  controller.registerBodyReader(async () => ({ blocks: [{ type: `paragraph`, data: { text: `Typed just now` } }] }))
  controller.markBodyDirty()
  await controller.create(`release`)
  assert.equal((await repository.get(7, id))?.body.blocks[0].data.text, `Typed just now`)
  assert.equal(get(controller).draft?.kind, `release`)
  await close()
})

test(`failed persistence keeps the buffer and blocks navigation`, async () => {
  const base = createContentDraftRepository(`failed-${crypto.randomUUID()}`)
  const { controller, close } = setup({ repository: { ...base, save: async () => { throw new Error(`Disk full`) } } })
  await controller.create(`news`)
  controller.patch({ title: `Keep this text` })
  assert.equal(await controller.flush(), null)
  assert.equal(await controller.setKind(`release`), false)
  assert.equal(get(controller).draft?.title, `Keep this text`)
  assert.equal(get(controller).saveState, `error`)
  await close()
  await base.close()
})

test(`another window cannot be overwritten by a stale editor`, async () => {
  const { controller, repository, close } = setup()
  await controller.create(`news`)
  const saved = (await controller.flush())!
  await repository.save({ ...saved, title: `Other window` }, saved.revision)
  controller.patch({ title: `Unsaved here` })
  assert.equal(await controller.flush(), null)
  assert.equal(get(controller).saveState, `conflict`)
  assert.equal(get(controller).draft?.title, `Unsaved here`)
  assert.equal((await repository.get(7, saved.id))?.title, `Other window`)
  await close()
})

test(`trash flushes current edits and restore never publishes`, async () => {
  const { controller, repository, close } = setup()
  await controller.create(`release`)
  controller.patch({ title: `Release draft` })
  const id = get(controller).draft!.id
  assert.equal(await controller.trash(id), true)
  assert.equal((await repository.list(7, `release`)).length, 0)
  assert.equal((await repository.get(7, id))?.title, `Release draft`)
  assert.equal(await controller.restore(id), true)
  assert.equal((await repository.list(7, `release`))[0].deletedAt, null)
  await close()
})

test(`edits during an in-flight write are saved in order and never marked saved early`, async () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  const base = createContentDraftRepository(`ordered-${crypto.randomUUID()}`)
  let writes = 0
  const { controller, close } = setup({ repository: { ...base, save: async (...args: Parameters<typeof base.save>) => {
    if (++writes === 1) await promise
    return base.save(...args)
  } } })
  await controller.create(`news`)
  controller.patch({ title: `First` })
  const saving = controller.flush()
  controller.patch({ title: `Latest` })
  resolve()
  await saving
  const draft = get(controller).draft!
  assert.equal((await base.get(7, draft.id))?.title, `Latest`)
  assert.equal(get(controller).saveState, `saved`)
  await close()
  await base.close()
})

test(`disposing during a load prevents late data from entering the next session`, async () => {
  const { promise, resolve } = Promise.withResolvers<null>()
  const base = createContentDraftRepository(`late-${crypto.randomUUID()}`)
  const { controller, close } = setup({ repository: { ...base, get: async () => promise } })
  const opening = controller.open(`old`)
  controller.dispose()
  resolve(null)
  assert.equal(await opening, false)
  assert.equal(get(controller).draft, null)
  await close()
  await base.close()
})

test(`a dirty body without a ready reader cannot start a write loop`, async () => {
  const base = createContentDraftRepository(`not-ready-${crypto.randomUUID()}`)
  let writes = 0
  const { controller, close } = setup({ repository: { ...base, save: async (...args: Parameters<typeof base.save>) => {
    if (++writes > 2) throw new Error(`Test stopped repeated writes`)
    return base.save(...args)
  } } })
  await controller.create(`news`)
  controller.markBodyDirty()
  assert.equal(await controller.flush(), null)
  assert.equal(writes, 0)
  assert.equal(controller.isDirty, true)
  await close()
  await base.close()
})

test(`reload keeps a failed buffer dirty and advances the editor generation only after success`, async () => {
  const base = createContentDraftRepository(`reload-${crypto.randomUUID()}`)
  let failRead = false
  const { controller, close } = setup({ canLeave: async () => true, repository: { ...base, get: async (...args: Parameters<typeof base.get>) => {
    if (failRead) throw new Error(`Read failed`)
    return base.get(...args)
  } } })
  await controller.create(`news`)
  const saved = (await controller.flush())!
  await base.save({ ...saved, title: `Other window` }, saved.revision)
  controller.patch({ title: `Keep my unsaved text` })
  await controller.flush()
  const generation = get(controller).editorGeneration
  failRead = true
  assert.equal(await controller.reloadSaved(), false)
  assert.equal(controller.isDirty, true)
  assert.equal(get(controller).selectedId, saved.id)
  assert.equal(get(controller).draft?.title, `Keep my unsaved text`)
  failRead = false
  assert.equal(await controller.reloadSaved(), true)
  assert.equal(get(controller).draft?.title, `Other window`)
  assert.notEqual(get(controller).editorGeneration, generation)
  assert.equal(controller.isDirty, false)
  await close()
  await base.close()
})

test(`a newer library transition supersedes a delayed open without leaving loading stuck`, async () => {
  const { promise, resolve } = Promise.withResolvers<null>()
  const base = createContentDraftRepository(`superseded-${crypto.randomUUID()}`)
  const { controller, close } = setup({ repository: { ...base, get: async () => promise } })
  const opening = controller.open(`slow`)
  await Promise.resolve()
  await controller.setKind(`news`)
  resolve(null)
  await opening
  assert.equal(get(controller).kind, `news`)
  assert.equal(get(controller).loading, false)
  await close()
  await base.close()
})

test(`history can restore an explicitly empty selection and the Trash view`, async () => {
  const { controller, close } = setup()
  await controller.create(`news`)
  await controller.flush()
  await controller.restoreLocation({ accountId: 7, kind: `news`, selectedId: null, search: `missing`, libraryView: `drafts` })
  assert.equal(get(controller).draft, null)
  assert.equal(get(controller).search, `missing`)
  await controller.restoreLocation({ accountId: 7, kind: `news`, selectedId: null, search: ``, libraryView: `trash` })
  assert.equal(get(controller).libraryView, `trash`)
  assert.equal(get(controller).selectedId, null)
  await close()
})

test(`switching article kinds restores each library's selection and search`, async () => {
  const { controller, close } = setup()
  await controller.create(`release`)
  controller.patch({ title: `Release history` })
  const release = (await controller.flush())!
  controller.setSearch(`release search`)
  await controller.setKind(`news`)
  await controller.create(`news`)
  controller.patch({ summary: `News history` })
  const news = (await controller.flush())!
  controller.setSearch(`news search`)
  await controller.setKind(`release`)
  assert.equal(get(controller).draft?.id, release.id)
  assert.equal(get(controller).search, `release search`)
  await controller.setKind(`news`)
  assert.equal(get(controller).draft?.id, news.id)
  assert.equal(get(controller).search, `news search`)
  await close()
})

test(`moving the selected draft to Trash locks editing until the transaction completes`, async () => {
  const gate = Promise.withResolvers<ContentDraft | null>()
  const base = createContentDraftRepository(`trash-lock-${crypto.randomUUID()}`)
  let hold = false
  const { controller, close } = setup({ repository: { ...base, get: async (...args: Parameters<typeof base.get>) => hold ? await gate.promise : base.get(...args) } })
  await controller.create(`news`)
  controller.patch({ title: `Before deletion` })
  const saved = (await controller.flush())!
  hold = true
  const moving = controller.trash(saved.id)
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(get(controller).loading, true)
  controller.patch({ title: `Typing while deletion is locked` })
  assert.equal(get(controller).draft?.title, `Before deletion`)
  gate.resolve(saved)
  assert.equal(await moving, true)
  assert.equal((await base.get(7, saved.id))?.title, `Before deletion`)
  await close()
  await base.close()
})

test(`leaving a blank Release clears the old selection, and switching drafts removes a blank News`, withWebLocks, async () => {
  const { controller, repository, close } = setup()
  try {
    await controller.create(`release`)
    const releaseId = (await controller.flush())!.id
    await controller.setKind(`news`)
    assert.deepEqual(await repository.list(7, `release`), [])
    await controller.create(`news`)
    const newsId = (await controller.flush())!.id
    await controller.create(`news`)
    assert.deepEqual(await repository.list(7, `news`), [])
    const target = await repository.save({ ...createContentDraft(`news`, 7), title: `Still here` }, 0)
    const nextNewsId = (await controller.flush())!.id
    assert.equal(await controller.open(target.id), true)
    assert.deepEqual((await repository.list(7, `news`)).map(draft => draft.id), [target.id])
    await controller.setKind(`release`)
    assert.equal(get(controller).selectedId, null)
    assert.ok((await repository.get(7, releaseId))?.deletedAt)
    assert.ok((await repository.get(7, newsId))?.deletedAt)
    assert.ok((await repository.get(7, nextNewsId))?.deletedAt)
  } finally { await close() }
})

test(`opening another draft keeps text from a body reader that has not finished yet`, async () => {
  const { controller, repository, close } = setup()
  try {
    const target = await repository.save({ ...createContentDraft(`news`, 7), title: `Open me` }, 0)
    await controller.create(`news`)
    const pending = (await controller.flush())!
    const body = Promise.withResolvers<ContentDraft[`body`]>()
    controller.registerBodyReader(async () => await body.promise)
    controller.markBodyDirty()
    const opening = controller.open(target.id)
    assert.equal((await repository.get(7, pending.id))?.deletedAt, null)
    body.resolve({ blocks: [{ type: `paragraph`, data: { text: `Text still being read` } }] })
    assert.equal(await opening, true)
    const saved = await repository.get(7, pending.id)
    assert.equal(saved?.deletedAt, null)
    assert.equal(saved?.body.blocks[0].data.text, `Text still being read`)
  } finally { await close() }
})

test(`opening another draft is blocked while the current body is dirty and has no reader`, async () => {
  const { controller, repository, close } = setup()
  try {
    const target = await repository.save({ ...createContentDraft(`news`, 7), title: `Open me` }, 0)
    await controller.create(`news`)
    const pending = (await controller.flush())!
    controller.markBodyDirty()
    assert.equal(controller.hasUnsavedChanges, true)
    assert.equal(await controller.open(target.id), false)
    assert.equal(get(controller).selectedId, pending.id)
    assert.equal((await repository.get(7, pending.id))?.deletedAt, null)
  } finally { await close() }
})

test(`first library load cleans up old blanks without deleting the open draft in a second controller`, withWebLocks, async () => {
  const name = `reopen-blanks-${crypto.randomUUID()}`
  const first = createContentDraftRepository(name)
  const active = createContentEditorController({ accountId: 7, repository: first, autosaveMs: 60_000 })
  const reopened = createContentDraftRepository(name)
  const next = createContentEditorController({ accountId: 7, repository: reopened })
  try {
    await active.create(`release`)
    const id = (await active.flush())!.id
    const old = await first.save(createContentDraft(`release`, 7), 0)
    await next.refresh()
    assert.deepEqual(get(next).items.map(draft => draft.id), [id])
    assert.ok((await reopened.get(7, old.id))?.deletedAt)
    assert.equal((await reopened.get(7, id))?.deletedAt, null)
    assert.equal(await next.open(id), true)
    await active.dispose()
    assert.equal((await reopened.get(7, id))?.deletedAt, null)
    await next.dispose()
    assert.ok((await reopened.get(7, id))?.deletedAt)
  } finally {
    await active.dispose()
    await next.dispose()
    await first.close()
    await reopened.close()
  }
})

test(`a blank draft restored from Trash stays available on the first visit to its library`, withWebLocks, async () => {
  const { controller, repository, close } = setup()
  try {
    const original = await repository.save({ ...createContentDraft(`release`, 7), deletedAt: `2026-11-22` }, 0)
    await controller.setLibraryView(`trash`)
    assert.equal(await controller.restore(original.id), true)
    await controller.setLibraryView(`drafts`)
    assert.deepEqual(get(controller).items.map(draft => draft.id), [original.id])
    assert.equal(await controller.open(original.id), true)
    controller.patch({ title: `Recovered draft` })
    await controller.flush()
    assert.equal((await repository.get(7, original.id))?.title, `Recovered draft`)
  } finally { await close() }
})

test(`leaving during the initial blank save finishes cleanup before closing storage`, withWebLocks, async () => {
  const base = createContentDraftRepository(`teardown-${crypto.randomUUID()}`)
  const gate = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  const { controller, close } = setup({ repository: { ...base, save: async (...args: Parameters<typeof base.save>) => {
    started.resolve()
    await gate.promise
    return base.save(...args)
  } } })
  try {
    await controller.create(`news`)
    const id = get(controller).selectedId!
    assert.equal(controller.hasUnsavedChanges, false)
    const saving = controller.flush()
    await started.promise
    const closing = controller.dispose()
    gate.resolve()
    await Promise.all([saving, closing])
    assert.ok((await base.get(7, id))?.deletedAt)
  } finally { await close()
    await base.close() }
})

test(`publication acknowledgments merge only newer public state while keeping later edits`, async () => {
  const { controller, close } = setup()
  await controller.create(`news`)
  controller.patch({ title: `Approved` })
  const saved = (await controller.flush())!
  controller.patch({ title: `A private correction`, slug: `unsent-url-name` })
  const live = { ...saved, publicationVersion: 1, liveRevisionId: `live`, liveWorkingRevision: saved.revision, publicSlug: `approved` }
  controller.acknowledgePublication(live)
  assert.equal(get(controller).draft?.title, `A private correction`)
  assert.equal(get(controller).draft?.slug, `unsent-url-name`)
  assert.equal(get(controller).draft?.liveRevisionId, `live`)
  assert.equal(controller.isDirty, true)
  controller.acknowledgePublication({ ...live, publicationVersion: 2, liveRevisionId: null, liveWorkingRevision: null })
  controller.acknowledgePublication(live)
  assert.equal(get(controller).draft?.liveRevisionId, null)
  await close()
})

test(`approval flush captures a last editor change and returns the durable working revision`, async () => {
  const { controller, repository, close } = setup()
  await controller.create(`news`)
  controller.patch({ title: `Waiting for approval` })
  const first = (await controller.flush())!
  const body = { blocks: [{ type: `paragraph`, data: { text: `Last change before Publish` } }] }
  controller.registerBodyReader(async () => body)
  const captured = await controller.flushPublication()
  assert.ok(captured && captured.revision > first.revision)
  assert.deepEqual((await repository.get(7, first.id))?.body, body)
  assert.equal((await controller.flushPublication())?.revision, captured.revision)
  await close()
})
