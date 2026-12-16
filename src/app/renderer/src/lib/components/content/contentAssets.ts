import { PublicError } from '@spellbook/shared/publicErrors'
import type { OutputData } from '@bloklabs/core'
import type { ContentDraftRepository } from './contentTypes'

const prefix = `spellbook-asset:`
const imageTypes = new Set([`image/png`, `image/jpeg`, `image/webp`, `image/avif`, `image/gif`])

export async function validateContentImage(file: File): Promise<void> {
  if (!imageTypes.has(file.type)) throw new PublicError(`Choose a PNG, JPEG, WebP, AVIF or GIF image.`)
  if (!file.size || file.size > 10 * 1024 * 1024) throw new PublicError(`Choose an image smaller than 10 MB.`)
  const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer())
  const text = new TextDecoder().decode(bytes)
  const matches = file.type === `image/png` ? bytes[0] === 137 && text.slice(1, 4) === `PNG`
    : file.type === `image/jpeg` ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : file.type === `image/gif` ? text.startsWith(`GIF87a`) || text.startsWith(`GIF89a`)
    : file.type === `image/webp` ? text.startsWith(`RIFF`) && text.slice(8, 12) === `WEBP`
    : text.slice(4, 8) === `ftyp` && (text.includes(`avif`) || text.includes(`avis`))
  if (!matches) throw new PublicError(`This file could not be read as an image.`)
  if (typeof createImageBitmap === `function`) { const image = await createImageBitmap(file)
    image.close() }
}

export function createContentAssetSession(repository: Pick<ContentDraftRepository, `getAsset` | `putAsset`>, accountId: number, urls = {
  create: (blob: Blob) => URL.createObjectURL(blob), revoke: (url: string) => URL.revokeObjectURL(url)
}) {
  const resolved = new Map<string, string>()
  const uploads = new Set<ReturnType<typeof upload>>()
  let disposed = false
  async function resolve(id: string): Promise<string> {
    if (disposed) throw new Error(`Reopen the article to keep editing.`)
    const existing = resolved.get(id)
    if (existing) return existing
    const asset = await repository.getAsset(accountId, id)
    if (disposed) throw new Error(`Reopen the article to keep editing.`)
    if (!asset) throw new Error(`An image in this draft could not be found.`)
    if (!resolved.has(id)) resolved.set(id, urls.create(asset.blob))
    return resolved.get(id)!
  }
  async function hydrate(body: OutputData): Promise<OutputData> {
    const copy = structuredClone(body)
    async function visit(value: unknown): Promise<void> {
      if (!value || typeof value !== `object`) return
      const record = value as Record<string, unknown>
      for (const [key, child] of Object.entries(value)) {
        if ((key === `url` || key === `src`) && typeof child === `string` && child.startsWith(prefix)) {
          record[key] = await resolve(child.slice(prefix.length))
        } else await visit(child)
      }
    }
    await visit(copy)
    return copy
  }
  function normalize(body: OutputData): OutputData {
    const copy = structuredClone(body)
    const ids = new Map([...resolved].map(([id, url]) => [url, id]))
    function visit(value: unknown): void {
      if (!value || typeof value !== `object`) return
      const record = value as Record<string, unknown>
      for (const [key, child] of Object.entries(record)) {
        if ((key === `url` || key === `src`) && typeof child === `string` && child.startsWith(`blob:`)) {
          const id = ids.get(child)
          if (!id) throw new Error(`An image is still saving. Wait a moment and try again.`)
          record[key] = `${prefix}${id}`
        } else visit(child)
      }
    }
    visit(copy)
    return copy
  }
  async function upload(file: File) {
    await validateContentImage(file)
    if (disposed) throw new Error(`Reopen the article to keep editing.`)
    const asset = await repository.putAsset({ id: crypto.randomUUID(), accountId, name: file.name, mimeType: file.type, byteSize: file.size, blob: file, createdAt: new Date().toISOString() })
    return { id: asset.id, url: await resolve(asset.id), fileName: file.name }
  }
  return {
    resolve, hydrate, normalize,
    ownsUrl(url: string) { return !disposed && [...resolved.values()].includes(url) },
    async upload(file: File) {
      const pending = upload(file)
      uploads.add(pending)
      try { return await pending }
      finally { uploads.delete(pending) }
    },
    async settleUploads() {
      while (uploads.size) await Promise.all(uploads)
      if (disposed) throw new Error(`Reopen the article to keep editing.`)
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const url of resolved.values()) urls.revoke(url)
      // A pending editor.save() can still normalize these revoked URL strings.
    }
  }
}

export type ContentAssetSession = ReturnType<typeof createContentAssetSession>
