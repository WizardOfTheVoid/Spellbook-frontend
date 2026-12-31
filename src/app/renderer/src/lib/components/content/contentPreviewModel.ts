import { formatContentTeaser } from '@spellbook/shared/content/contentTeaser'
import { spellbookDownloadUrl } from '@spellbook/shared/appLinks'
import type { ContentDraft } from './contentTypes'
import type { ContentAssetSession } from './contentAssets'
import { renderContentArticleBody } from '@spellbook/shared/content/contentRendering.js'

type PreviewArticle = Pick<ContentDraft, `kind` | `title` | `summary` | `body` | `coverAssetId` | `coverAlt` | `coverPosition` | `discordTeaser`>
export { contentTeaserText } from '@spellbook/shared/content/contentTeaser'

export async function createContentPreview(draft: PreviewArticle, assets: Pick<ContentAssetSession, `hydrate` | `resolve` | `ownsUrl`>) {
  const body = await assets.hydrate(draft.body)
  const coverUrl = draft.coverAssetId ? await assets.resolve(draft.coverAssetId) : null
  const teaser = formatContentTeaser(draft)
  const bodyHtml = renderContentArticleBody({ body }, () => null, url => assets.ownsUrl(url))
  return {
    website: { title: draft.title, summary: draft.summary, coverUrl, coverAlt: draft.coverAlt, coverPosition: draft.coverPosition ?? 50, bodyHtml,
      downloadUrl: draft.kind === `release` ? spellbookDownloadUrl : null },
    discord: { title: teaser.title, summary: teaser.description, imageUrl: teaser.imageId ? await assets.resolve(teaser.imageId) : null, linkEnabled: false as const }
  }
}
export type ContentPreviewModel = Awaited<ReturnType<typeof createContentPreview>>
