import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from 'svelte/store'
import { createContentEditorController } from './contentEditorController'
import { createContentServerRepository, contentProtocol } from './contentServerRepository'
import { createContentRecovery } from './contentRecovery'
import { createContentAssetSession } from './contentAssets'
import { createContentDraft } from './contentTemplates'
import type { ContentDeskBridge } from '../../../../../shared/contentDeskBridge'

const result = (data: unknown, status = 200) => ({ ok: status < 400 && status > 0, status, statusText: ``, data: { ok: status < 400, data,
  ...(status === 409 && { error: { code: `CONTENT_CHANGED`, message: `Stale draft` } }) } })

test(`article requests preserve a maintenance explanation and category`, async () => {
  const reason = `Operator-provided maintenance explanation`
  const bridge = { article: async () => ({ ok: false, status: 503, statusText: `Unavailable`, data: { ok: false, error: { code: `MAINTENANCE_MODE`, message: reason } } }) } as unknown as ContentDeskBridge
  const repository = createContentServerRepository(bridge, 7, createContentRecovery(7, crypto.randomUUID()))
  try {
    await assert.rejects(repository.get(7, `article`), (error: unknown) => error instanceof Error && error.message === reason && `code` in error && error.code === `MAINTENANCE_MODE`)
  } finally { await repository.close() }
})
test(`only old preload or explicit capability 404 selects the local desk`, async () => {
  assert.equal(await contentProtocol(undefined, 7), null)
  const bridge = (status: number) => ({ article: async () => result(null, status) } as unknown as ContentDeskBridge)
  assert.equal(await contentProtocol(bridge(404), 7), null)
  for (const status of [0, 401, 403, 500, 503]) await assert.rejects(contentProtocol(bridge(status), 7))
})

test(`capabilities retain the authoritative URL mode and older servers keep legacy authoring`, async () => {
  const bridge = (publicUrlMode?: string) => ({ article: async () => result({ protocolVersion: 1, serverDrafts: true, publicUrlMode }) } as unknown as ContentDeskBridge)
  assert.equal((await contentProtocol(bridge(`id`), 7))?.publicUrlMode, `id`)
  assert.equal((await contentProtocol(bridge(), 7))?.publicUrlMode, `legacy`)
})

test(`two managers share drafts, keep stale working edits and can save a private working copy`, async () => {
  const rows = new Map<string, any>()
  let online = true
  let loseCreate = true
  const api: ContentDeskBridge = { article: async (actor, cmd) => {
    if (!online) return result(null, 0)
    if (cmd.action === `list`) return result([...rows.values()].filter(r => r.kind === cmd.kind))
    if (cmd.action === `get`) return result(rows.get(cmd.id), rows.has(cmd.id) ? 200 : 404)
    if (cmd.action !== `create` && cmd.action !== `save`) throw Error(`Unexpected write`)
    const previous = rows.get(cmd.id)
    if (cmd.action === `create` ? previous : previous?.revision !== cmd.expectedRevision) return result(null, 409)
    const row = { ...cmd.content, id: cmd.id, revision: (previous?.revision ?? 0) + 1, createdBy: previous?.createdBy ?? actor, updatedBy: actor,
      publicationVersion: 0, liveRevisionId: null, createdAt: `2026-11-23`, updatedAt: `2026-11-23`, deletedAt: null }
    rows.set(row.id, row)
    if (loseCreate) { loseCreate = false
      return result(null, 0) }
    return result(row)
  }, asset: async () => { throw Error(`Unexpected image`) } }
  const name = crypto.randomUUID()
  function desk(id: number) {
    const repo = createContentServerRepository(api, id, createContentRecovery(id, name))
    const ctrl = createContentEditorController({ accountId: id, repository: repo, autosaveMs: 60_000 })
    return { ctrl, repo, close: async () => { await ctrl.dispose()
      await repo.close() } }
  }
  const a = desk(7), b = desk(8)
  let restarted: ReturnType<typeof desk> | undefined
  try {
    await a.ctrl.create(`news`)
    const id = get(a.ctrl).selectedId!
    await a.ctrl.flush()
    assert.equal(rows.size, 0)
    a.ctrl.patch({ title: `Original` })
    assert.equal(await a.ctrl.flush(), null)
    assert.equal((await a.ctrl.flush())?.revision, 1)
    await b.ctrl.setKind(`news`)
    await b.ctrl.open(id)
    assert.equal(get(b.ctrl).draft?.createdBy, 7)
    assert.equal(get(b.ctrl).draft?.accountId, 8)
    a.ctrl.patch({ title: `A edits` })
    await a.ctrl.flush()
    online = false
    b.ctrl.patch({ title: `B edits` })
    assert.equal(await b.ctrl.setKind(`release`), false)
    await b.close()
    restarted = desk(8)
    await restarted.ctrl.setKind(`news`)
    await restarted.ctrl.open(id)
    assert.equal(get(restarted.ctrl).draft?.title, `B edits`)
    assert.equal(restarted.ctrl.isDirty, true)
    online = true
    assert.equal(await restarted.ctrl.flush(), null)
    assert.equal(get(restarted.ctrl).saveState, `conflict`)
    assert.equal(await restarted.ctrl.saveAsNew(), true)
    assert.equal(rows.get(id).title, `A edits`)
    assert.deepEqual([...rows.values()].map(r => r.title), [`A edits`, `B edits`])
  } finally { await a.close()
    await b.close()
    await restarted?.close() }
})

test(`a first publish while editing the URL offers conflict recovery with the private edits intact`, async () => {
  const original = { ...createContentDraft(`news`, 7), revision: 1, title: `Original`, slug: ``, publicationVersion: 0 }
  const published = { ...original, slug: `original`, publicSlug: `original`, publicationVersion: 1, liveRevisionId: `approved` }
  let live = false
  let copy: typeof original | undefined
  const api: ContentDeskBridge = {
    article: async (_actor, cmd) => {
      const current = live ? published : original
      if (cmd.action === `list`) return result(copy ? [current, copy] : [current])
      if (cmd.action === `get`) return result(current)
      if (cmd.action === `save`) {
        assert.equal(cmd.expectedRevision, published.revision)
        return result(null, 409)
      }
      if (cmd.action !== `create`) throw Error(`Unexpected action`)
      copy = { ...original, ...cmd.content, id: cmd.id }
      return result(copy)
    }, asset: async () => { throw Error(`Unexpected image`) }
  }
  const recovery = createContentRecovery(7, crypto.randomUUID())
  const repo = createContentServerRepository(api, 7, recovery)
  const ctrl = createContentEditorController({ accountId: 7, repository: repo, autosaveMs: 60_000 })
  try {
    await ctrl.setKind(`news`)
    await ctrl.open(original.id)
    ctrl.patch({ slug: `my-own-url`, title: `Private changes` })
    live = true
    assert.equal(await ctrl.flush(), null)
    assert.equal(get(ctrl).saveState, `conflict`)
    assert.equal((await recovery.get(original.id))?.slug, `my-own-url`)
    assert.equal((await repo.getLatest(7, original.id))?.publicSlug, `original`)
    assert.equal(await ctrl.saveAsNew(), true)
    assert.notEqual(copy?.id, original.id)
    assert.deepEqual([copy?.slug, copy?.title, copy?.liveRevisionId], [`my-own-url`, `Private changes`, original.liveRevisionId])
  } finally { await ctrl.dispose()
    await repo.close() }
})

test(`offline image bytes survive restart and every working reference switches to the acknowledged image ID`, async () => {
  const name = crypto.randomUUID()
  let online = false
  let submitted: any
  const bridge: ContentDeskBridge = {
    article: async (_actor, cmd) => {
      if (cmd.action !== `create`) throw Error(`Unexpected action`)
      submitted = cmd.content
      return result({ ...submitted, id: cmd.id, revision: 1 })
    },
    asset: async (_actor, cmd) => {
      if (cmd.action !== `upload`) throw Error(`Unexpected read`)
      assert.equal(new TextDecoder().decode(cmd.bytes), `offline image bytes`)
      return online ? result({ id: `canonical` }) : result(null, 0)
    }
  }
  let repo = createContentServerRepository(bridge, 7, createContentRecovery(7, name))
  const blob = new Blob([`offline image bytes`], { type: `image/png` })
  const local = await repo.putAsset({ id: `staged`, accountId: 7, blob, name: `cover.png`, mimeType: blob.type, byteSize: blob.size, createdAt: `today` })
  const draft = { ...createContentDraft(`news`, 7), title: `Recovery`, recoveryId: crypto.randomUUID(), coverAssetId: local.id,
    body: { blocks: [{ type: `image`, data: { url: `spellbook-asset:staged` } }] } }
  await repo.checkpoint(draft)
  await repo.close()
  repo = createContentServerRepository(bridge, 7, createContentRecovery(7, name))
  try {
    const recovered = (await repo.get(7, draft.id))!
    assert.equal(recovered.revision, 0)
    assert.equal(await (await repo.getAsset(7, local.id))!.blob.text(), `offline image bytes`)
    online = true
    const saved = await repo.save(recovered, 0)
    assert.equal(saved.coverAssetId, `canonical`)
    assert.equal(submitted.body.blocks[0].data.url, `spellbook-asset:canonical`)
  } finally { await repo.close() }
})

test(`revocation fences a pending binary read and prevents resolving previously downloaded media`, async () => {
  const gate = Promise.withResolvers<ReturnType<typeof result>>()
  const started = Promise.withResolvers<void>()
  const bridge: ContentDeskBridge = {
    article: async () => result(null, 403),
    asset: async (_actor, cmd) => {
      if (cmd.action === `metadata`) return result({ name: `test`, mimeType: `image/png`, byteSize: 2 })
      if (cmd.action === `file` && cmd.id === `late`) { started.resolve()
        return gate.promise }
      return { ok: true, status: 200, statusText: ``, data: new ArrayBuffer(2) }
    }
  }
  const repo = createContentServerRepository(bridge, 7, createContentRecovery(7, crypto.randomUUID()), () => session.dispose())
  const revoked: string[] = []
  const session = createContentAssetSession(repo, 7, { create: () => `blob:owned`, revoke: url => revoked.push(url) })
  try {
    await session.resolve(`cached`)
    const pending = session.resolve(`late`)
    await started.promise
    await assert.rejects(repo.list(7, `news`))
    gate.resolve(result(new ArrayBuffer(2)))
    await assert.rejects(pending)
    assert.deepEqual(revoked, [`blob:owned`])
    await assert.rejects(repo.getAsset(7, `cached`))
  } finally { await repo.close() }
})

test(`late save metadata does not replace newer text or body and an explicit Open latest clears only the recovered buffer`, async () => {
  const gate = Promise.withResolvers<void>()
  const entered = Promise.withResolvers<void>()
  let row = { ...createContentDraft(`news`, 7), title: `Original`, revision: 1, publicationVersion: 1, liveRevisionId: `published` }
  let writes = 0
  const api: ContentDeskBridge = {
    article: async (_actor, cmd) => {
      if (cmd.action === `get`) return result(row)
      if (cmd.action === `list`) return result([row])
      if (cmd.action !== `save`) throw Error(`Unexpected action`)
      if (++writes === 1) { entered.resolve()
        await gate.promise }
      if (cmd.expectedRevision !== row.revision) return result(null, 409)
      row = { ...row, ...cmd.content, revision: row.revision + 1, publicationVersion: 2, liveRevisionId: `new-approval` }
      return result(row)
    }, asset: async () => { throw Error(`Unexpected upload`) }
  }
  const recovery = createContentRecovery(7, crypto.randomUUID())
  const repo = createContentServerRepository(api, 7, recovery)
  const ctrl = createContentEditorController({ accountId: 7, repository: repo, canLeave: async () => true, autosaveMs: 60_000 })
  try {
    await ctrl.setKind(`news`)
    await ctrl.open(row.id)
    ctrl.patch({ title: `First edit` })
    const pending = ctrl.flush()
    await entered.promise
    ctrl.patch({ title: `Second edit` })
    ctrl.registerBodyReader(async () => ({ blocks: [{ type: `paragraph`, data: { text: `Typed while saving` } }] }))
    ctrl.markBodyDirty()
    gate.resolve()
    await pending
    assert.equal(writes, 2)
    assert.equal(get(ctrl).draft?.publicationVersion, 2)
    assert.equal(get(ctrl).draft?.liveRevisionId, `new-approval`)
    assert.equal(row.body.blocks[0].data.text, `Typed while saving`)
    assert.equal(row.title, `Second edit`)
    row = { ...row, title: `Other manager`, revision: row.revision + 1 }
    ctrl.patch({ title: `Stale` })
    assert.equal(await ctrl.flush(), null)
    assert.equal(get(ctrl).saveState, `conflict`)
    assert.equal(await ctrl.reloadSaved(), true)
    assert.equal(get(ctrl).draft?.title, `Other manager`)
    assert.equal(await recovery.get(row.id), null)
  } finally { await ctrl.dispose()
    await repo.close() }
})
