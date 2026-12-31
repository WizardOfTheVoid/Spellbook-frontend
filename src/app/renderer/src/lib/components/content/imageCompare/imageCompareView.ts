import type { ImageCompareData } from './imageCompareModel'
export { mountImageCompare, enhanceImageComparisons } from '@spellbook/shared/content/imageCompareController.js'

export function createImageCompareFigure(data: ImageCompareData): HTMLElement {
  const figure = document.createElement(`figure`)
  figure.className = `content-image-compare-view`
  figure.dataset.imageCompare = ``
  figure.dataset.position = String(data.position)
  const frame = document.createElement(`div`)
  frame.className = `content-image-compare-frame`
  for (const name of [`before`, `after`] as const) {
    const side = document.createElement(`div`)
    side.dataset.imageCompareSide = name
    const image = data[name]
    if (image.url) {
      const img = document.createElement(`img`)
      img.src = image.url
      img.alt = image.alt
      img.draggable = false
      side.append(img)
    }
    const label = document.createElement(`span`)
    label.className = `content-image-compare-label`
    label.textContent = image.label
    side.append(label)
    frame.append(side)
  }
  const caption = document.createElement(`figcaption`)
  caption.textContent = data.caption
  figure.append(frame, caption)
  return figure
}
