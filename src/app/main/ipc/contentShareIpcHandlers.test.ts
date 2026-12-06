import assert from 'node:assert/strict'
import test from 'node:test'
import { registerContentShareIpcHandlers } from './contentShareIpcHandlers'
import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'

test(`content links use authenticated server calls and reject invalid tokens before a request`, async () => {
  const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
  const calls: unknown[] = []
  registerContentShareIpcHandlers({ handle: (name: string, handler: any) => handlers.set(name, handler) } as unknown as IpcMain,
    { getServer: async (...args: unknown[]) => { calls.push(args)
      return { ok: true } } } as unknown as HttpClient)
  await assert.rejects(handlers.get(`server:content:open`)!({}, `../private`))
  assert.deepEqual(calls, [])
  await handlers.get(`server:content:open`)!({}, `a`.repeat(64))
  assert.deepEqual(calls, [[`/content/shares/${`a`.repeat(64)}`]])
})
