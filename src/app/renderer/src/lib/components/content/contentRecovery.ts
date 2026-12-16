import { PublicError } from '@spellbook/shared/publicErrors'
import { openDB } from 'idb'
import { contentAssetIds } from '@spellbook/shared/content/contentAssets'
import { createRecoveryLeases } from './contentRecoveryLeases'
import type { ContentAsset, ContentDraft, ContentKind } from './contentTypes'

export type RecoveryImage = ContentAsset & { serverId?: string }
type StoredDraft = ContentDraft & { assetKeys: string[], checkpointTime: number }
const assetKey = (account: number, id: string) => `${account}/${id}`
const draftAssets = (draft: ContentDraft) => contentAssetIds({ ...draft, coverPosition: draft.coverPosition ?? 50 })
function document(row: StoredDraft) {
  const { assetKeys, checkpointTime, ...draft } = row
  return draft
}

export function createContentRecovery(accountId: number, name = `spellbook-content-recovery`) {
  const leases = createRecoveryLeases(name, accountId)
  const connection = openDB(name, 2, { async upgrade(db, old, _new, tx) {
    if (!old) {
      const drafts = db.createObjectStore(`drafts`, { keyPath: [`accountId`, `recoveryId`] })
      drafts.createIndex(`kind`, [`accountId`, `kind`])
      drafts.createIndex(`article`, [`accountId`, `id`])
      db.createObjectStore(`assets`, { keyPath: [`accountId`, `id`] })
    }
    const drafts = tx.objectStore(`drafts`)
    const references = drafts.createIndex(`assetKeys`, `assetKeys`, { multiEntry: true })
    const mappings = db.createObjectStore(`mappings`)
    if (!old) return
    // Remove only blobs with no referencing buffer.
    try {
      for (let cursor = await drafts.openCursor(); cursor; cursor = await cursor.continue()) {
        const draft: ContentDraft = cursor.value
        await cursor.update({ ...draft, assetKeys: draftAssets(draft).map(id => assetKey(draft.accountId, id)), checkpointTime: Date.parse(draft.updatedAt) || 0 })
      }
      for (let cursor = await tx.objectStore(`assets`).openCursor(); cursor; cursor = await cursor.continue()) {
        const asset: RecoveryImage = cursor.value
        if (asset.serverId) await mappings.put(asset.serverId, [asset.accountId, asset.id])
        if (!await references.count(assetKey(asset.accountId, asset.id))) await cursor.delete()
      }
    } catch { tx.abort() }
  } })

  async function rows(id: string): Promise<StoredDraft[]> {
    const found: StoredDraft[] = await (await connection).getAllFromIndex(`drafts`, `article`, [accountId, id])
    return found.sort((a, b) => Number(leases.owns(b.recoveryId!)) - Number(leases.owns(a.recoveryId!)) || b.checkpointTime - a.checkpointTime)
  }

  async function change(draft: ContentDraft, images: ReadonlyMap<string, RecoveryImage> | null) {
    const key = draft.recoveryId
    if (!key || draft.accountId !== accountId) throw new PublicError(`This editor has closed.`)
    if (!await leases.acquire(key, Boolean(images))) {
      if (!images) return
      throw new PublicError(`Open the recovered article again to keep editing.`)
    }
    const ids = images ? draftAssets(draft) : []
    const assetKeys = ids.map(id => assetKey(accountId, id))
    const tx = (await connection).transaction([`drafts`, `assets`], `readwrite`)
    const drafts = tx.objectStore(`drafts`)
    const assets = tx.objectStore(`assets`)
    const previous: StoredDraft | undefined = await drafts.get([accountId, key])
    if (images) {
      await drafts.put({ ...draft, assetKeys, checkpointTime: Date.now() })
      for (const id of ids) {
        const image = images.get(id)
        if (image && !await assets.getKey([accountId, id])) await assets.put(image)
      }
    } else await drafts.delete([accountId, key])
    for (const ref of previous?.assetKeys ?? []) {
      if (!assetKeys.includes(ref) && !await drafts.index(`assetKeys`).count(ref)) await assets.delete([accountId, ref.slice(ref.indexOf(`/`) + 1)])
    }
    await tx.done
    if (!images) await leases.release(key)
  }

  return {
    put: (draft: ContentDraft, images: ReadonlyMap<string, RecoveryImage> = new Map()) => change(draft, images),
    async remove(draft: ContentDraft) { if (draft.recoveryId) await change(draft, null) },
    async list(kind: ContentKind): Promise<ContentDraft[]> {
      const found: StoredDraft[] = await (await connection).getAllFromIndex(`drafts`, `kind`, [accountId, kind])
      const latest = new Map<string, ContentDraft>()
      for (const row of found.sort((a, b) => a.checkpointTime - b.checkpointTime)) latest.set(row.id, document(row))
      return [...latest.values()]
    },
    async get(id: string) {
      const [row] = await rows(id)
      return row ? document(row) : null
    },
    async open(id: string) {
      const candidates = await rows(id)
      const db = await connection
      for (const candidate of candidates) {
        const key = candidate.recoveryId!
        if (!await leases.acquire(key)) continue
        const current: StoredDraft | undefined = await db.get(`drafts`, [accountId, key])
        if (current) return document(current)
        await leases.release(key)
      }
      if (!candidates.length) return null
      const key = crypto.randomUUID()
      await leases.acquire(key, true)
      const tx = db.transaction(`drafts`, `readwrite`)
      const source: StoredDraft | undefined = await tx.store.get([accountId, candidates[0].recoveryId!])
      const copy = source && { ...source, recoveryId: key, checkpointTime: Date.now() }
      if (copy) await tx.store.put(copy)
      await tx.done
      if (!copy) await leases.release(key)
      return copy ? document(copy) : null
    },
    async asset(id: string): Promise<RecoveryImage | undefined> { return (await connection).get(`assets`, [accountId, id]) },
    async mapping(id: string): Promise<string | undefined> { return (await connection).get(`mappings`, [accountId, id]) },
    async link(id: string, serverId: string) { await (await connection).put(`mappings`, serverId, [accountId, id]) },
    async close() { const db = await connection
      await leases.close()
      db.close() }
  }
}

export type ContentRecovery = ReturnType<typeof createContentRecovery>
