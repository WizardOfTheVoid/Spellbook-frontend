import type { CoreCallResult } from '../types';
import { OpenApiHttpClient } from './openApiHttpClient'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { readEvidenceUploadResponse } from '../evidence/evidenceUploadResponse'
import type { EvidenceProgress } from '../../shared/evidenceProgress'
import { createUserAgent } from '@spellbook/shared/userAgent'

type MutationMethod = 'DELETE' | 'PATCH' | 'POST' | 'PUT'

/**
 * Calls the app server REST API from Electron main.
 * Server auth is optional in local dev, so this class centralizes when that header is sent.
 */
export class ServerHttpClient {
  private readonly client: OpenApiHttpClient
  private unauthorizedHandler: ((result: CoreCallResult) => void | Promise<void>) | null = null
  private authEpoch = 0
  private readonly searches = new Set<AbortController>()
  private maintenanceHandler: (() => void) | null = null

  constructor(
    readonly baseUrl: string,
    private authToken: string,
    private readonly onUnauthorizedError: (error: unknown) => void = error => {
      console.warn(`Session invalidation failed.`, error)
    },
    private readonly getUserId: () => number | null = () => null,
    private readonly getUsername: () => string | null = () => null
  ) {
    this.client = new OpenApiHttpClient(baseUrl, 'SERVER_UNAVAILABLE', 'Server request failed.')
  }

  setAuthToken(token: string): void {
    const next = token.trim()
    if (next !== this.authToken) this.advanceAuthEpoch()
    this.authToken = next;
  }

  get authenticatedEpoch(): number | null {
    return this.authToken.trim().length > 0 ? this.authEpoch : null
  }

  advanceAuthEpoch(): void {
    this.authEpoch += 1
    for (const controller of this.searches) controller.abort()
  }

  setUnauthorizedHandler(handler: (result: CoreCallResult) => void | Promise<void>): void {
    this.unauthorizedHandler = handler
  }

  setMaintenanceHandler(handler: () => void): void { this.maintenanceHandler = handler }

  async post(path: string, body: unknown, signal?: AbortSignal): Promise<CoreCallResult> {
    return this.send(`POST`, path, body, signal)
  }

  async patch(path: string, body: unknown): Promise<CoreCallResult> {
    return this.send('PATCH', path, body);
  }

  async put(path: string, body: unknown): Promise<CoreCallResult> {
    return this.send(`PUT`, path, body)
  }

  async delete(path: string): Promise<CoreCallResult> {
    return this.send('DELETE', path);
  }

  async get(path: string, query: Record<string, string | number | undefined> = {}, signal?: AbortSignal): Promise<CoreCallResult> {
    const authToken = this.authToken
    const authEpoch = this.authEpoch
    const controller = signal ? new AbortController() : undefined
    if (controller) this.searches.add(controller)
    try {
      return this.observe(path, await this.client.request('GET', path, {
        signal: controller ? AbortSignal.any([signal!, controller.signal]) : undefined,
        headers: this.createHeaders(false, authToken),
        params: {
          query: Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string | number] => entry[1] !== undefined))
        }
      }), authToken, authEpoch)
    } finally {
      if (controller) this.searches.delete(controller)
    }
  }

  async contentAsset(path: string, upload?: { name: string, mimeType: string, bytes: ArrayBuffer }): Promise<CoreCallResult> {
    const token = this.authToken
    const epoch = this.authEpoch
    const controller = new AbortController()
    this.searches.add(controller)
    try {
      const headers = this.createHeaders(false, token)
      if (upload) {
        headers.set(`Content-Type`, upload.mimeType)
        headers.set(`X-Content-Filename`, encodeURIComponent(upload.name))
      }
      const response = await fetch(`${this.baseUrl.replace(/\/$/u, ``)}${path}`, {
        method: upload ? `POST` : `GET`, headers, body: upload?.bytes, redirect: `error`,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)])
      })
      const data = response.ok && !upload ? await response.arrayBuffer() : await response.json().catch(() => null)
      if (epoch !== this.authEpoch) return { ok: false, status: 401, statusText: `SESSION_CHANGED`, data: null }
      return this.observe(path, { ok: response.ok, status: response.status, statusText: response.statusText, data }, token, epoch)
    } catch {
      return { ok: false, status: 0, statusText: `SERVER_UNAVAILABLE`, data: null }
    } finally { this.searches.delete(controller) }
  }

  async uploadEvidence(filePath: string, details: unknown, onProgress?: (progress: EvidenceProgress) => void): Promise<CoreCallResult> {
    const authToken = this.authToken
    const authEpoch = this.authEpoch
    try {
      const headers = this.createHeaders(false, authToken)
      const file = await stat(filePath)
      headers.set(`Content-Type`, `application/octet-stream`)
      headers.set(`Content-Length`, String(file.size))
      headers.set(`X-Evidence-Details`, JSON.stringify(details))
      headers.set(`Accept`, `application/x-ndjson`)
      const response = await fetch(`${this.baseUrl.replace(/\/$/u, ``)}/evidence`, {
        method: `POST`, headers, body: createReadStream(filePath) as unknown as BodyInit, duplex: `half`, redirect: `error`, signal: AbortSignal.timeout(20 * 60_000)
      } as RequestInit & { duplex: `half` })
      const result = await readEvidenceUploadResponse(response, onProgress)
      return this.observe(`/evidence`, result, authToken, authEpoch)
    } catch (error) {
      console.warn(`Evidence upload failed.`, error)
      return {
        ok: false, status: 0, statusText: `SERVER_UNAVAILABLE`, data: null,
        error: { public: true, code: `SERVER_UNAVAILABLE`, message: `Couldn't confirm the evidence was submitted. Check recent submissions before submitting it again.` }
      }
    }
  }

  async stageEvidenceSource(draftId: number, revision: number, filePath: string, onProgress?: (progress: EvidenceProgress) => void): Promise<CoreCallResult> {
    const authToken = this.authToken
    const authEpoch = this.authEpoch
    const controller = new AbortController()
    this.searches.add(controller)
    const path = `/evidence/drafts/${draftId}/source`
    try {
      const file = await stat(filePath)
      const headers = this.createHeaders(false, authToken)
      headers.set(`Content-Type`, `application/octet-stream`)
      headers.set(`Content-Length`, String(file.size))
      headers.set(`X-Evidence-Revision`, String(revision))
      let completed = 0
      const stream = createReadStream(filePath)
      stream.on(`data`, chunk => { completed += chunk.length
        onProgress?.({ phase: `uploading`, completed, total: file.size })
      })
      const response = await fetch(`${this.baseUrl.replace(/\/$/u, ``)}${path}`, {
        method: `POST`, headers, body: stream as unknown as BodyInit, duplex: `half`, redirect: `error`,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(600000)])
      } as RequestInit & { duplex: `half` })
      return this.observe(path, await readEvidenceUploadResponse(response), authToken, authEpoch)
    } catch (error) {
      console.warn(`Evidence upload failed.`, error)
      return { ok: false, status: 0, statusText: `SERVER_UNAVAILABLE`, data: null,
        error: { public: true, code: `SERVER_UNAVAILABLE`, message: `Couldn't upload this file. Choose it again and retry.` } }
    } finally { this.searches.delete(controller) }
  }

  async evidencePreview(draftId: number, range: string | null): Promise<Response> {
    const epoch = this.authEpoch
    const controller = new AbortController()
    this.searches.add(controller)
    let streaming = false
    try {
      const headers = this.createHeaders(false, this.authToken)
      if (range) headers.set(`Range`, range)
      const response = await fetch(`${this.baseUrl.replace(/\/$/u, ``)}/evidence/drafts/${draftId}/preview`, {
        headers, redirect: `error`, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)])
      })
      if (epoch !== this.authEpoch) { await response.body?.cancel()
        return new Response(null, { status: 404 })
      }
      const safeHeaders = new Headers({ 'cache-control': `no-store` })
      for (const key of [`content-type`, `content-length`, `content-range`, `accept-ranges`]) {
        const value = response.headers.get(key)
        if (value) safeHeaders.set(key, value)
      }
      const reader = response.body?.getReader()
      if (!reader) return new Response(null, { status: response.status, headers: safeHeaders })
      const cleanup = () => this.searches.delete(controller)
      const body = new ReadableStream({
        async pull(stream) {
          try {
            const { done, value } = await reader.read()
            if (done) { cleanup()
              stream.close()
            } else stream.enqueue(value)
          } catch (error) { cleanup()
            stream.error(error)
          }
        },
        async cancel() { cleanup()
          await reader.cancel()
        }
      })
      streaming = true
      return new Response(body, { status: response.status, headers: safeHeaders })
    } finally { if (!streaming) this.searches.delete(controller) }
  }

  private async send(method: MutationMethod, path: string, body?: unknown, signal?: AbortSignal): Promise<CoreCallResult> {
    const hasBody = body !== undefined;
    const authToken = this.authToken
    const authEpoch = this.authEpoch

    return this.observe(path, await this.client.request(method, path, {
      headers: this.createHeaders(hasBody, authToken),
      signal,
      body
    }), authToken, authEpoch)
  }

  private observe(path: string, result: CoreCallResult, authToken: string, authEpoch: number): CoreCallResult {
    const envelope = result.data as { error?: { code?: string } } | null
    if (result.status === 503 && (envelope?.error?.code ?? result.error?.code) === `MAINTENANCE_MODE`) this.maintenanceHandler?.()
    if (
      result.status === 401
      && !path.startsWith(`/auth/`)
      && authToken === this.authToken
      && authEpoch === this.authEpoch
    ) {
      this.advanceAuthEpoch()
      void this.notifyUnauthorized(result)
    }
    return result
  }

  private async notifyUnauthorized(result: CoreCallResult): Promise<void> {
    try {
      await this.unauthorizedHandler?.(result)
    } catch (error) {
      this.onUnauthorizedError(error)
    }
  }

  private createHeaders(hasBody: boolean, authToken: string): Headers {
    const headers = new Headers();
    headers.set('Accept', 'application/json');
    headers.set(`User-Agent`, createUserAgent(`client`, this.getUserId(), undefined, this.getUsername()))

    if (hasBody) {
      headers.set('Content-Type', 'application/json');
    }

    // Server auth is optional for local dev; send it only when configured.
    if (authToken.length > 0) {
      headers.set('Authorization', `Bearer ${authToken}`);
    }

    return headers;
  }
}
