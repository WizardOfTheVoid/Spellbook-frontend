import type { ContentArticleContent } from './contentArticles.js'
import { inspectRenderedContentBody } from './contentBlockVisibility.js'

export const contentAssetPrefix = `spellbook-asset:`
export const validContentId = (id: unknown): id is string => typeof id === `string` && /^[a-zA-Z0-9_-]{1,128}$/.test(id)

function visitBodyAssets(value: unknown, visit: (id: string) => string) {
  if (!value || typeof value !== `object`) return
  const record = value as Record<string, unknown>
  for (const [key, child] of Object.entries(record)) {
    if ((key === `url` || key === `src`) && typeof child === `string` && child.startsWith(contentAssetPrefix)) {
      const id = child.slice(contentAssetPrefix.length)
      if (!validContentId(id)) throw new TypeError(`This article contains an invalid image reference.`)
      const mapped = visit(id)
      if (id !== mapped) record[key] = `${contentAssetPrefix}${mapped}`
    } else visitBodyAssets(child, visit)
  }
}

export function contentAssetIds(article: ContentArticleContent): string[] {
  const ids = new Set<string>()
  if (article.coverAssetId) ids.add(article.coverAssetId)
  if (article.discordTeaser.coverAssetId) ids.add(article.discordTeaser.coverAssetId)
  visitBodyAssets(article.body, id => { ids.add(id)
    return id })
  return [...ids]
}

export function publishedContentAssetIds(article: ContentArticleContent): Set<string> {
  const ids = new Set<string>()
  if (article.coverAssetId) ids.add(article.coverAssetId)
  const teaser = article.discordTeaser
  if (teaser.coverMode === `custom` && teaser.coverAssetId) ids.add(teaser.coverAssetId)
  for (const url of inspectRenderedContentBody(article.body).imageUrls) {
    if (url.startsWith(contentAssetPrefix)) ids.add(url.slice(contentAssetPrefix.length))
  }
  return ids
}

export function remapContentAssets(article: ContentArticleContent, replacements: ReadonlyMap<string, string>): ContentArticleContent {
  const copy = structuredClone(article)
  function mapped(id: string) {
    const result = replacements.get(id)
    if (!validContentId(result)) throw new TypeError(`An article image still needs to be uploaded.`)
    return result
  }
  if (copy.coverAssetId) copy.coverAssetId = mapped(copy.coverAssetId)
  if (copy.discordTeaser.coverAssetId) copy.discordTeaser.coverAssetId = mapped(copy.discordTeaser.coverAssetId)
  visitBodyAssets(copy.body, mapped)
  return copy
}

