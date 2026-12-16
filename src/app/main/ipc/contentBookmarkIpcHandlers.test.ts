import assert from 'node:assert/strict'
import test from 'node:test'
import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'
import { registerContentBookmarkIpcHandlers } from './contentBookmarkIpcHandlers'

test(`bookmark lookup validates the submitted link and uses the authenticated server connection`, async () => {
  const handlers = new Map<string, (event: unknown, url: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const result = { ok: true, data: { ok: true, data: { url: `https://www.example.org/`, title: `Example` } } }
  registerContentBookmarkIpcHandlers({ handle: (name: string, handler: (event: unknown, url: unknown) => Promise<unknown>) => handlers.set(name, handler) } as unknown as IpcMain,
    { postServer: async (...args: unknown[]) => { calls.push(args)
      return result } } as unknown as HttpClient)
  const lookup = handlers.get(`server:content:bookmark`)
  assert.ok(lookup)
  await assert.rejects(lookup({}, `file:///example`))
  assert.deepEqual(calls, [])
  assert.deepEqual(await lookup({}, ` https://www.example.org `), result)
  assert.deepEqual(calls, [[`/content/bookmarks/metadata`, { url: `https://www.example.org/` }]])
})
