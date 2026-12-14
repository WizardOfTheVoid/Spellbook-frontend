import { parseContentShareInput, type ContentShareInput } from '@spellbook/shared/contentSharing'
import type { ContentDraft, ContentDraftRepository } from './contentTypes'
import { createContentAssetSession } from './contentAssets'
import { createContentPreview } from './contentPreviewModel'

export async function createContentShareInput(draft: ContentDraft, repository: ContentDraftRepository): Promise<ContentShareInput> {
  const { kind, title, summary, body, coverAssetId, coverAlt, discordTeaser } = draft
  const article = { kind, title, summary, body, coverAssetId, coverAlt, discordTeaser, coverPosition: draft.coverPosition ?? 50 }
  const ids = new Set<string>([coverAssetId, discordTeaser.coverAssetId].filter((id): id is string => Boolean(id)))
  function visit(value: unknown) {
    if (!value || typeof value !== `object`) return
    for (const [key, child] of Object.entries(value)) {
      if ([`url`, `src`].includes(key) && typeof child === `string` && child.startsWith(`spellbook-asset:`)) ids.add(child.slice(16))
      else visit(child)
    }
  }
  visit(body)
  const assets: ContentShareInput[`assets`] = []
  let bytes = 0
  for (const id of ids) {
    const asset = await repository.getAsset(draft.accountId, id)
    if (!asset) throw new Error(`An image could not be found. Add it again before sharing.`)
    bytes += asset.blob.size
    if (bytes > 20 * 1024 * 1024) throw new Error(`The article has too many large images to share. Use smaller images and try again.`)
    const data = new Uint8Array(await asset.blob.arrayBuffer())
    let binary = ``
    for (let offset = 0; offset < data.length; offset += 32_768) binary += String.fromCharCode(...data.subarray(offset, offset + 32_768))
    assets.push({ id, mimeType: asset.mimeType, base64: btoa(binary) })
  }
  return parseContentShareInput({ article, assets })
}

export async function createSharedContentPreview(input: unknown, accountId = 0) {
  const payload = parseContentShareInput(input)
  const session = createContentAssetSession({
    async getAsset(_accountId, id) {
      const asset = payload.assets.find(asset => asset.id === id)
      if (!asset) return null
      const bytes = Uint8Array.from(atob(asset.base64), character => character.charCodeAt(0))
      return { id, accountId, name: `shared-image`, mimeType: asset.mimeType, byteSize: bytes.length,
        blob: new Blob([bytes], { type: asset.mimeType }), createdAt: `` }
    },
    async putAsset() { throw new Error(`Shared articles cannot be edited.`) }
  }, accountId)
  try { return { preview: await createContentPreview(payload.article, session), dispose: () => session.dispose() } }
  catch (error) { session.dispose()
    throw error }
}
