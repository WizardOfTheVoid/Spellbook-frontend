export type ContentBookmarkMetadata = {
  url: string
  title?: string
  description?: string
  image?: string
  favicon?: string
  domain?: string
}

export function parseContentBookmarkUrl(value: unknown): URL | null {
  if (typeof value !== `string` || value.length > 2048) return null
  const link = value.trim()
  if (!/^https?:\/\//i.test(link) || /[\u0000-\u0020\u007f\\]/.test(link)) return null
  const url = URL.canParse(link) ? new URL(link) : null
  return url && url.hostname && !url.username && !url.password && !url.port ? url : null
}

export function parseContentBookmarkMetadata(input: unknown): ContentBookmarkMetadata | null {
  if (!input || typeof input !== `object` || !(`url` in input)) return null
  const url = parseContentBookmarkUrl(input.url)
  if (!url) return null
  const metadata: ContentBookmarkMetadata = { url: url.href }
  for (const key of [`title`, `description`, `domain`] as const) {
    const text = (input as Record<string, unknown>)[key]
    if (typeof text === `string` && text.trim()) metadata[key] = text.trim().slice(0, 1000)
  }
  for (const key of [`image`, `favicon`] as const) {
    const asset = parseContentBookmarkUrl((input as Record<string, unknown>)[key])
    if (asset) metadata[key] = asset.href
  }
  return metadata
}
