import type { CueName } from 'uisfx'

export function playContentDragSfx(cue: CueName) {
  if (typeof window !== `undefined`) window.SFX?.play(cue)
}

export function observeContentDragSfx(holder: HTMLElement) {
  const root = holder.querySelector<HTMLElement>(`[data-blok-editor]`)
  if (!root) return () => {}
  let dragging = false
  let canceled = false
  const observer = new MutationObserver(() => {
    const active = root.getAttribute(`data-blok-dragging`) === `true`
    if (active === dragging) return
    dragging = active
    playContentDragSfx(active ? `drag-start` : canceled ? `snap` : `drop`)
    if (!active) canceled = false
  })
  function cancel(event: Event) {
    if (dragging && (event.type === `pointercancel` || event instanceof KeyboardEvent && event.key === `Escape`)) canceled = true
  }
  observer.observe(root, { attributes: true, attributeFilter: [`data-blok-dragging`] })
  root.addEventListener(`pointercancel`, cancel, true)
  window.addEventListener(`keydown`, cancel, true)
  return () => { observer.disconnect()
    root.removeEventListener(`pointercancel`, cancel, true)
    window.removeEventListener(`keydown`, cancel, true) }
}
