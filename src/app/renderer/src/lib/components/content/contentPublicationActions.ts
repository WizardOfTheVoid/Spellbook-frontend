import { PublicError } from '@spellbook/shared/publicErrors'
import type { ContentApprovedRevision, ContentArticleRecord } from '@spellbook/shared/content/contentArticles'
import { contentTeaserKey } from '@spellbook/shared/content/contentTeaser'
import type { ArticleCommand, ContentDeliveryStatus, ContentRepairTarget, PublicationOperation } from '../../../../../shared/contentDeskBridge'
import type { ContentDraft } from './contentTypes'

export class ContentDestinationError extends PublicError {}

export function createPublicationActions(request: <T>(command: ArticleCommand) => Promise<T>, fromServer: (row: ContentArticleRecord) => ContentDraft) {
  const requests = new Map<string, { input: string, key: string }>()
  function key(article: string, operation: string, input: object) {
    const slot = `${article}:${operation}`
    const serialized = JSON.stringify(input)
    const previous = requests.get(slot)
    if (previous?.input === serialized) return previous.key
    const next = crypto.randomUUID()
    requests.set(slot, { input: serialized, key: next })
    return next
  }
  function prepare(draft: ContentDraft, operation: PublicationOperation) {
    if (!draft.revision || draft.publicationVersion === undefined) throw new PublicError(`Save the article before publishing.`)
    const input = { expectedPublicationVersion: draft.publicationVersion,
      ...(operation !== `unpublish` && { expectedRevision: draft.revision }),
      ...((operation === `publish` || operation === `update`) && { previewKey: contentTeaserKey(draft) }) }
    const command: ArticleCommand = { action: `publication`, operation, id: draft.id, input: { ...input, idempotencyKey: key(draft.id, operation, input) } }
    return { id: draft.id, operation, send: async () => fromServer(await request<ContentArticleRecord>(command)) }
  }
  return {
    prepare,
    apply: (draft: ContentDraft, operation: PublicationOperation) => prepare(draft, operation).send(),
    history: (id: string) => request<ContentApprovedRevision[]>({ action: `history`, id }),
    status: (id: string) => request<ContentDeliveryStatus>({ action: `delivery`, id }),
    async repair(draft: ContentDraft, target: Omit<ContentRepairTarget,`channelId`>, messageLink?: string) {
      const { guildId, action } = target
      const input = { expectedPublicationVersion: draft.publicationVersion!, guildId, action, ...(messageLink && { messageLink }) }
      const slot = `repair-${guildId}`
      await request({ action: `repairDelivery`, id: draft.id, input: { ...input, idempotencyKey: key(draft.id,slot,input) } })
      requests.delete(`${draft.id}:${slot}`)
    },
    async retry(draft: ContentDraft) {
      const input = { expectedPublicationVersion: draft.publicationVersion! }
      await request({ action: `retryDelivery`, id: draft.id, input: { ...input, idempotencyKey: key(draft.id, `retry`, input) } })
      requests.delete(`${draft.id}:retry`)
    },
    async restore(draft: ContentDraft, revision: string) {
      return fromServer(await request<ContentArticleRecord>({ action: `restoreHistory`, id: draft.id, revision, expectedRevision: draft.revision }))
    }
  }
}
export type ContentPublicationActions = ReturnType<typeof createPublicationActions>
export type PreparedPublication = ReturnType<ContentPublicationActions[`prepare`]>
