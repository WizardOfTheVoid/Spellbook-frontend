import assert from 'node:assert/strict'
import test from 'node:test'
import type { IpcMain } from 'electron'
import { authorizeRendererIpc } from './rendererIpc'
import { ServerIpcHandlers } from './server-ipc-handlers'
import { CoreIpcHandlers } from './core-ipc-handlers'
import { AppUpdateIpc } from '../appUpdates/appUpdateIpc'

type Handler = (event: any, ...args: any[]) => any
const expected = `spellbook://renderer/`
function sender(url = expected) {
  const mainFrame = { url, detached: false }
  const contents = { mainFrame, isDestroyed: () => false }
  return { sender: contents, senderFrame: mainFrame }
}
function fixture(guarded = true, rendererUrl = expected) {
  const handlers = new Map<string, Handler>()
  const listeners = new Map<string, Handler>()
  const effects: unknown[] = []
  const result = { ok: true, status: 200, data: { accepted: true } }
  const raw = {
    handle(name: string, handler: Handler) { assert.equal(this, raw)
      handlers.set(name, handler) },
    on(name: string, handler: Handler) { assert.equal(this, raw)
      listeners.set(name, handler)
      return this },
    removeHandler(name: string) { assert.equal(this, raw)
      handlers.delete(name) },
    setMaxListeners(_count: number) { assert.equal(this, raw)
      return this }
  } as unknown as IpcMain
  const ipc = guarded ? authorizeRendererIpc(raw, rendererUrl) : raw
  const client = {
    getServer: async (path: string, query: unknown) => { effects.push({ path, query })
      return result },
    patchServer: async (path: string, body: unknown) => { effects.push({ path, body })
      return result },
    callCore: async (path: string, input: unknown) => { effects.push({ path, input })
      return result }
  }
  new ServerIpcHandlers(ipc, client as never).register()
  new CoreIpcHandlers(ipc, client as never, {} as never, {} as never,
    { subscribe: () => () => {} } as never, { next: () => `fixture-request` } as never,
    {} as never, {} as never, {} as never, {} as never).register()
  ipc.on(`fixture:effect`, (_event, payload) => { effects.push(payload) })
  return { ipc, handlers, listeners, effects, result }
}

test(`the old registration path reaches a privileged sink from a remote main document`, async () => {
  const f = fixture(false)
  await f.handlers.get(`server:admin:users:playfab-id`)!(sender(`https://example.invalid/`), { userId: 8, playfabId: `ABC123` })
  assert.deepEqual(f.effects, [{ path: `/users/8/playfab-id`, body: { playfabId: `ABC123` } }])
})

test(`untrusted, missing, detached and subordinate frames reach no server, Core or one-way effects`, async () => {
  const f = fixture()
  const trusted = sender()
  const detached = sender()
  detached.senderFrame.detached = true
  const destroyed = sender()
  destroyed.sender.isDestroyed = () => true
  const broken = sender()
  Object.defineProperty(broken.senderFrame, `url`, { get: () => { throw new Error(`Detached frame`) } })
  const events = [sender(`https://example.invalid/`), sender(`spellbook://renderer.evil/`), sender(`spellbook://user@renderer/`),
    sender(`not a URL`), { sender: trusted.sender }, { ...trusted, senderFrame: { url: expected } }, detached, destroyed, broken]
  for (const event of events) {
    for (const [name, payload] of [[`server:player:rank`, { playerId: 9, query: {} }],
      [`server:admin:users:playfab-id`, { userId: 8, playfabId: `ABC123` }], [`core:nativeListPlayers`, undefined]] as const) {
      await assert.rejects(async () => await f.handlers.get(name)!(event, payload))
    }
    f.listeners.get(`fixture:effect`)!(event, `forbidden`)
  }
  assert.deepEqual(f.effects, [])
  const dev = fixture(true, `http://127.0.0.1:5173/`)
  await assert.rejects(async () => await dev.handlers.get(`core:nativeListPlayers`)!(sender(`http://127.0.0.1:5174/`)))
  assert.deepEqual(dev.effects, [])
})

test(`trusted main frames retain real handler payloads, results and chained registrations`, async () => {
  const f = fixture()
  const event = sender(`spellbook://renderer/#/toast`)
  assert.equal(await f.handlers.get(`server:player:rank`)!(event, { playerId: 9, query: { period: `7Days`, timeZone: `UTC` } }), f.result)
  assert.equal(await f.handlers.get(`core:nativeListPlayers`)!(event), f.result)
  assert.equal(f.ipc.setMaxListeners(10), f.ipc)
  assert.equal(f.ipc.on(`fixture:chained`, (_event, value) => { f.effects.push(value) }), f.ipc)
  f.listeners.get(`fixture:chained`)!(sender(`https://example.invalid/`), `forbidden`)
  f.listeners.get(`fixture:chained`)!(event, `trusted`)
  assert.deepEqual(f.effects, [{ path: `/player/9/rank`, query: { period: `7Days`, timeZone: `UTC` } },
    { path: `/v2/native/listplayers`, input: { method: `POST`, body: `{"id":"fixture-request"}` } }, `trusted`])
})

test(`the existing updater can register, run and remove its guarded handlers`, async () => {
  const f = fixture()
  const event = sender()
  const updates = { getState: () => `ready`, subscribe: () => () => {} }
  const dispose = new AppUpdateIpc(f.ipc, updates as never, { getCurrent: () => ({ webContents: event.sender }) } as never).register()
  assert.equal(await f.handlers.get(`app:update:state`)!(event), `ready`)
  dispose()
  assert.equal([...f.handlers.keys()].some(name => name.startsWith(`app:update:`)), false)
})
