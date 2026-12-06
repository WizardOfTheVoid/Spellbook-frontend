import { matchEmbedService } from '@bloklabs/core/tools'
import { validateContentRichText, safeContentHref } from './contentInline.js'
import { contentImageSource, inspectRenderedContentBody, visibleContentBlocks } from './contentBlockVisibility.js'
import type { ContentArticleContent } from './contentArticles.js'
import { contentAssetIds, contentAssetPrefix, validContentId } from './contentAssets.js'
import { parseContentBookmarkUrl } from '../contentBookmarks.js'

const tools = new Set([`paragraph`, `header`, `list`, `quote`, `image`, `imageCompare`, `table`, `callout`,
  `divider`, `column_list`, `column`, `embed`, `toggle`, `code`, `bookmark`])
const richTextTools = new Set([`paragraph`, `header`, `list`, `quote`, `toggle`])
const invalid = (message = `Check the article content and try again.`): never => { throw new TypeError(message) }
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === `object` && !Array.isArray(value) ? value as Record<string, unknown> : invalid()
const text = (value: unknown, max: number): string => typeof value === `string` && value.length <= max ? value : invalid()
const asset = (value: unknown) => value === null || validContentId(value) ? value : invalid()
const percentage = (value: unknown) => typeof value === `number` && Number.isFinite(value) && value >= 0 && value <= 100 ? value : invalid()
const identifier = (value: unknown) => validContentId(value) ? value : invalid()

function checkJson(value: unknown, visit: (key: string, child: unknown) => void) {
  let count = 0
  function walk(node: unknown, depth: number) {
    if (++count > 50_000 || depth > 30) invalid()
    if (node === null || typeof node === `string` || typeof node === `boolean` || typeof node === `number` && Number.isFinite(node)) return
    if (!node || typeof node !== `object`) invalid()
    for (const [key, child] of Object.entries(node as object)) {
      if ([`__proto__`, `constructor`, `prototype`].includes(key)) invalid()
      visit(key, child)
      walk(child, depth + 1)
    }
  }
  walk(value, 0)
}

function checkBody(input: unknown): ContentArticleContent[`body`] {
  const body = record(input)
  if (!Array.isArray(body.blocks) || body.blocks.length > 2000) return invalid()
  checkJson(body, (key, child) => {
    if (typeof child === `string` && [`url`, `src`].includes(key) && /^(?:blob|data|file|javascript):/i.test(child.trim())) invalid()
  })
  if (new TextEncoder().encode(JSON.stringify(body)).length > 2 * 1024 * 1024) invalid()
  const copy = structuredClone({ ...body, blocks: body.blocks })
  const blocks = copy.blocks.map(record)
  const ids = new Map<string, Record<string, unknown>>()
  for (const entry of blocks) {
    const block = record(entry)
    if (typeof block.type !== `string` || !tools.has(block.type)) invalid()
    const data = record(block.data)
    if (block.id !== undefined) {
      const id = identifier(block.id)
      if (ids.has(id)) invalid()
      ids.set(id, block)
    }
    if (block.parent !== undefined) identifier(block.parent)
    if (block.content !== undefined && (!Array.isArray(block.content) || !block.content.every(validContentId)
      || new Set(block.content).size !== block.content.length)) invalid()
    if ((block.parent !== undefined || block.content !== undefined) && !block.id) invalid()
    if (data.text !== undefined && typeof data.text !== `string` && !Array.isArray(data.text) || data.code !== undefined && typeof data.code !== `string`) invalid()
    if (block.type === `imageCompare`) {
      for (const side of [data.before, data.after]) if (side !== undefined) {
        const image = record(side)
        if (image.url !== undefined) text(image.url, 2048)
        if (image.alt !== undefined) text(image.alt, 10_000)
        if (image.label !== undefined) text(image.label, 1000)
      }
      if (data.position !== undefined) percentage(data.position)
    }
  }
  for (const block of blocks) {
    if (block.parentId === undefined) continue
    const parent = identifier(block.parentId)
    const ancestor = ids.get(parent)
    if (!ancestor || !block.id || block.parent !== undefined && block.parent !== parent) return invalid()
    block.parent = parent
    delete block.parentId
    const children = ancestor.content as string[] | undefined
    if (!children?.includes(block.id as string)) ancestor.content = [...children ?? [], block.id]
  }
  for (const block of blocks) {
    if (block.type !== `table`) continue
    const { content } = record(block.data)
    if (content === undefined) continue
    if (!Array.isArray(content)) return invalid()
    const children = new Set(Array.isArray(block.content) ? block.content : [])
    for (const row of content) {
      if (!Array.isArray(row)) return invalid()
      for (const cell of row) {
        if (typeof cell === `string`) continue
        const refs = record(cell).blocks
        if (!Array.isArray(refs) || refs.some(id => !children.has(id))) invalid()
      }
    }
  }
  for (const [id, block] of ids) {
    for (const child of block.content as string[] ?? []) if (ids.get(child)?.parent !== id) invalid()
    let parent = block.parent as string | undefined
    let child = id
    let depth = 0
    while (parent) {
      const ancestor = ids.get(parent)
      if (++depth > 30 || !Array.isArray(ancestor?.content) || !ancestor.content.includes(child)) invalid()
      child = parent
      parent = ancestor!.parent as string | undefined
    }
  }
  return copy as ContentArticleContent[`body`]
}

export function parseContentDraft(value: unknown): ContentArticleContent {
  const source = record(value)
  const { kind } = source
  if (kind !== `news` && kind !== `release`) return invalid()
  const teaser = record(source.discordTeaser)
  const { coverMode } = teaser
  if (coverMode !== `none` && coverMode !== `article` && coverMode !== `custom`) return invalid()
  let releaseDetails: ContentArticleContent[`releaseDetails`] = null
  if (source.releaseDetails !== null && source.releaseDetails !== undefined) {
    const release = record(source.releaseDetails)
    const { estimateType } = release
    if (estimateType !== `day` && estimateType !== `month` && estimateType !== `quarter` && estimateType !== `tba`) return invalid()
    releaseDetails = { version: text(release.version, 128), estimateType, estimate: text(release.estimate, 128), releasedOn: text(release.releasedOn, 64) }
  }
  const article = { kind, title: text(source.title, 500), summary: text(source.summary, 10_000), slug: text(source.slug, 200),
    body: checkBody(source.body), coverAssetId: asset(source.coverAssetId), coverAlt: text(source.coverAlt, 1000),
    coverPosition: percentage(source.coverPosition === undefined ? 50 : source.coverPosition), releaseDetails,
    discordTeaser: { summaryOverride: teaser.summaryOverride === null ? null : text(teaser.summaryOverride, 10_000), coverMode, coverAssetId: asset(teaser.coverAssetId) } } satisfies ContentArticleContent
  if (contentAssetIds(article).length > 32) invalid(`An article can have up to 32 images.`)
  return article
}

const savedImage = (url: unknown) => typeof url === `string` && url.startsWith(contentAssetPrefix) && validContentId(url.slice(contentAssetPrefix.length))

function validateLegacyList(items: unknown): void {
  if (!Array.isArray(items)) return invalid()
  for (const item of items) {
    if (typeof item === `string` || Array.isArray(item)) validateContentRichText(item)
    else {
      const entry = record(item)
      const content = entry.content ?? entry.text
      if (content !== undefined) validateContentRichText(content)
      if (entry.items !== undefined) validateLegacyList(entry.items)
    }
  }
}

function validatePublicationBlocks(body: ContentArticleContent[`body`]) {
  const visible = visibleContentBlocks(body)
  if (visible.length !== body.blocks.length) invalid(`Move the hidden blocks into the article before publishing.`)
  for (const { type, data } of visible) {
    if (richTextTools.has(type) && data.text !== undefined) validateContentRichText(data.text)
    if (type === `quote` && data.caption !== undefined) validateContentRichText(data.caption)
    if (type === `callout`) {
      if (data.title !== undefined) validateContentRichText(data.title)
      if (data.body !== undefined) {
        const children = checkBody(data.body)
        validatePublicationBlocks(children)
        data.body = children
      }
    }
    if (type === `list` && data.items !== undefined) validateLegacyList(data.items)
    if (type === `table` && Array.isArray(data.content)) {
      for (const row of data.content) for (const cell of row) {
        const value = typeof cell === `string` ? cell : cell.text
        if (value !== undefined) validateContentRichText(value)
      }
    }
    if (type === `bookmark`) {
      if (!parseContentBookmarkUrl(data.url)) invalid(`Check the bookmark link.`)
      delete data.inputUrl
      delete data.editUrl
    }
    if (type === `image`) {
      const source = contentImageSource(data)
      if (!savedImage(source) || data.url !== undefined && data.url !== source
        || Array.isArray(data.variants) && data.variants.some(variant => variant?.url !== source)) invalid(`Choose an article image.`)
    }
    if (type === `imageCompare` && ![data.before, data.after].every(side => savedImage((side as { url?: unknown } | undefined)?.url))) invalid(`Choose both comparison images.`)
    if (type === `embed`) {
      const match = typeof data.source === `string` && parseContentBookmarkUrl(data.source) ? matchEmbedService(data.source) : null
      if (!match || data.service !== match.service || data.embed !== match.embedUrl || data.kind !== undefined && data.kind !== match.kind) invalid(`Check the embedded link.`)
    }
    checkJson(data, (key, child) => {
      if (typeof child !== `string`) return
      if (key === `href` && !safeContentHref(child)) invalid(`Check the article links.`)
      if ([`url`, `src`, `source`, `embed`, `image`, `favicon`].includes(key) && child && !savedImage(child) && !parseContentBookmarkUrl(child)) invalid(`Check the article links.`)
    })
  }
}

export function parseContentPublication(value: unknown): ContentArticleContent {
  const article = parseContentDraft(value)
  if (!article.title.trim() || article.title.trim().length > 256) invalid(`Enter an article title of up to 256 characters.`)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) invalid(`Enter a web address using lowercase letters, numbers and hyphens.`)
  const teaser = article.discordTeaser
  if (teaser.coverMode === `custom` && !teaser.coverAssetId) invalid(`Choose a teaser image.`)
  if ((teaser.summaryOverride ?? article.summary).trim().length > 4096 || teaser.summaryOverride !== null && !teaser.summaryOverride.trim()) invalid(`Check the teaser description before publishing.`)
  validatePublicationBlocks(article.body)
  if (!inspectRenderedContentBody(article.body).hasBody) invalid(`Add text or media to the article.`)
  return article
}

