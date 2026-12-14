import { normalizeImageComparePosition } from './imageCompareModel.js'

type CompareController = { setPosition(position: number): void, destroy(): void }
const controllers = new WeakMap<HTMLElement, CompareController>()

export function enhanceImageComparisons(root: HTMLElement): () => void {
  const figures = [...root.querySelectorAll<HTMLElement>(`[data-image-compare]`)]
  if (root.matches(`[data-image-compare]`)) figures.unshift(root)
  const mounted = figures.map(figure => controllers.get(figure) ?? mountImageCompare(figure, { position: Number(figure.dataset.position ?? 50) }))
  return () => mounted.forEach(controller => controller.destroy())
}

export function mountImageCompare(root: HTMLElement, options: { position: number, onInput?: (position: number) => void, onCommit?: (position: number) => void }): CompareController {
  controllers.get(root)?.destroy()
  const events = new AbortController()
  const frame = root.querySelector<HTMLElement>(`.content-image-compare-frame`)!
  const images = [...frame.querySelectorAll<HTMLImageElement>(`[data-image-compare-side] img`)]
  let position = normalizeImageComparePosition(options.position)
  let committed = position
  let range: HTMLInputElement | null = null
  let divider: HTMLElement | null = null
  const listen = { signal: events.signal }
  function setPosition(value: number) {
    position = normalizeImageComparePosition(value)
    frame.style.setProperty(`--image-compare-position`, `${position}%`)
    if (range) {
      range.value = String(position)
      range.setAttribute(`aria-valuetext`, `${position}% before`)
    }
  }
  function refresh() {
    const ready = images.length === 2 && images.every(image => image.complete && image.naturalWidth > 0)
    frame.classList.toggle(`is-interactive`, ready)
    frame.classList.toggle(`is-loading`, images.length > 0 && images.every(image => !image.complete))
    frame.setAttribute(`aria-busy`, String(images.some(image => !image.complete)))
    for (const image of images) {
      const failed = image.complete && image.naturalWidth === 0
      image.hidden = failed
      const side = image.closest<HTMLElement>(`[data-image-compare-side]`)!
      let fallback = side.querySelector<HTMLElement>(`[data-image-compare-error]`)
      if (failed && !fallback) {
        fallback = root.ownerDocument.createElement(`p`)
        fallback.dataset.imageCompareError = ``
        fallback.textContent = `This image is unavailable.`
        side.append(fallback)
      }
      if (fallback) fallback.hidden = !failed
    }
    const first = images.find(image => image.naturalWidth > 0)
    if (ready && first) frame.style.aspectRatio = `${first.naturalWidth} / ${first.naturalHeight}`
    else frame.style.removeProperty(`aspect-ratio`)
    if (!ready) { range?.remove()
      divider?.remove()
      range = null
      divider = null
      return }
    if (range) return
    divider = root.ownerDocument.createElement(`span`)
    divider.className = `content-image-compare-divider`
    divider.setAttribute(`aria-hidden`, `true`)
    divider.innerHTML = `<span>‹<span></span>›</span>`
    range = root.ownerDocument.createElement(`input`)
    range.type = `range`
    range.min = `0`
    range.max = `100`
    range.step = `1`
    range.className = `content-image-compare-range`
    range.setAttribute(`aria-label`, `Image comparison`)
    range.setAttribute(`data-blok-keyboard-owner`, ``)
    range.setAttribute(`data-blok-selection-owner`, ``)
    range.addEventListener(`pointerdown`, event => event.stopPropagation(), listen)
    range.addEventListener(`input`, () => { setPosition(Number(range!.value))
      options.onInput?.(position) }, listen)
    range.addEventListener(`change`, () => {
      if (committed === position) return
      committed = position
      options.onCommit?.(position)
    }, listen)
    frame.append(divider, range)
    setPosition(position)
  }
  for (const image of images) {
    image.addEventListener(`load`, refresh, listen)
    image.addEventListener(`error`, refresh, listen)
  }
  const controller: CompareController = { setPosition, destroy() {
    events.abort()
    range?.remove()
    divider?.remove()
    frame.classList.remove(`is-interactive`, `is-loading`)
    frame.style.removeProperty(`aspect-ratio`)
    for (const image of images) image.hidden = false
    for (const fallback of frame.querySelectorAll(`[data-image-compare-error]`)) fallback.remove()
    if (controllers.get(root) === controller) controllers.delete(root)
  } }
  controllers.set(root, controller)
  setPosition(position)
  refresh()
  return controller
}
