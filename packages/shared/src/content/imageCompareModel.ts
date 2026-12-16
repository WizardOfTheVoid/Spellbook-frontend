export type ImageCompareSide = { url: string, alt: string, label: string }
export type ImageCompareData = { before: ImageCompareSide, after: ImageCompareSide, caption: string, position: number }
export type ImageCompareSideName = `before` | `after`

const record = (value: unknown): Record<string, unknown> => value && typeof value === `object` && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown, fallback = ``) => typeof value === `string` ? value : fallback

export function normalizeImageComparePosition(value: unknown): number {
  return typeof value === `number` && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 50
}

export function normalizeImageCompareData(value: unknown): ImageCompareData {
  const data = record(value)
  const side = (name: ImageCompareSideName, label: string): ImageCompareSide => {
    const image = record(data[name])
    return { url: text(image.url), alt: text(image.alt), label: text(image.label, label) }
  }
  return { before: side(`before`, `Before`), after: side(`after`, `After`), caption: text(data.caption),
    position: normalizeImageComparePosition(data.position) }
}

export function hasImageCompareContent(data: ImageCompareData): boolean {
  return Boolean(data.before.url || data.after.url || data.before.alt.trim() || data.after.alt.trim() || data.caption.trim()
    || data.before.label !== `Before` || data.after.label !== `After` || data.position !== 50)
}

export function swapImageCompareSides(data: ImageCompareData): ImageCompareData {
  return { ...data, before: { ...data.after }, after: { ...data.before } }
}
