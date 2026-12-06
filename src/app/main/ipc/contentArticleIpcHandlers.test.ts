import assert from 'node:assert/strict'
import test from 'node:test'
import { registerContentArticleIpcHandlers } from './contentArticleIpcHandlers'
import { registerContentAssetIpcHandlers } from './contentAssetIpcHandlers'
import type { IpcMain } from 'electron'
import { ServerHttpClient } from '../api/server-http-client'
import type { HttpClient } from '../api/http-client'

for (const binary of [false, true]) test(`a changed session cannot receive late ${binary ? 'image bytes' : 'article data'} or use another account`, async () => {
  const handlers = new Map<string, Function>()
  const ipc = { handle: (name: string, fn: Function) => handlers.set(name, fn) } as unknown as IpcMain
  const gate = Promise.withResolvers<unknown>()
  let requests = 0
  const send = async () => { requests++
    return gate.promise }
  const client = { authenticatedEpoch: 1, authenticatedUserId: 7, getServer: send, contentAssetFile: send }
  registerContentArticleIpcHandlers(ipc, client as unknown as HttpClient)
  registerContentAssetIpcHandlers(ipc, client as unknown as HttpClient)
  const call = handlers.get(binary ? `server:content:asset` : `server:content:article`)!
  const command = binary ? { action: `file`, id: `private` } : { action: `get`, id: `private` }
  assert.equal((await call({}, 99, command)).status, 401)
  assert.equal(requests, 0)
  const pending = call({}, 7, command)
  client.authenticatedEpoch++
  gate.resolve({ ok: true, data: `private` })
  assert.equal((await pending).status, 401)
  assert.equal(requests, 1)
})

test(`main sends original image bytes and filename on authenticated upload and fences interrupted downloads`, async context => {
  const seen: { path: string, init: RequestInit }[] = []
  const gate = Promise.withResolvers<Response>()
  const started = Promise.withResolvers<void>()
  context.mock.method(globalThis, `fetch`, async (url: string, init: RequestInit) => {
    seen.push({ path: url, init })
    if (init.method === `GET`) { started.resolve()
      return gate.promise }
    return Response.json({ ok: true, data: { id: `canonical` } })
  })
  const client = new ServerHttpClient(`http://fixture/api/v1`, `fixture-token`)
  const bytes = new Uint8Array([1, 3, 7]).buffer
  const upload = await client.contentAsset(`/content/assets`, { name: `café image.gif`, mimeType: `image/gif`, bytes })
  assert.equal(upload.ok, true)
  const headers = new Headers(seen[0].init.headers)
  assert.equal(headers.get(`authorization`), `Bearer fixture-token`)
  assert.equal(headers.get(`content-type`), `image/gif`)
  assert.equal(decodeURIComponent(headers.get(`x-content-filename`)!), `café image.gif`)
  assert.deepEqual(seen[0].init.body, bytes)
  const late = client.contentAsset(`/content/assets/canonical/file`)
  await started.promise
  client.setAuthToken(`new-fixture-token`)
  gate.resolve(new Response(bytes))
  assert.equal((await late).data, null)
})
