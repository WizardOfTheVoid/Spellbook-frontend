export type ContentPublicUrlMode = `legacy` | `id`
export type PublicContentKind = `news` | `release`
export type PublicContentArchiveItem = {
  publicId: string
  kind: PublicContentKind
  slug: string
  canonicalPath: string
  urlMode: ContentPublicUrlMode
  title: string
  summary: string
  firstPublishedAt: string
  approvedAt: string
  revisionId: string
  coverAssetId: string | null
  coverAlt: string
  coverPosition: number
  version: string | null
}
export type PublicContentArticle = PublicContentArchiveItem & { bodyHtml: string }
export type PublicContentArchive = { items: PublicContentArchiveItem[], hasNext: boolean }
export type PublicContentSitemapEntry = { canonicalPath: string, approvedAt: string }
