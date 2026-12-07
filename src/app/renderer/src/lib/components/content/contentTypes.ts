import type { ContentArticleRecord, ContentArticleContent } from '@spellbook/shared/content/contentArticles'
import type { OutputData } from '@bloklabs/core'

export type ContentKind = `release` | `news`
export type ReleaseDetails = { version: string, estimateType: `day` | `month` | `quarter` | `tba`, estimate: string, releasedOn: string }
export type ContentTeaser = { summaryOverride: string | null, coverMode: `article` | `custom` | `none`, coverAssetId: string | null }
type ServerMetadata = Omit<ContentArticleRecord, keyof ContentArticleContent | `id` | `revision` | `updatedAt` | `createdAt` | `deletedAt`>
export type ContentDraft = Partial<ServerMetadata> & {
  recoveryId?: string
  schemaVersion: 1
  id: string
  accountId: number
  kind: ContentKind
  title: string
  summary: string
  slug: string
  body: OutputData
  coverAssetId: string | null
  coverAlt: string
  coverPosition?: number
  releaseDetails: ReleaseDetails | null
  discordTeaser: ContentTeaser
  revision: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  keepWhenEmpty?: boolean
}
export type ContentDraftPatch = Partial<Pick<ContentDraft, `title` | `summary` | `slug` | `body` | `coverAssetId` | `coverAlt` | `coverPosition` | `releaseDetails` | `discordTeaser`>>
export type ContentAsset = { id: string, accountId: number, name: string, mimeType: string, byteSize: number, blob: Blob, createdAt: string }
export interface ContentDraftRepository {
  shared?: boolean
  checkpoint?(draft: ContentDraft): Promise<void>
  clearCheckpoint?(draft: ContentDraft): Promise<void>
  recoveryList?(kind: ContentKind): Promise<ContentDraft[]>
  getLatest?(accountId: number, id: string): Promise<ContentDraft | null>
  setTrash?(draft: ContentDraft, deleted: boolean): Promise<void>
  list(accountId: number, kind: ContentKind, deleted?: boolean): Promise<ContentDraft[]>
  get(accountId: number, id: string): Promise<ContentDraft | null>
  save(draft: ContentDraft, expectedRevision: number): Promise<ContentDraft>
  holdDraft(accountId: number, id: string): Promise<() => Promise<void>>
  discardEmpty(accountId: number, id: string, expectedRevision: number, now: string): Promise<boolean>
  reorder(accountId: number, kind: ContentKind, ids: string[]): Promise<void>
  putAsset(asset: ContentAsset): Promise<ContentAsset>
  getAsset(accountId: number, id: string): Promise<ContentAsset | null>
  close(): Promise<void>
}
