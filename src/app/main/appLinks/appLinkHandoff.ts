import { setTimeout as delay } from 'node:timers/promises'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, open, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import { promisify } from 'node:util'
import { findAppProtocolUrl } from '../appProtocol'

type HandoffEndpoint = { version: 2, port: number, token: string, processId: number }
type HandoffSecrets = { encrypt: (value: string) => string, decrypt: (value: string) => string }
const maxBytes = 8192

async function readEndpoint(path: string, secrets: HandoffSecrets): Promise<HandoffEndpoint | null> {
  try {
    const file = await open(path, `r`)
    try {
      const buffer = Buffer.alloc(4097)
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
      if (bytesRead === buffer.length) return null
      const value = JSON.parse(buffer.toString(`utf8`, 0, bytesRead))
      if (value?.version !== 2 || !Number.isSafeInteger(value.port) || value.port <= 0 || value.port > 65535 ||
        !Number.isSafeInteger(value.processId) || value.processId <= 0 || typeof value.protectedToken !== `string`) return null
      const token = secrets.decrypt(value.protectedToken)
      return /^[A-Za-z0-9_-]{43}$/u.test(token) ? { version: 2, port: value.port, processId: value.processId, token } : null
    } finally { await file.close() }
  } catch { return null }
}

function validUrl(value: unknown): value is string {
  return typeof value === `string` && Buffer.byteLength(value) <= maxBytes && findAppProtocolUrl([value]) !== undefined
}

function authKey(url: string): string | null {
  const parsed = new URL(url)
  const ticket = parsed.hostname === `auth` ? parsed.searchParams.get(`ticket`) : null
  return ticket ? createHash(`sha256`).update(ticket).digest(`hex`) : null
}

export class AppLinkHandoff {
  private server: Server | null = null
  private endpoint: HandoffEndpoint | null = null
  private starting: Promise<void> | null = null
  private readonly receivedAuth = new Set<string>()

  constructor(private readonly path: string, private readonly onLink: (url: string) => void, private readonly secrets: HandoffSecrets, initialAuthUrl?: string) {
    if (initialAuthUrl && validUrl(initialAuthUrl)) {
      const key = authKey(initialAuthUrl)
      if (key) this.receivedAuth.add(key)
    }
  }

  receive(url: string): boolean {
    if (!validUrl(url)) return false
    const key = authKey(url)
    if (key && this.receivedAuth.has(key)) return true
    if (key) {
      this.receivedAuth.add(key)
      if (this.receivedAuth.size > 32) this.receivedAuth.delete(this.receivedAuth.values().next().value!)
    }
    try { this.onLink(url) }
    catch (error) {
      if (key) this.receivedAuth.delete(key)
      throw error
    }
    return true
  }

  async start(): Promise<void> {
    if (this.starting) return this.starting
    if (this.server) return
    this.starting = this.listen()
    try { await this.starting }
    finally { this.starting = null }
  }

  private async listen(): Promise<void> {
    const server = createServer({ maxHeaderSize: 4096, requestTimeout: 2000, headersTimeout: 2000 }, (request, response) => {
      void this.handle(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(400)
        response.end()
      })
    })
    this.server = server
    try {
      server.listen(0, `127.0.0.1`)
      await once(server, `listening`)
      const address = server.address()
      if (!address || typeof address === `string`) throw new Error(`App link receiver could not start.`)
      this.endpoint = { version: 2, port: address.port, token: randomBytes(32).toString(`base64url`), processId: process.pid }
      await mkdir(dirname(this.path), { recursive: true })
      const { token, ...descriptor } = this.endpoint
      await writeFile(this.path, JSON.stringify({ ...descriptor, protectedToken: this.secrets.encrypt(token) }), { mode: 0o600 })
      server.unref()
    } catch (error) {
      this.server = null
      this.endpoint = null
      server.close()
      throw error
    }
  }

  async forward(url: string, timeoutMs = 30000): Promise<boolean> {
    if (!validUrl(url)) return false
    const deadline = performance.now() + Math.max(0, Math.min(timeoutMs, 30000))
    do {
      const endpoint = await readEndpoint(this.path, this.secrets)
      if (endpoint) {
        try {
          const response = await fetch(`http://127.0.0.1:${endpoint.port}/app-link`, {
            method: `POST`, redirect: `error`, signal: AbortSignal.timeout(Math.max(1, Math.ceil(Math.min(1000, deadline - performance.now())))),
            headers: { authorization: `Bearer ${endpoint.token}`, 'content-type': `application/json` },
            body: JSON.stringify({ url })
          })
          if (response.status === 202) return true
        } catch {}
      }
      const remaining = deadline - performance.now()
      if (remaining <= 0) return false
      await delay(Math.min(100, remaining))
    } while (performance.now() <= deadline)
    return false
  }

  async stop(): Promise<void> {
    await this.starting?.catch(() => undefined)
    const server = this.server, endpoint = this.endpoint
    this.server = null
    this.endpoint = null
    if (server) {
      server.closeAllConnections()
      await promisify(server.close.bind(server))()
    }
    if (endpoint && (await readEndpoint(this.path, this.secrets))?.token === endpoint.token) await rm(this.path, { force: true })
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const endpoint = this.endpoint
    if (!endpoint) {
      response.writeHead(503).end()
      return
    }
    if (request.url !== `/app-link` || request.method !== `POST`) {
      response.writeHead(405).end()
      return
    }
    const expected = Buffer.from(`Bearer ${endpoint.token}`)
    const supplied = Buffer.from(request.headers.authorization ?? ``)
    if (request.headers.origin !== undefined || request.headers.host !== `127.0.0.1:${endpoint.port}` ||
      supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      response.writeHead(403).end()
      return
    }
    const chunks: Buffer[] = []
    let bytes = 0
    for await (const value of request) {
      const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value)
      bytes += chunk.length
      if (bytes > maxBytes) {
        response.writeHead(413).end()
        request.destroy()
        return
      }
      chunks.push(chunk)
    }
    const message = JSON.parse(Buffer.concat(chunks, bytes).toString(`utf8`))
    if (!message || Object.keys(message).length !== 1 || !validUrl(message.url)) {
      response.writeHead(400).end()
      return
    }
    response.writeHead(this.receive(message.url) ? 202 : 400).end()
  }
}
