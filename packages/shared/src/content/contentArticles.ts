import type { OutputData } from '@bloklabs/core'

export type ContentKind = `release` | `news`
export type ContentArticleContent = {
  kind: ContentKind
  title: string
  summary: string
  slug: string
  body: OutputData
  coverAssetId: string | null
  coverAlt: string
  coverPosition: number
  releaseDetails: { version: string, estimateType: `day` | `month` | `quarter` | `tba`, estimate: string, releasedOn: string } | null
  discordTeaser: { summaryOverride: string | null, coverMode: `article` | `custom` | `none`, coverAssetId: string | null }
}

export type ContentArticleRecord = ContentArticleContent & {
  id: string
  publicId?: string
  revision: number
  publicationVersion: number
  publicSlug: string | null
  liveRevisionId: string | null
  liveWorkingRevision: number | null
  sortOrder: number
  createdBy: number | null
  updatedBy: number | null
  approvedBy: number | null
  createdAt: string
  updatedAt: string
  approvedAt: string | null
  firstPublishedAt: string | null
  deletedAt: string | null
}

export type ContentApprovedRevision = {
  id: string
  articleId: string
  workingRevision: number
  publicationVersion: number
  approvedBy: number
  approvedAt: string
  content: ContentArticleContent
}

export type ContentAssetMetadata = {
  id: string
  name: string
  mimeType: string
  byteSize: number
  sha256: string
  width: number
  height: number
  storageKey: string
}
export type ContentAssetRecord = ContentAssetMetadata & { createdBy: number, createdAt: string }

