import { blocksToPlainText } from '@bloklabs/core/view'
import type { ContentArticleContent } from './contentArticles.js'

type TeaserSource = Pick<ContentArticleContent, `title` | `summary` | `body` | `coverAssetId` | `discordTeaser`>

export function contentPublicSlug(article: { title: string, slug: string, publicSlug?: string | null, id?: string }) {
  return article.slug || article.publicSlug || article.title.normalize(`NFKD`).replace(/\p{Mark}/gu, ``).toLowerCase()
    .replace(/[^a-z0-9]+/gu, `-`).slice(0, 200).replace(/^-|-$/gu, ``) || `article-${article.id?.toLowerCase().replace(/[^a-z0-9]+/gu, `-`).replace(/^-|-$/gu, ``) || `news`}`
}

export function contentTeaserText(article: Pick<TeaserSource, `summary` | `body` | `discordTeaser`>) {
  return article.discordTeaser.summaryOverride ?? (article.summary.trim() || blocksToPlainText(article.body).slice(0, 280))
}

export function formatContentTeaser(article: TeaserSource) {
  const { coverMode, coverAssetId } = article.discordTeaser
  return { title: article.title.trim(), description: contentTeaserText(article).trim(),
    imageId: coverMode === `article` ? article.coverAssetId : coverMode === `custom` ? coverAssetId : null }
}

export function contentTeaserKey(article: TeaserSource & Parameters<typeof contentPublicSlug>[0]) {
  const { title, description, imageId } = formatContentTeaser(article)
  return JSON.stringify([title, description, imageId, contentPublicSlug(article)])
}
