import { normalizeImageCompareData } from './imageCompareModel.js'
import { blocksToHtml, type ViewBlockRenderer, type ViewUrlTransform } from '@bloklabs/core/view'

import { escapeContentHtml as escapeText } from './contentHtml.js'

export function createImageCompareRenderer(transformUrl: ViewUrlTransform): ViewBlockRenderer {
  return (value, context) => {
    const data = normalizeImageCompareData(value)
    const sides = ([`before`, `after`] as const).map(name => {
      const image = data[name]
      const html = image.url ? blocksToHtml({ blocks: [{ type: `image`, data: { url: image.url, alt: image.alt } }] }, { transformUrl }) : ``
      return `<div data-image-compare-side="${name}">${html}<span class="content-image-compare-label">${escapeText(image.label)}</span></div>`
    }).join(``)
    return `<figure class="content-image-compare-view" data-blok-tool="imageCompare" data-image-compare data-position="${data.position}"><div class="content-image-compare-frame">${sides}</div><figcaption>${escapeText(data.caption)}</figcaption></figure>${context.renderChildren()}`
  }
}

