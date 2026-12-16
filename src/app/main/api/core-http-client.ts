import type { CoreCallResult } from '../types';
import { OpenApiHttpClient } from './openApiHttpClient'
import { ResponseParser } from './response-parser';
import { createUserAgent } from '@spellbook/shared/userAgent'
import { publicResultMessage } from '@spellbook/shared/publicErrors'

/**
 * Calls the local Core REST API.
 * This class owns Core-specific headers, mutating-request auth, and unavailable-error shaping.
 */
export class CoreHttpClient {
  private client: OpenApiHttpClient
  private currentBaseUrl: string
  private connectionReplaced = false
  private requestStarted = false

  constructor(
    baseUrl: string,
    private authToken: string,
    private readonly getUserId: () => number | null = () => null,
    private readonly getUsername: () => string | null = () => null
  ) {
    this.currentBaseUrl = baseUrl
    this.client = new OpenApiHttpClient(baseUrl, 'CORE_UNAVAILABLE', 'Core request failed.')
  }

  get baseUrl(): string {
    return this.currentBaseUrl
  }

  setConnection(baseUrl: string, authToken: string): void {
    if (this.connectionReplaced || this.requestStarted) {
      throw new Error(`Core connection may be replaced once before the first request`)
    }
    this.currentBaseUrl = baseUrl
    this.authToken = authToken
    this.client = new OpenApiHttpClient(baseUrl, 'CORE_UNAVAILABLE', 'Core request failed.')
    this.connectionReplaced = true
  }

  async call(path: string, init?: RequestInit): Promise<CoreCallResult> {
    this.requestStarted = true
    const { body, method = 'GET', ...options } = init ?? {}
    const headers = new Headers(options.headers);
    headers.set('Accept', 'application/json');
    headers.set(`User-Agent`, createUserAgent(`client`, this.getUserId(), undefined, this.getUsername()))

    // Action status and configuration reads share input authentication; health stays unauthenticated.
    if (method.toUpperCase() !== 'GET' || path.startsWith(`/v3/`) || path.startsWith(`/chivalry2/`)) {
      headers.set('Content-Type', 'application/json');
      headers.set('X-Chiv-Admin-Token', this.authToken);
    }

    const payload = typeof body === `string` ? ResponseParser.parseText(body) : body ?? undefined
    const result = await this.client.request(method, path, {
      ...options,
      headers,
      body: payload
    })
    const envelope = result.data as { ok?: boolean, error?: { code?: string, message?: string, Message?: string } } | null
    if (result.ok && envelope?.ok !== false) return result
    console.warn(`Game request failed.`, path, result)
    const fallback = method.toUpperCase() === `POST` && path === `/v3/actions`
      ? `Couldn't confirm whether this action finished. Check its status before trying again.`
      : `Couldn't complete this game request. Check Settings → Controls and try again.`
    const message = publicResultMessage(result, fallback, false)
    if (envelope?.error && typeof envelope.error.message !== `string` && typeof envelope.error.Message !== `string`) return result
    const messageKey = typeof envelope?.error?.Message === `string` ? `Message` : `message`
    return envelope?.error
      ? { ...result, data: { ...envelope, error: { ...envelope.error, [messageKey]: message, public: true } } }
      : { ...result, error: { code: result.error?.code ?? `CORE_UNAVAILABLE`, message } }
  }
}
