import { PublicError } from '@spellbook/shared/publicErrors'
import { openDB } from 'idb'
import type { ContentDraft, ContentDraftRepository } from './contentTypes'
import { isEmptyContentDraft } from './contentDraftEmptiness'

export class ContentConflictError extends PublicError {
  constructor() { super(`Someone changed this article. Your edits are still here.`)
    this.name = `ContentConflictError` }
}

export function createContentDraftRepository(name = `spellbook-content-drafts`): ContentDraftRepository {
  let connection: ReturnType<typeof openDB> | null = null
  let closed = false
  const lockName = (accountId: number, id: string) => JSON.stringify([`spellbook-content-draft`, name, accountId, id])
  async function database() {
    if (closed) throw new PublicError(`This draft library has closed.`)
    let attempt = connection
    try {
      attempt ??= openDB(name, 2, { upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const drafts = db.createObjectStore(`drafts`, { keyPath: [`accountId`, `id`] })
          drafts.createIndex(`accountKind`, [`accountId`, `kind`])
          db.createObjectStore(`assets`, { keyPath: [`accountId`, `id`] })
        }
        if (oldVersion < 2) db.createObjectStore(`libraryOrder`, { keyPath: [`accountId`, `kind`] })
      } })
      connection = attempt
      return await attempt
    } catch (error) { if (connection === attempt) connection = null
      throw error }
  }
  return {
    async list(accountId, kind, deleted = false) {
      const db = await database()
      const rows: ContentDraft[] = await db.getAllFromIndex(`drafts`, `accountKind`, [accountId, kind])
      const order: { ids: string[] } | undefined = await db.get(`libraryOrder`, [accountId, kind])
      const rank = new Map(order?.ids.map((id, index) => [id, index]))
      return rows.filter(row => Boolean(row.deletedAt) === deleted).sort((a, b) =>
        (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    },
    async get(accountId, id) {
      const db = await database()
      const draft: ContentDraft | undefined = await db.get(`drafts`, [accountId, id])
      if (draft && draft.schemaVersion !== 1) throw new PublicError(`This draft needs a newer version of SpellBook.`)
      return draft ?? null
    },
    async save(draft, expectedRevision) {
      const db = await database()
      const tx = db.transaction(`drafts`, `readwrite`)
      const current: ContentDraft | undefined = await tx.store.get([draft.accountId, draft.id])
      if ((current?.revision ?? 0) !== expectedRevision) {
        tx.abort()
        try { await tx.done } catch {}
        throw new ContentConflictError()
      }
      const saved = structuredClone({ ...draft, revision: expectedRevision + 1 })
      await tx.store.put(saved)
      await tx.done
      return saved
    },
    async holdDraft(accountId, id) {
      const locks = globalThis.navigator?.locks
      if (!locks) return async () => {}
      const acquired = Promise.withResolvers<void>()
      const released = Promise.withResolvers<void>()
      const holding = locks.request(lockName(accountId, id), { mode: `shared` }, async () => {
        acquired.resolve()
        await released.promise
      })
      void holding.catch(acquired.reject)
      await acquired.promise
      return async () => { released.resolve()
        await holding }
    },
    async discardEmpty(accountId, id, expectedRevision, now) {
      const locks = globalThis.navigator?.locks
      if (!locks) return false
      return await locks.request(lockName(accountId, id), { ifAvailable: true }, async lock => {
        if (!lock) return false
        const db = await database()
        const tx = db.transaction(`drafts`, `readwrite`)
        const draft: ContentDraft | undefined = await tx.store.get([accountId, id])
        const discard = draft && draft.revision === expectedRevision && isEmptyContentDraft(draft)
        if (discard) await tx.store.put({ ...draft, revision: expectedRevision + 1, deletedAt: now, updatedAt: now })
        await tx.done
        return Boolean(discard)
      })
    },
    async putAsset(asset) { const db = await database()
      await db.put(`assets`, asset)
      return asset },
    async reorder(accountId, kind, ids) {
      const db = await database()
      const tx = db.transaction([`drafts`, `libraryOrder`], `readwrite`)
      const rows: ContentDraft[] = await tx.objectStore(`drafts`).index(`accountKind`).getAll([accountId, kind])
      const active = rows.filter(row => !row.deletedAt).map(row => row.id)
      if (new Set(ids).size !== ids.length || ids.some(id => !active.includes(id))) {
        tx.abort()
        try { await tx.done } catch {}
        throw new PublicError(`The draft list changed. Try arranging it again.`)
      }
      await tx.objectStore(`libraryOrder`).put({ accountId, kind, ids: [...ids, ...active.filter(id => !ids.includes(id))] })
      await tx.done
    },
    async getAsset(accountId, id) { const db = await database()
      return await db.get(`assets`, [accountId, id]) ?? null },
    async close() { closed = true
      const pending = connection
      connection = null
      if (pending) { try { (await pending).close() } catch {} } }
  }
}
