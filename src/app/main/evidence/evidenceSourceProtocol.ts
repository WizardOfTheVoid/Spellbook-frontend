import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'

type SelectedFiles = { get(id: string): { path: string, kind: `image` | `video` } | undefined }

export class EvidenceSourceProtocol {
  private readonly previews = new Map<string, { draftId: number, epoch: number }>()
  constructor(private readonly files: SelectedFiles, private readonly epoch: () => number | null,
    private readonly fetchPreview: (draftId: number, range: string | null) => Promise<Response>) {}

  clear(): void { this.previews.clear() }

  registerPreview(draftId: number): string {
    const epoch = this.epoch()
    if (epoch === null || !Number.isSafeInteger(draftId) || draftId < 1) throw new Error(`Sign in to preview this evidence.`)
    for (const [id, item] of this.previews) if (item.epoch !== epoch || item.draftId === draftId) this.previews.delete(id)
    if (this.previews.size >= 50) this.previews.delete(this.previews.keys().next().value!)
    const id = randomUUID()
    this.previews.set(id, { draftId, epoch })
    return `spellbook://evidence-preview/${id}`
  }

  async handle(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url)
      if (url.protocol !== `spellbook:` || request.method !== `GET` || !/^\/[A-Za-z0-9_-]{1,100}$/u.test(url.pathname) || url.search) return new Response(null, { status: 404 })
      const id = url.pathname.slice(1)
      if (url.host === `evidence-preview`) {
        const preview = this.previews.get(id)
        if (!preview || preview.epoch !== this.epoch()) return new Response(null, { status: 404 })
        return this.fetchPreview(preview.draftId, request.headers.get(`range`))
      }
      if (url.host !== `evidence-source`) return new Response(null, { status: 404 })
      const source = this.files.get(id)
      if (!source) return new Response(null, { status: 404 })
      const { size } = await stat(source.path)
      const range = request.headers.get(`range`)
      let start = 0
      let end = size - 1
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/u.exec(range)
        if (!match || !match[1] && !match[2]) return this.invalidRange(size)
        start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
        end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return this.invalidRange(size)
      }
      const types: Record<string, string> = { '.mp4': `video/mp4`, '.webm': `video/webm`, '.mov': `video/quicktime`, '.png': `image/png`, '.jpg': `image/jpeg`, '.jpeg': `image/jpeg`, '.webp': `image/webp`, '.avif': `image/avif` }
      const headers = new Headers({ 'content-type': types[extname(source.path).toLowerCase()] ?? `application/octet-stream`,
        'accept-ranges': `bytes`, 'content-length': String(end - start + 1), 'cache-control': `no-store` })
      if (range) headers.set(`content-range`, `bytes ${start}-${end}/${size}`)
      const stream = createReadStream(source.path, { start, end })
      request.signal.addEventListener(`abort`, () => stream.destroy(), { once: true })
      return new Response(Readable.toWeb(stream) as ReadableStream, { status: range ? 206 : 200, headers })
    } catch { return new Response(null, { status: 404 }) }
  }

  private invalidRange(size: number): Response { return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } }) }
}
