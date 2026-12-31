import { blocksToHtml, type ViewBlockRenderer, type ViewUrlTransform } from '@bloklabs/core/view'
import { contentImageSource } from './contentBlockVisibility.js'

export function createContentMediaRenderer(type: `image` | `embed`, transformUrl: ViewUrlTransform): ViewBlockRenderer {
  return (data, context) => {
    const requestedWidth = type === `image` ? data.width : data.widthPercent
    const width = typeof requestedWidth === `number` && Number.isFinite(requestedWidth) ? Math.min(100, Math.max(10, requestedWidth)) : 100
    const margin = data.alignment === `left` ? `0 auto` : data.alignment === `right` ? `auto 0` : `auto`
    const dimensions = [data.width, data.height]
    const ratio = type === `embed` && dimensions.every(value => typeof value === `number` && Number.isFinite(value) && value > 0) ? dimensions.join(` / `) : `16 / 9`
    const media = type === `image` ? { ...data, url: contentImageSource(data) } : data
    const html = blocksToHtml({ blocks: [{ type, data: media }] }, { toolAttributes: true, transformUrl })
    return `<div class="content-article-${type}" style="width:${width}%;margin-inline:${margin};--content-embed-ratio:${ratio}">${html}</div>${context.renderChildren()}`
  }
}
