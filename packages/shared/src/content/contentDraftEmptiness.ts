import type { OutputData } from '@bloklabs/core'
import type { ContentArticleContent } from './contentArticles.js'

const blankText = /^(?:\s|&nbsp;|&#160;|<br\s*\/?>)*$/i
const isBlank = (value: unknown) => typeof value === `string` && !value.trim()

function isEmptyBody(body: OutputData, kind: ContentArticleContent[`kind`]) {
  if (!Array.isArray(body?.blocks) || !isBlank(body.title ?? ``) || body.icon) return false
  const headings: string[] = []
  for (const block of body.blocks) {
    if (!block?.data || block.parent || block.content?.length || block.indent || Object.keys(block.tunes ?? {}).length) return false
    const { text, level, ...otherData } = block.data
    if (typeof text !== `string` || Object.keys(otherData).length) return false
    if (block.type === `paragraph` && level === undefined && blankText.test(text)) continue
    if (kind !== `release` || block.type !== `header` || level !== 2) return false
    headings.push(text)
  }
  return headings.length === 0 || (headings.length === 2 && headings[0] === `Features` && headings[1] === `Changelog`)
}

export function isEmptyArticleContent(draft: Omit<ContentArticleContent, `coverPosition`> & { coverPosition?: number }) {
  const { title, summary, slug, coverAssetId, coverAlt, coverPosition, releaseDetails, discordTeaser, body, kind } = draft
  if (!discordTeaser) return false
  if (![title, summary, slug, coverAlt].every(isBlank) || coverAssetId || (coverPosition ?? 50) !== 50) return false
  if (releaseDetails && (![releaseDetails.version, releaseDetails.estimate, releaseDetails.releasedOn].every(isBlank) || releaseDetails.estimateType !== `tba`)) return false
  if (discordTeaser.summaryOverride !== null || discordTeaser.coverMode !== `article` || discordTeaser.coverAssetId) return false
  return isEmptyBody(body, kind)
}
