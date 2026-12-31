import { PublicError } from '@spellbook/shared/publicErrors'
import { contentAssetIds, remapContentAssets } from '@spellbook/shared/content/contentAssets'
import type { ContentPublicUrlMode } from '@spellbook/shared/content/contentPublic'
import { parseContentDraft } from '@spellbook/shared/content/contentValidation'
import type { ContentArticleRecord, ContentAssetRecord } from '@spellbook/shared/content/contentArticles'
import type { ArticleCommand, ContentDeskBridge } from '../../../../../shared/contentDeskBridge'
import { unwrap, ApiResultError } from '../../utils/apiResult'
import { ContentConflictError } from './contentDraftRepository'
import { createPublicationActions, ContentDestinationError, type ContentPublicationActions } from './contentPublicationActions'
import { extractEnvelope, getCoreErrorMessage } from '../../core'
import { isEmptyContentDraft } from './contentDraftEmptiness'
import type { ContentRecovery, RecoveryImage } from './contentRecovery'
import type { ContentDraft, ContentDraftRepository } from './contentTypes'

export class ContentSlugError extends PublicError {}
export class UnsupportedContentProtocol extends PublicError {}

type Capabilities = { protocolVersion: 1, serverDrafts: true, publicUrlMode?: ContentPublicUrlMode, siteOrigin?: string }
export async function contentProtocol(bridge: ContentDeskBridge | undefined, accountId: number) {
  if (!bridge) return null
  const result = await bridge.article(accountId, { action: `capabilities` })
  if (result.status === 404) return null
  const capabilities = await unwrap<Capabilities>(result, `Could not open the article library. Try again.`)
  if (capabilities?.serverDrafts !== true || capabilities.protocolVersion !== 1) throw new UnsupportedContentProtocol(`Update SpellBook to open this article library.`)
  return { ...capabilities, publicUrlMode: capabilities.publicUrlMode === `id` ? `id` as const : `legacy` as const }
}

function comparable(value: unknown) {
  return JSON.stringify(value, (_key, child) => child && typeof child === `object` && !Array.isArray(child)
    ? Object.fromEntries(Object.keys(child).sort().map(key => [key, child[key]])) : child)
}

const unavailable = (error: unknown) => error instanceof ApiResultError && (error.status === 0 || error.status >= 500)

export function createContentServerRepository(bridge: ContentDeskBridge, accountId: number, recovery: ContentRecovery, onDenied = () => {}) {
  let closed = false
  const images = new Map<string, RecoveryImage>()
  const verified = new Set<string>()
  const check = (id = accountId) => { if (closed || id !== accountId) throw new PublicError(`This editor has closed.`) }
  async function request<T>(send: () => ReturnType<ContentDeskBridge[`article`]>) {
    check()
    const result = await send()
    check()
    if (!result.ok && [401, 403].includes(result.status)) { closed = true
      onDenied() }
    if (!result.ok && extractEnvelope(result)?.error?.code === `NO_CONTENT_DESTINATIONS`) {
      throw new ContentDestinationError(getCoreErrorMessage(result, `Choose an updates channel in your team's Discord settings.`))
    }
    if (result.status === 409) {
      const code = extractEnvelope(result)?.error?.code
      if (code === `CONTENT_CHANGED`) throw new ContentConflictError()
      if (code === `CONTENT_SLUG_TAKEN`) throw new ContentSlugError(getCoreErrorMessage(result, `This address is already used. Choose another URL name in Article details.`))
    }
    if (result.status === 0 || result.status >= 500) throw new ApiResultError(getCoreErrorMessage(result, `Could not reach the article library. Try again.`), result.status, extractEnvelope(result)?.error?.code ?? undefined)
    return unwrap<T>(result, `Could not complete the article request. Try again.`)
  }
  const article = <T>(cmd: ArticleCommand) => request<T>(() => bridge.article(accountId, cmd))
  function fromServer(row: ContentArticleRecord): ContentDraft { return { ...row, schemaVersion: 1, accountId } }
  async function latest(owner: number, id: string) {
    check(owner)
    try { return fromServer(await article<ContentArticleRecord>({ action: `get`, id })) }
    catch (error) { if (error instanceof ApiResultError && error.status === 404) return null
      throw error }
  }

  async function upload(asset: RecoveryImage) {
    check(asset.accountId)
    const knownId = asset.serverId ?? await recovery.mapping(asset.id)
    check()
    if (knownId) {
      const id = knownId
      if (verified.has(id)) return { ...asset, id }
      try {
        await request(() => bridge.asset(accountId, { action: `metadata`, id }))
        const saved = { ...asset, id, serverId: id }
        verified.add(id)
        images.set(id, saved)
        return saved
      } catch (error) {
        if (!(error instanceof ApiResultError) || error.status !== 404) throw error
      }
    }
    const bytes = await asset.blob.arrayBuffer()
    const meta = await request<ContentAssetRecord>(() => bridge.asset(accountId, { action: `upload`, name: asset.name, mimeType: asset.mimeType, bytes }))
    const saved = { ...asset, id: meta.id, serverId: meta.id }
    verified.add(meta.id)
    images.set(asset.id, { ...asset, serverId: meta.id })
    images.set(meta.id, saved)
    if (asset.id !== meta.id) await recovery.link(asset.id, meta.id)
    check()
    return saved
  }

  async function mappedContent(draft: ContentDraft) {
    const content = parseContentDraft(draft)
    const replacements = new Map<string, string>()
    for (const id of contentAssetIds(content)) {
      const local = images.get(id) ?? await recovery.asset(id)
      replacements.set(id, local ? (await upload(local)).id : await recovery.mapping(id) ?? id)
    }
    return remapContentAssets(content, replacements)
  }

  const repository = {
    shared: true,
    publication: createPublicationActions(article, fromServer),
    checkpoint: (draft: ContentDraft) => recovery.put(draft, images),
    clearCheckpoint: (draft: ContentDraft) => recovery.remove(draft),
    recoveryList: (kind) => recovery.list(kind),
    async list(owner, kind, deleted = false) {
      check(owner)
      const rows = await article<ContentArticleRecord[]>({ action: `list`, kind, deleted })
      const pending = deleted ? [] : await recovery.list(kind)
      const items = rows.map(fromServer)
      for (const draft of pending) {
        const index = items.findIndex(item => item.id === draft.id)
        if (index < 0) items.unshift(draft)
        else items[index] = draft
      }
      check()
      return items
    },
    async get(owner, id) {
      check(owner)
      const pending = await recovery.open(id)
      check()
      return pending ?? latest(owner, id)
    },
    getLatest: latest,
    async save(draft, expectedRevision) {
      check(draft.accountId)
      if (!expectedRevision && isEmptyContentDraft(draft)) return draft
      const content = await mappedContent(draft)
      try {
        const row = await article<ContentArticleRecord>(expectedRevision
          ? { action: `save`, id: draft.id, expectedRevision, content }
          : { action: `create`, id: draft.id, content })
        return fromServer(row)
      } catch (error) {
        if (expectedRevision || !(error instanceof ContentConflictError)) throw error
        const row = await latest(accountId, draft.id)
        if (row?.revision === 1 && !row.deletedAt && row.createdBy === accountId && comparable(parseContentDraft(row)) === comparable(content)) return row
        throw error
      }
    },
    async setTrash(draft, deleted) {
      check(draft.accountId)
      await article({ action: `trash`, id: draft.id, deleted, expectedRevision: draft.revision })
    },
    async holdDraft(owner) { check(owner)
      return async () => {} },
    async discardEmpty() { return false },
    async reorder(owner, kind, ids) { check(owner)
      await article({ action: `order`, kind, ids }) },
    async putAsset(asset) {
      check(asset.accountId)
      images.set(asset.id, asset)
      try { return await upload(asset) }
      catch (error) { if (unavailable(error)) return asset
        throw error }
    },
    async getAsset(owner, id) {
      check(owner)
      const inSession = images.get(id)
      if (inSession) return inSession
      const cached = await recovery.asset(id)
      check()
      if (cached && cached.serverId !== id) return cached
      try {
        const meta = await request<ContentAssetRecord>(() => bridge.asset(accountId, { action: `metadata`, id }))
        const bytes = await request<ArrayBuffer>(() => bridge.asset(accountId, { action: `file`, id }))
        const asset = { id, accountId, serverId: id, name: meta.name, mimeType: meta.mimeType, createdAt: meta.createdAt,
          byteSize: meta.byteSize, blob: new Blob([bytes], { type: meta.mimeType }) }
        check()
        images.set(id, asset)
        verified.add(id)
        return asset
      } catch (error) { if (cached && unavailable(error)) return cached
        throw error }
    },
    async close() { closed = true
      images.clear()
      await recovery.close() },
    invalidate() { closed = true }
  } satisfies ContentDraftRepository & {
    publication: ContentPublicationActions
    invalidate(): void
  }
  return repository
}

export type ContentServerRepository = ReturnType<typeof createContentServerRepository>
