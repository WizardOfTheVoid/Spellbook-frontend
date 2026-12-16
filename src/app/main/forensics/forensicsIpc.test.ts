import assert from 'node:assert/strict'
import test from 'node:test'
import { ForensicsIpc } from './forensicsIpc'

test(`rank abuse calls are confined to the overlay and fixed endpoints`, async () => {
  const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
  const sender = { mainFrame: {} }
  const event = { sender, senderFrame: sender.mainFrame }
  const calls: unknown[] = []
  const record = async (...args: unknown[]) => { calls.push(args) }
  new ForensicsIpc({ handle: (key: string, fn: any) => handlers.set(key, fn) } as never,
    { getServer: record, putServer: record, postServer: record } as never, { getCurrent: () => ({ webContents: sender }) } as never).register()
  const settings = { rankThreshold: 40, activeMonths: 3 }
  for (const [op, value] of Object.entries({ list: 2, settings: undefined, saveSettings: settings, makeWanted: 12 })) {
    const invoke = handlers.get(`server:forensics:rankAbuse:${op}`)!
    await assert.rejects(invoke({ ...event, senderFrame: {} }, value))
    if (op !== `settings`) await assert.rejects(invoke(event, -1))
    await invoke(event, value)
  }
  assert.deepEqual(calls, [[`/forensics/rank-abuse`, { page: 2 }], [`/forensics/rank-abuse/settings`],
    [`/forensics/rank-abuse/settings`, settings], [`/forensics/rank-abuse/players/12/wanted`, {}]])
})

test(`forensics IPC forwards only exact read paths and valid IDs from the main frame`, async () => {
  const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
  const calls: string[] = []
  const frame = {}
  const sender = { mainFrame: frame }
  const event = { sender, senderFrame: frame }
  const result = { ok: false, status: 403, data: { ok: false, error: { code: `FORBIDDEN` } } }
  new ForensicsIpc({ handle: (name: string, handler: any) => handlers.set(name, handler) } as never,
    { getServer: async (path: string) => { calls.push(path); return result } } as never,
    { getCurrent: () => ({ webContents: sender }) } as never).register()
  assert.equal(await handlers.get(`server:forensics:alt:vectors`)!(event), result)
  assert.equal(await handlers.get(`server:forensics:alt:ping`)!(event, 7), result)
  assert.equal(await handlers.get(`server:forensics:alt:triangulate`)!(event, 7), result)
  assert.deepEqual(calls, [`/forensics/alt/vectors`, `/forensics/alt/players/7/vectors/ping`, `/forensics/alt/players/7/vectors/triangulate`])
  for (const operation of [`ping`, `triangulate`]) for (const id of [0, -1, 1.5, `7`, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, { isSuperadmin: true }]) {
    await assert.rejects(() => handlers.get(`server:forensics:alt:${operation}`)!(event, id))
  }
  for (const operation of [`vectors`, `ping`, `triangulate`]) for (const invalid of [{ sender: {}, senderFrame: frame }, { sender, senderFrame: {} }, { sender }]) {
    await assert.rejects(() => handlers.get(`server:forensics:alt:${operation}`)!(invalid, 7))
  }
  assert.equal(calls.length, 3)
})
