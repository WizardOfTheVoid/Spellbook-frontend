import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from 'svelte/store'
import { openDB } from 'idb'
import { createContentAssetSession } from './contentAssets'
import { createContentDraft } from './contentTemplates'
import { createContentRecovery } from './contentRecovery'
import { createContentServerRepository } from './contentServerRepository'
import { createContentEditorController } from './contentEditorController'
import type { ContentDeskBridge } from '../../../../../shared/contentDeskBridge'

const result = (data: unknown, status = 200) => ({ ok: status === 200, status, statusText: ``, data: { data } })
const image = (id: string) => ({ id, accountId: 7, name: `upload.gif`, mimeType: `image/gif`, byteSize: 1, blob: new Blob([`x`]), createdAt: `today` })

test(`v1 upgrade releases unreferenced bytes and retains prior working images and import mappings`, async () => {
  const name = crypto.randomUUID()
  const previous = await openDB(name, 1, { upgrade(db) {
    const drafts = db.createObjectStore(`drafts`, { keyPath: [`accountId`, `recoveryId`] })
    drafts.createIndex(`kind`, [`accountId`, `kind`])
    drafts.createIndex(`article`, [`accountId`, `id`])
    db.createObjectStore(`assets`, { keyPath: [`accountId`, `id`] })

  } })
  const draft = { ...createContentDraft(`news`, 7), recoveryId: crypto.randomUUID(), coverAssetId: `keep` }
  await previous.put(`drafts`, draft)
  for (const id of [`keep`, `orphan`, `import-local`]) await previous.put(`assets`, { ...image(id), serverId: `server-${id}` })
  previous.close()
  const recovery = createContentRecovery(7, name)
  try {
    assert.equal((await recovery.get(draft.id))?.coverAssetId, `keep`)
    assert.equal((await recovery.asset(`keep`))?.blob.size, 1)
    assert.equal(await recovery.asset(`orphan`), undefined)
    assert.equal(await recovery.asset(`import-local`), undefined)
    assert.equal(await recovery.mapping(`import-local`), `server-import-local`)
    await recovery.remove(draft)
    assert.equal(await recovery.asset(`keep`), undefined)
  } finally { await recovery.close() }
})

test(`revoked image URLs still normalize an already-running editor save`, async () => {
  const revoked: string[] = []
  const session = createContentAssetSession({ getAsset: async () => image(`original`), putAsset: async asset => asset }, 7,
    { create: () => `blob:old-window`, revoke: url => revoked.push(url) })
  const body = { blocks: [{ type: `image`, data: { url: `spellbook-asset:original` } }] }
  const hydrated = await session.hydrate(body)
  const delayed = Promise.withResolvers<typeof hydrated>()
  const save = (async () => session.normalize(await delayed.promise))()
  session.dispose()
  assert.deepEqual(revoked, [`blob:old-window`])
  assert.equal(session.ownsUrl(`blob:old-window`), false)
  delayed.resolve(hydrated)
  assert.deepEqual(await save, body)
})

test(`failed final serialization leaves the latest successful body checkpoint intact`, async () => {
  const recovery = createContentRecovery(7, crypto.randomUUID())
  const repo = createContentServerRepository({ article: async () => result([], 200), asset: async () => result(null, 500) }, 7, recovery)
  const completed = Promise.withResolvers<void>()
  const body = { blocks: [{ type: `paragraph`, data: { text: `Newest editor body` } }] }
  const ctrl = createContentEditorController({ accountId: 7, autosaveMs: 60000, repository: {
    ...repo, checkpoint: async draft => { await repo.checkpoint(draft)
      if (draft.body.blocks[0]?.data.text === `Newest editor body`) completed.resolve() }
  } })
  try {
    await ctrl.create(`news`)
    const id = get(ctrl).selectedId!
    ctrl.registerBodyReader(async () => body)
    ctrl.markBodyDirty()
    await completed.promise
    ctrl.registerBodyReader(async () => { throw Error(`Editor closed during save`) })
    await ctrl.dispose()
    assert.deepEqual((await recovery.get(id))?.body, body)
  } finally { await ctrl.dispose()
    await repo.close() }
})

test(`two same-account windows independently recover one buffer, including its bytes after the other succeeds`, async () => {
  const name = crypto.randomUUID()
  const seed = createContentRecovery(7, name)
  const raw = image(`asset`)
  const original = { ...createContentDraft(`news`, 7), coverAssetId: raw.id, title: `Original buffer`, recoveryId: crypto.randomUUID() }
  const bridge: ContentDeskBridge = { article: async (_a, c) => c.action === `create` ? result({ ...c.content, id: c.id, revision: 1 }) : result([]),
    asset: async (_a, c) => c.action === `upload` ? result({ id: `cloud` }) : result(null, 503) }
  const seedRepo = createContentServerRepository({ ...bridge, asset: async () => result(null, 503) }, 7, seed)
  await seedRepo.putAsset(raw)
  await seedRepo.checkpoint(original)
  await seedRepo.close()
  const setup = (offline = false) => {
    const recovery = createContentRecovery(7, name)
    const repo = createContentServerRepository(offline ? { article: async () => result(null, 503), asset: async () => result(null, 503) } : bridge, 7, recovery)
    const ctrl = createContentEditorController({ accountId: 7, repository: repo, autosaveMs: 60000 })
    return { recovery, repo, ctrl, close: async () => { await ctrl.dispose()
      await repo.close() } }
  }
  const a = setup(), b = setup(true)
  try {
    await Promise.all([a.ctrl.setKind(`news`), b.ctrl.setKind(`news`)])
    await Promise.all([a.ctrl.open(original.id), b.ctrl.open(original.id)])
    assert.notEqual(get(a.ctrl).draft?.recoveryId, get(b.ctrl).draft?.recoveryId)
    b.ctrl.patch({ title: `Independent offline edits` })
    assert.equal(await b.ctrl.flush(), null)
    a.ctrl.patch({ title: `Acknowledged in A` })
    assert.ok(await a.ctrl.flush())
    assert.equal((await b.recovery.asset(raw.id))?.blob.size, 1)
    await b.close()
    const restarted = setup(true)
    try {
      await restarted.ctrl.setKind(`news`)
      await restarted.ctrl.open(original.id)
      assert.equal(get(restarted.ctrl).draft?.title, `Independent offline edits`)
      assert.equal((await restarted.repo.getAsset(7, raw.id))?.blob.size, 1)
    } finally { await restarted.close() }
  } finally { await a.close()
    await b.close() }
})

test(`acknowledged articles retain mappings while releasing unreferenced bytes`, async () => {
  const recovery = createContentRecovery(7, crypto.randomUUID())
  const bridge: ContentDeskBridge = { article: async () => result({ id: `article` }), asset: async () => result({ id: `canonical` }) }
  const repo = createContentServerRepository(bridge, 7, recovery)
  try {
    const raw = image(`selected`)
    const saved = await repo.putAsset(raw)
    const draft = { ...createContentDraft(`news`, 7), coverAssetId: saved.id, recoveryId: crypto.randomUUID() }
    const other = { ...draft, id: crypto.randomUUID(), recoveryId: crypto.randomUUID() }
    await repo.checkpoint(draft)
    await repo.checkpoint(other)
    await repo.clearCheckpoint(draft)
    assert.equal((await recovery.asset(saved.id))?.blob.size, 1)
    await repo.clearCheckpoint(other)
    assert.equal(await recovery.asset(saved.id), undefined)
    assert.equal(await recovery.asset(raw.id), undefined)

    assert.equal(await recovery.asset(saved.id), undefined)
  } finally { await repo.close() }
})
