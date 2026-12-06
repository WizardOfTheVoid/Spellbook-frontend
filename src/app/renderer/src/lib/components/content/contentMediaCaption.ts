export function trackContentMediaCaption(element: HTMLElement, onChange: () => void) {
  element.addEventListener(`input`, () => {
    const caption = element.querySelector(`[data-role="embed-caption"], .blok-image-caption`)
    // Blok commits caption state on blur. Sync it without moving the writer's focus.
    if (caption) caption.dispatchEvent(new Event(`blur`))
    else onChange()
  })
}
