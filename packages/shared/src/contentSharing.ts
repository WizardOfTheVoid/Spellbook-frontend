export type ContentShareArticle = {
  kind: `news` | `release`, title: string, summary: string,
  body: { blocks: Array<{ id?: string, type: string, data: Record<string, any> }> },
  coverAssetId: string | null, coverAlt: string, coverPosition: number,
  discordTeaser: { summaryOverride: string | null, coverMode: `article` | `custom` | `none`, coverAssetId: string | null }
}
export type ContentShareAsset = { id: string, mimeType: string, base64: string }
export type ContentShareInput = { article: ContentShareArticle, assets: ContentShareAsset[] }
export type ContentShareResult = { token: string, url: string }
export const contentShareMaxBytes = 32 * 1024 * 1024
export const validContentShareToken = (token: string) => /^[a-f0-9]{64}$/.test(token)

export function parseContentShareInput(value: unknown): ContentShareInput {
  const fail = () => { throw new TypeError(`This article could not be shared. Check its content and images.`) }
  const record = (item: unknown): Record<string, any> => item && typeof item === `object` && !Array.isArray(item) ? item : fail()
  const source = record(value)
  const article = record(source.article)
  const body = record(article.body)
  const teaser = record(article.discordTeaser)
  const text = (item: unknown, max: number) => typeof item === `string` && item.length <= max ? item : fail()
  const id = (item: unknown): string | null => item === null ? null : typeof item === `string` && /^[a-zA-Z0-9_-]{1,128}$/.test(item) ? item : fail()
  if (![`news`, `release`].includes(article.kind) || !Array.isArray(body.blocks) || body.blocks.length > 2000
    || !Array.isArray(source.assets) || source.assets.length > 32 || JSON.stringify(body).length > 2 * 1024 * 1024
    || !Number.isFinite(article.coverPosition) || article.coverPosition < 0 || article.coverPosition > 100
    || ![`article`, `custom`, `none`].includes(teaser.coverMode)) fail()
  for (const block of body.blocks) { const row = record(block)
    text(row.type, 80)
    record(row.data) }
  const sharedBody = structuredClone(body) as ContentShareArticle[`body`]
  for (const block of sharedBody.blocks) if (block.type === `bookmark`) {
    delete block.data.inputUrl
    delete block.data.editUrl
  }
  let imageBytes = 0
  const assets: ContentShareAsset[] = source.assets.map((item: unknown) => {
    const asset = record(item)
    const assetId = id(asset.id)
    const base64 = text(asset.base64, 14 * 1024 * 1024)
    if (!assetId || ![`image/png`, `image/jpeg`, `image/webp`, `image/avif`, `image/gif`].includes(asset.mimeType)
      || !base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) fail()
    const bytes = base64.length / 4 * 3 - (base64.endsWith(`==`) ? 2 : base64.endsWith(`=`) ? 1 : 0)
    imageBytes += bytes
    if (bytes > 10 * 1024 * 1024 || imageBytes > 20 * 1024 * 1024) fail()
    return { id: assetId!, mimeType: asset.mimeType, base64 }
  })
  const known = new Set(assets.map(asset => asset.id))
  if (known.size !== assets.length) fail()
  const coverAssetId = id(article.coverAssetId)
  const teaserAssetId = id(teaser.coverAssetId)
  for (const assetId of [coverAssetId, teaserAssetId]) if (assetId && !known.has(assetId)) fail()
  const pending: Array<{ value: unknown, depth: number }> = [{ value: sharedBody, depth: 0 }]
  let visited = 0
  while (pending.length) {
    const current = pending.pop()!
    if (++visited > 50_000 || current.depth > 30) fail()
    if (!current.value || typeof current.value !== `object`) continue
    for (const [key, child] of Object.entries(current.value)) {
      if ([`url`, `src`].includes(key) && typeof child === `string`) {
        if (child.startsWith(`blob:`) || child.startsWith(`data:`)) fail()
        if (child.startsWith(`spellbook-asset:`) && !known.has(child.slice(16))) fail()
      }
      pending.push({ value: child, depth: current.depth + 1 })
    }
  }
  const result: ContentShareInput = { article: { kind: article.kind, title: text(article.title, 500), summary: text(article.summary, 10_000),
    body: sharedBody, coverAssetId, coverAlt: text(article.coverAlt, 1000), coverPosition: article.coverPosition,
    discordTeaser: { summaryOverride: teaser.summaryOverride === null ? null : text(teaser.summaryOverride, 10_000), coverMode: teaser.coverMode, coverAssetId: teaserAssetId } }, assets }
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > contentShareMaxBytes) fail()
  return result
}
