import type { ViewBlockRenderer } from '@bloklabs/core/view'
import { parseContentBookmarkMetadata } from '../contentBookmarks.js'

import { escapeContentHtml as escape } from './contentHtml.js'

export const renderContentBookmark: ViewBlockRenderer = data => {
  const card = parseContentBookmarkMetadata(data)
  if (!card) return ``
  const description = card.description ? `<span class="content-bookmark-description">${escape(card.description)}</span>` : ``
  return `<a class="content-bookmark" data-blok-tool="bookmark" href="${escape(card.url)}" target="_blank" rel="noopener noreferrer"><span class="content-bookmark-copy"><strong>${escape(card.title ?? card.url)}</strong>${description}<small>${escape(card.domain ?? new URL(card.url).hostname)}</small></span></a>`
}
