import { blocksToPlainText } from '@bloklabs/core/view'
import type { OutputData } from '@bloklabs/core'
import { normalizeImageCompareData } from './imageCompare/imageCompareModel'

export function articleStatus(article: { liveRevisionId?: string | null, revision: number, liveWorkingRevision?: number | null }) {
  if (!article.liveRevisionId) return `Draft`
  return article.liveWorkingRevision === article.revision ? `Published` : `Unpublished changes`
}

export function reorderDraftIds(ids: string[], source: string, target: string, after: boolean): string[] {
  if (source === target || !ids.includes(source) || !ids.includes(target)) return [...ids]
  const next = ids.filter(id => id !== source)
  next.splice(next.indexOf(target) + Number(after), 0, source)
  return next
}

export function displayContentVersion(version: string): string {
  return version.trim() ? `V${version.trim().replace(/^v(?=\d)/i, ``).replace(/(\d)v$/i, `$1`)}` : ``
}

export function contentLayers(body: OutputData) {
  const byId = new Map(body.blocks.map(block => [block.id, block]))
  function depthOf(id: string) {
    let depth = 0
    let parent = byId.get(id)?.parent
    const seen = new Set([id])
    while (parent && !seen.has(parent)) { seen.add(parent)
      depth++
      parent = byId.get(parent)?.parent }
    return depth
  }
  return body.blocks.filter(block => block.id).map(block => ({
    id: block.id!, type: block.type, parentId: block.parent ?? null, depth: depthOf(block.id!), level: block.type === `header` ? Number(block.data.level) : 0,
    label: block.type === `imageCompare` ? normalizeImageCompareData(block.data).caption.trim().slice(0, 90) || `Before / After`
      : blocksToPlainText({ blocks: [block] }).trim().slice(0, 90) || (block.type === `image` ? String(block.data.caption || `Image`) : block.type.replaceAll(`_`, ` `))
  }))
}
