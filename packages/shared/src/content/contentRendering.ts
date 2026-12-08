import { blocksToHtml, type ViewUrlTransform } from '@bloklabs/core/view'
import type { ContentArticleContent } from './contentArticles.js'
import { contentAssetPrefix, validContentId } from './contentAssets.js'
import { createContentMediaRenderer } from './contentMediaView.js'
import { createImageCompareRenderer } from './imageCompareRenderer.js'
import { renderContentBookmark } from './contentBookmarkView.js'
import { renderContentCode } from './contentCodeView.js'

import { escapeContentHtml } from './contentHtml.js'

export function renderContentArticleBody(content: Pick<ContentArticleContent, `body`>, assetUrlResolver: (id: string) => string | null,
  ownsLocalUrl?: (url: string) => boolean): string {
  const local = new Map<string, string>()
  const transformUrl: ViewUrlTransform = (url, context) => {
    if (context.attr !== `src`) return url
    if (url.startsWith(contentAssetPrefix)) {
      const id = url.slice(contentAssetPrefix.length)
      url = validContentId(id) ? assetUrlResolver(id) ?? `` : ``
    }
    if (!url.startsWith(`blob:`)) return url
    if (!ownsLocalUrl?.(url)) return ``
    // Blok rejects blob sources. Only a URL owned by this desktop session may pass through.
    const placeholder = `https://spellbook-content.invalid/${crypto.randomUUID()}`
    local.set(placeholder, url)
    return placeholder
  }
  let html = blocksToHtml(content.body, { root: true, classes: true, toolAttributes: true, transformUrl, renderers: {
    image: createContentMediaRenderer(`image`, transformUrl), embed: createContentMediaRenderer(`embed`, transformUrl),
    imageCompare: createImageCompareRenderer(transformUrl), bookmark: renderContentBookmark, code: renderContentCode
  } })
  for (const [placeholder, url] of local) html = html.replaceAll(placeholder, () => escapeContentHtml(url))
  return html
}
