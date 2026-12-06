import type { ContentArticleContent, ContentKind } from '@spellbook/shared/content/contentArticles'
import type { CoreCallResult } from '../main/types'

export type PublicationOperation = `publish` | `update` | `unpublish` | `trash`
export type PublicationInput = { expectedPublicationVersion: number, idempotencyKey: string, expectedRevision?: number, previewKey?: string }
export type ContentRepairTarget = { guildId: string, channelId: string, guildName?: string | null, action: `reannounce` | `locate` | `useOriginal` | `recheck` }
export type ContentDeliveryStatus = { pending: number, delivered: number, failed: number, attention: number, retryable?: number, repairs?: ContentRepairTarget[] }

export type ArticleCommand =
  | { action: `capabilities` }
  | { action: `list`, kind: ContentKind, deleted: boolean }
  | { action: `get`, id: string }
  | { action: `publication`, operation: PublicationOperation, id: string, input: PublicationInput }
  | { action: `repairDelivery`, id: string, input: PublicationInput & Omit<ContentRepairTarget,`channelId`> & { messageLink?: string } }
  | { action: `retryDelivery`, id: string, input: PublicationInput }
  | { action: `delivery` | `history`, id: string }
  | { action: `restoreHistory`, id: string, revision: string, expectedRevision: number }
  | { action: `create`, id: string, content: ContentArticleContent }
  | { action: `save`, id: string, content: ContentArticleContent, expectedRevision: number }
  | { action: `trash`, id: string, deleted: boolean, expectedRevision: number }
  | { action: `order`, kind: ContentKind, ids: string[] }

export type AssetCommand = { action: `upload`, name: string, mimeType: string, bytes: ArrayBuffer } | { action: `file` | `metadata`, id: string }
export interface ContentDeskBridge {
  article(accountId: number, command: ArticleCommand): Promise<CoreCallResult>
  asset(accountId: number, command: AssetCommand): Promise<CoreCallResult>
}
