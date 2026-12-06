import type { ContentArticleContent } from './contentArticles.js'
import { blocksToHtml, htmlTextContent } from '@bloklabs/core/view'

type ContentBlock = ContentArticleContent[`body`][`blocks`][number]

// Blok renders table cells through their own block references. A bookmark card is a leaf.
function renderedChildren(block: ContentBlock): Set<string> {
  if (block.type === `bookmark`) return new Set()
  if (block.type !== `table`) return new Set(block.content)
  // The table reader repairs merged spans before selecting each cell's blocks.
  const ids = new Set<string>()
  const children = (block.content ?? []).map(id => ({ id, parent: block.id, type: `image`, data: { id } }))
  blocksToHtml({ blocks: [{ ...block, parent: undefined }, ...children] }, { renderers: {
    image(data) {
      ids.add(String(data.id))
      return ``
    }
  } })
  return ids
}

export function visibleContentBlocks(body: ContentArticleContent[`body`]): ContentBlock[] {
  const byId = new Map(body.blocks.filter(block => block.id).map(block => [block.id!, block]))
  const visible = new Set<ContentBlock>()
  const pending = body.blocks.filter(block => !block.parent)
  while (pending.length) {
    const block = pending.pop()!
    if (visible.has(block)) continue
    visible.add(block)
    for (const id of renderedChildren(block)) {
      const child = byId.get(id)
      if (child && child.parent === block.id) pending.push(child)
    }
  }
  return body.blocks.filter(block => visible.has(block))
}

export function contentImageSource(data: ContentBlock[`data`]): unknown {
  const file = data.file as { url?: unknown } | undefined
  return typeof file?.url === `string` ? file.url : data.url
}

export function inspectRenderedContentBody(body: ContentArticleContent[`body`]) {
  const imageUrls: string[] = []
  const media = `\uFFFC`
  function image(url: unknown) {
    if (typeof url !== `string` || !url) return ``
    imageUrls.push(url)
    return media
  }
  // Keep the reader's structural normalization. Only rendered text and media count as a body.
  const html = blocksToHtml(body, { renderers: {
    image: (data, context) => image(contentImageSource(data)) + context.renderChildren(),
    imageCompare(data, context) {
      const sides = [data.before, data.after].map(side => image((side as { url?: unknown } | undefined)?.url))
      return sides.join(``) + context.renderChildren()
    },
    bookmark: () => media,
    embed: (_data, context) => media + context.renderChildren(),
    callout: (_data, context) => context.renderChildren(),
    code: (data, context) => (typeof data.code === `string` && data.code.trim() ? media : ``) + context.renderChildren()
  } })
  return { imageUrls, hasBody: Boolean(htmlTextContent(html).trim()) }
}

