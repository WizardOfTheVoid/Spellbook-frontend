import assert from 'node:assert/strict'
import test from 'node:test'
import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'
import { ServerIpcHandlers } from './server-ipc-handlers'

test(`player rank IPC forwards a single validated history read`, async () => {
  const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipc = { handle: (key: string, handler: never) => handlers.set(key, handler) } as unknown as IpcMain
  const result = { ok: true, data: { days: [] } }
  const http = { getServer: async (path: string, query: unknown) => {
    calls.push({ path, query })
    return result
  } } as unknown as HttpClient
  new ServerIpcHandlers(ipc, http).register()
  const handler = handlers.get(`server:player:rank`)!
  assert.equal(await handler({}, { playerId: 9, query: { period: `7Days`, timeZone: `Europe/Oslo` } }), result)
  await assert.rejects(handler({}, { playerId: 0, query: {} }))
  await assert.rejects(handler({}, { playerId: 9, query: { period: `broken` } }))
  assert.deepEqual(calls, [{ path: `/player/9/rank`, query: { period: `7Days`, timeZone: `Europe/Oslo` } }])
})

test(`account and team IPC preserve explicit force intent and forward only account-link data`, async () => {
  const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const result = { ok: false, status: 403, data: null }
  const send = async (path: string, body: unknown) => { calls.push({ path, body })
    return result }
  const ipc = { handle: (key: string, handler: never) => handlers.set(key, handler) } as unknown as IpcMain
  new ServerIpcHandlers(ipc, { postServer: send, patchServer: send } as unknown as HttpClient).register()
  const add = handlers.get(`server:teams:add-member`)!
  await add({}, { teamId: 3, userId: 8 })
  await add({}, { teamId: 3, userId: 8, force: false })
  assert.equal(await add({}, { teamId: 3, userId: 8, force: true }), result)
  await assert.rejects(add({}, { teamId: 3, userId: 8, force: `true` }))
  const edit = handlers.get(`server:admin:users:playfab-id`)!
  assert.equal(await edit({}, { userId: 8, playfabId: `ABC123`, displayName: `Ignore`, isSuperadmin: true }), result)
  await assert.rejects(edit({}, { userId: 0, playfabId: `ABC` }))
  await assert.rejects(edit({}, { userId: 8, playfabId: null }))
  assert.deepEqual(calls, [
    { path: `/teams/3/members`, body: { userId: 8 } },
    { path: `/teams/3/members`, body: { userId: 8 } },
    { path: `/teams/3/members`, body: { userId: 8, force: true } },
    { path: `/users/8/playfab-id`, body: { playfabId: `ABC123` } }
  ])
})

test(`action event IPC forwards read filters and uses the shared cancellation endpoint`, async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipc = { handle: (key: string, handler: never) => handlers.set(key, handler) } as unknown as IpcMain
  const http = { getServer: async (path: string, query: unknown) => { calls.push({ path, query }) },
    postServer: async (path: string, body: unknown) => { calls.push({ path, body }) } } as unknown as HttpClient
  new ServerIpcHandlers(ipc, http).register()
  const actions = handlers.get(`server:actions`)!
  await actions({}, `events`, { query: `filters`, limit: 30 })
  await actions({}, `eventFilters`)
  await actions({}, `cancelEvent`, { id: 21 })
  await assert.rejects(() => actions({}, `cancelEvent`, { id: -1 }))
  assert.deepEqual(calls, [{ path: `/action-events`, query: { query: `filters`, limit: 30 } },
    { path: `/action-events/filters`, query: undefined }, { path: `/action-events/21/cancel`, body: {} }])
})

test(`server browser IPC forwards and validates derived mode filters`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipc = { handle: (key: string, handler: never) => handlers.set(key, handler) } as unknown as IpcMain
  const client = { getServer: async (path: string, query: unknown) => { calls.push({ path, query }) } } as unknown as HttpClient
  new ServerIpcHandlers(ipc, client).register()
  const list = handlers.get(`server:gameservers:list`)!
  await list({}, { mode: `Duels` })
  assert.deepEqual(calls, [{ path: `/gameservers`, query: { mode: `Duels` } }])
  await assert.rejects(list({}, { mode: `Unknown` }))
})

test(`server overview IPC validates ranges, pages, and Team-owned fields before forwarding`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipc = { handle: (key: string, handler: never) => handlers.set(key, handler) } as unknown as IpcMain
  const send = async (path: string, query: unknown) => { calls.push({ path, query }) }
  new ServerIpcHandlers(ipc, { getServer: send, patchServer: send } as unknown as HttpClient).register()
  await handlers.get(`server:gameservers:overview`)!({}, { gameServerId: 3, period: `week` })
  await handlers.get(`server:gameservers:admins`)!({}, { gameServerId: 3, offset: 50 })
  await handlers.get(`server:gameservers:update`)!({}, { gameServerId: 3, patch: { displayName: ` My server ` } })
  for (const period of [`year`, [], null]) await assert.rejects(handlers.get(`server:gameservers:overview`)!({}, { gameServerId: 3, period }))
  for (const offset of [-1, 0.1, 100001, `50`]) await assert.rejects(handlers.get(`server:gameservers:admins`)!({}, { gameServerId: 3, offset }))
  for (const key of [`clanName`, `clanTag`, `discord`, `variables`]) await assert.rejects(handlers.get(`server:gameservers:update`)!({}, { gameServerId: 3, patch: { [key]: `legacy` } }))
  assert.deepEqual(calls, [
    { path: `/gameserver/3/overview`, query: { period: `week` } },
    { path: `/gameserver/3/admins`, query: { offset: 50 } },
    { path: `/gameserver/3`, query: { displayName: `My server` } }
  ])
})

test(`team content forwards revision bodies and explicit management scope without changing normal membership requests`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const result = { ok: false, status: 409, data: null }
  const ipc = { handle: (key: string, handler: never) => handlers.set(key, handler) } as unknown as IpcMain
  const send = async (path: string, value?: unknown) => { calls.push({ path, value }); return result }
  new ServerIpcHandlers(ipc, { getServer: send, patchServer: send } as unknown as HttpClient).register()
  await handlers.get(`server:teams:list`)!({})
  await handlers.get(`server:teams:list`)!({}, { all: true })
  await handlers.get(`server:profile-owners:list`)!({})
  await handlers.get(`server:profile-owners:list`)!({}, { teamId: 4 })
  const input = { revision: 3, content: `# Rules\nBe kind` }
  assert.equal(await handlers.get(`server:teams:guidelines:save`)!({}, { teamId: 4, input }), result)
  await handlers.get(`server:teams:guidelines:history`)!({}, { teamId: 4, before: 3 })
  await assert.rejects(handlers.get(`server:teams:settings`)!({}, { teamId: 0 }))
  assert.deepEqual(calls, [
    { path: `/teams`, value: undefined }, { path: `/teams`, value: { all: `true` } },
    { path: `/profile-owners`, value: undefined }, { path: `/profile-owners`, value: { teamId: 4 } },
    { path: `/teams/4/guidelines`, value: input }, { path: `/teams/4/guidelines/history`, value: { offset: 3 } }
  ])
})

test(`Dashboard forwards only normalized scopes to fixed endpoints`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipc = { handle: (key: string, handler: never) => handlers.set(key,handler) } as unknown as IpcMain
  const client = { getServer: async (path: string, query: unknown) => { calls.push({path,query}); return {ok:true} } } as unknown as HttpClient
  new ServerIpcHandlers(ipc,client).register()
  const query = { environment: `team`, period: `1Week`, timeline: `topTeams` } as const
  await handlers.get(`server:dashboard:get`)!({}, { ...query, userId: 999, url: `/other` })
  await handlers.get(`server:dashboard:timeline`)!({}, {query,range:{start:100,end:200},maxBuckets:100})
  await assert.rejects(handlers.get(`server:dashboard:get`)!({}, {...query,teamId:3}))
  assert.deepEqual(calls,[{path:`/dashboard`,query},{path:`/dashboard/timeline`,query:{...query,start:100,end:200,maxBuckets:100}}])
})

test(`evidence comments forward video time without accepting a caller's author`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { postServer: async (path: string, body: unknown) => { calls.push({ path, body }); return { ok: true } } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const comment = handlers.get(`server:evidence:comment`)!
  await comment({}, { evidenceId: 42, body: `At the start`, positionMs: 0, authorId: 99 })
  await comment({}, { evidenceId: 42, body: `Jump`, positionMs: 31250 })
  await comment({}, { evidenceId: 43, body: `Screenshot` })
  for (const positionMs of [-1, 1.5, NaN, Infinity, `2000`, 60001]) {
    await assert.rejects(() => comment({}, { evidenceId: 42, body: `Invalid time`, positionMs }), /positionMs/u)
  }
  assert.deepEqual(calls, [
    { path: `/evidence/42/comments`, body: { body: `At the start`, positionMs: 0 } },
    { path: `/evidence/42/comments`, body: { body: `Jump`, positionMs: 31250 } },
    { path: `/evidence/43/comments`, body: { body: `Screenshot`, positionMs: null } }
  ])
})

test(`evidence links and views forward validated bodies and preserve failures`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const result = { ok: false, status: 403, data: null }
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const send = async (path: string, body: unknown) => {
    calls.push({ path, body })
    return result
  }
  const client = { patchServer: send, postServer: send } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const offenses = handlers.get(`server:evidence:offenses`)!
  const views = handlers.get(`server:evidence:view`)!
  const sessionId = `b168d9ef-e253-4a3c-bfc8-0b82ef7bd730`
  assert.equal(await offenses({}, { evidenceId: 42, offenseIds: [2, 3], userId: 99 }), result)
  assert.equal(await offenses({}, { evidenceId: 42, offenseIds: [] }), result)
  assert.equal(await views({}, { evidenceId: 42, sessionId, watchedMs: 2000, viewCount: 99 }), result)
  for (const offenseIds of [[0], [2, 2], [`2`], Array.from({ length: 101 }, (_, index) => index + 1)]) {
    await assert.rejects(() => offenses({}, { evidenceId: 42, offenseIds }), /offense/u)
  }
  await assert.rejects(() => offenses({}, { evidenceId: 0, offenseIds: [] }), /evidenceId/u)
  await assert.rejects(() => views({}, { evidenceId: 42, sessionId, watchedMs: 1999 }), /view/u)
  await assert.rejects(() => views({}, { evidenceId: 42, sessionId: `bad`, watchedMs: 2000 }), /view/u)
  assert.deepEqual(calls, [
    { path: `/evidence/42/offenses`, body: { offenseIds: [2, 3] } },
    { path: `/evidence/42/offenses`, body: { offenseIds: [] } },
    { path: `/evidence/42/views`, body: { sessionId, watchedMs: 2000 } }
  ])
})

test(`evidence deletion validates selected IDs and preserves backend permission failures`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const paths: string[] = []
  const failure = { ok: false, status: 403, data: null }
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { deleteServer: async (path: string) => { paths.push(path); return failure } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  assert.equal(await handlers.get(`server:evidence:delete`)!({}, { evidenceId: 42, isSuperadmin: true }), failure)
  assert.equal(await handlers.get(`server:evidence:delete-comment`)!({}, { evidenceId: 42, commentId: 7, authorId: 3 }), failure)
  await assert.rejects(() => handlers.get(`server:evidence:delete`)!({}, { evidenceId: -1 }), /evidenceId/u)
  await assert.rejects(() => handlers.get(`server:evidence:delete-comment`)!({}, { evidenceId: 42, commentId: 0 }), /commentId/u)
  assert.deepEqual(paths, [`/evidence/42`, `/evidence/42/comments/7`])
})

test(`duplicate preflight forwards the selected signature without an upload`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { postServer: async (path: string, body: unknown) => { calls.push({ path, body }); return { ok: true } } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()

  await handlers.get(`server:evidence:check-duplicates`)!({}, { originalByteSize: 42, originalSha256: `a`.repeat(64), playerId: 99 })
  await assert.rejects(() => handlers.get(`server:evidence:check-duplicates`)!({}, { originalByteSize: -1, originalSha256: `a`.repeat(64) }), /signature/u)
  assert.deepEqual(calls, [{ path: `/evidence/duplicates/check`, body: { originalByteSize: 42, originalSha256: `a`.repeat(64) } }])
})

test(`player enrichment forwards validated player IDs to its dedicated endpoint`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const result = { ok: true, data: { enrichedPlayerIds: [1] } }
  const client = { postServer: async (path: string, body: unknown) => {
    calls.push({ path, body })
    return result
  } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const handler = handlers.get(`server:players:enrich`)!
  assert.equal(await handler({}, { playfabIds: [` P1 `, `P1`], userId: 99 }), result)
  await assert.rejects(() => handler({}, { playfabIds: [] }), /playfabIds/u)
  assert.deepEqual(calls, [{ path: `/players/enrich`, body: { playfabIds: [`P1`] } }])
})

test(`team server claims forward one explicit batch and reject invalid team IDs`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const result = { ok: true, status: 204 }
  const client = { patchServer: async (path: string, body: unknown) => {
    calls.push({ path, body })
    return result
  } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const handler = handlers.get(`server:teams:servers:update`)!
  const input = { claimServerIds: [3, 4], unclaimServerIds: [7] }
  assert.equal(await handler({}, { teamId: 8, input, userId: 999 }), result)
  for (const teamId of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(() => handler({}, { teamId, input }), /teamId/u)
  }
  assert.deepEqual(calls, [{ path: `/teams/8/servers`, body: input }])
})

test(`profile enablement validates its input and cannot forward another user's identity`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { patchServer: async (path: string, body: unknown) => { calls.push({ path, body }) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const handler = handlers.get(`server:profiles:set-enabled`)
  assert.ok(handler)
  await handler({}, { owner: { type: `team`, id: 8 }, profileId: 12, isEnabled: false, userId: 77 })
  await assert.rejects(() => handler({}, { owner: { type: `user`, id: 1 }, profileId: 12, isEnabled: `false` }), /isEnabled/u)
  await assert.rejects(() => handler({}, { owner: { type: `team`, id: 8 }, profileId: 0, isEnabled: true }), /profileId/u)
  assert.deepEqual(calls, [{ path: `/profile-owners/team/8/server-profiles/12/preference`, body: { isEnabled: false } }])
})

test(`server roster IPC validates the server ID and uses the authorized read endpoint`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: string[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { getServer: async (path: string) => { calls.push(path) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const handler = handlers.get(`server:gameservers:players`)!
  await handler({}, { gameServerId: 3 })
  await assert.rejects(() => handler({}, { gameServerId: -1 }), /gameServerId/u)
  assert.deepEqual(calls, [`/gameserver/3/players`])
})

test(`pending request count IPC uses the account endpoint without caller supplied identity`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: string[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { getServer: async (path: string) => { calls.push(path) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  await handlers.get(`server:teams:pending-count`)!({}, { userId: 77, isSuperadmin: true })
  assert.deepEqual(calls, [`/teams/requests/count`])
})

test(`Discord queue IPC forwards only a valid cursor to a read endpoint`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { getServer: async (path: string, query: unknown) => { calls.push({ path, query }) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const handler = handlers.get(`server:admin:discord:queue`)!
  await handler({}, { beforeId: 42, ignored: true })
  await assert.rejects(() => handler({}, { beforeId: -1 }), /beforeId/u)
  assert.deepEqual(calls, [{ path: `/discord/broadcasts/queue`, query: { beforeId: 42 } }])
})

test(`Discord admin IPC keeps broadcast, selected guild and release operations distinct`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const result = { ok: true, data: { batchId: `batch`, targets: 1 } }
  const ipcMain = { handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => handlers.set(channel, handler) } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string) => { calls.push({ path }) },
    postServer: async (path: string, body: unknown) => {
      calls.push({ path, body })
      return result
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()
  const body = { title: `News`, description: `Message` }
  const targeted = { ...body, guildId: `123456789012345678` }
  await handlers.get(`server:admin:discord:guilds`)!({})
  await handlers.get(`server:admin:discord:latest-release`)!({})
  assert.equal(await handlers.get(`server:admin:discord:broadcast`)!({}, body), result)
  await handlers.get(`server:admin:discord:send`)!({}, targeted)
  await handlers.get(`server:admin:discord:broadcast-release`)!({}, { version: `1.2.3` })
  assert.deepEqual(calls, [
    { path: `/discord/broadcasts/guilds` }, { path: `/discord/broadcasts/latest-release` },
    { path: `/discord/broadcasts`, body }, { path: `/discord/broadcasts/guild`, body: targeted },
    { path: `/discord/broadcasts/latest-release`, body: { version: `1.2.3` } }
  ])
})

test(`maps Discord team state and unlink to the selected team`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string) => { calls.push({ method: `GET`, path }) },
    deleteServer: async (path: string) => { calls.push({ method: `DELETE`, path }) }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get(`server:teams:discord`)?.({}, { teamId: 8 })
  await handlers.get(`server:teams:discord:unlink`)?.({}, { teamId: 8 })

  assert.deepEqual(calls, [
    { method: `GET`, path: `/teams/8/discord` },
    { method: `DELETE`, path: `/teams/8/discord` }
  ])
})

test(`maps team deletion to the exact server route and returns backend failures`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const backendFailure = { ok: false, status: 403, statusText: `Forbidden`, data: null }
  const calls: string[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => handlers.set(channel, handler)
  } as unknown as IpcMain
  const httpClient = {
    deleteServer: async (path: string) => {
      calls.push(path)
      return backendFailure
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  const result = await handlers.get(`server:teams:delete`)?.({}, { teamId: 8 })

  assert.deepEqual(calls, [`/teams/8`])
  assert.equal(result, backendFailure)
})

test(`rejects invalid team deletion ids before issuing a request`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  let calls = 0
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => handlers.set(channel, handler)
  } as unknown as IpcMain
  const httpClient = {
    deleteServer: async () => {
      calls += 1
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  for (const teamId of [undefined, 0, -1, 1.5, `invalid`]) {
    await assert.rejects(
      () => handlers.get(`server:teams:delete`)?.({}, { teamId }) as Promise<unknown>,
      /teamId must be a positive integer\./
    )
  }
  assert.equal(calls, 0)
})

test(`maps admin Wanted permission and team reads to exact server routes`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => handlers.set(channel, handler)
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string) => { calls.push([`GET`, path]); return { ok: true } },
    patchServer: async (path: string, body: unknown) => { calls.push([`PATCH`, path, body]); return { ok: true } }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get(`server:admin:users:wanted-permission`)?.({}, { userId: 7, enabled: false })
  await handlers.get(`server:admin:users:release-permission`)?.({}, { userId: 7, enabled: true })
  await handlers.get(`server:admin:users:account-enabled`)?.({}, { userId: 7, enabled: true })
  await handlers.get(`server:admin:teams:list`)?.({})
  await handlers.get(`server:admin:users:activity`)?.({}, { userId: 7 })
  await handlers.get(`server:admin:teams:members`)?.({}, { teamId: 3 })

  assert.deepEqual(calls, [
    [`PATCH`, `/users/7/wanted-permission`, { enabled: false }],
    [`PATCH`, `/users/7/release-permission`, { enabled: true }],
    [`PATCH`, `/users/7/account-enabled`, { enabled: true }],
    [`GET`, `/admin/teams`],
    [`GET`, `/users/7/activity`],
    [`GET`, `/admin/teams/3/members`]
  ])
  await assert.rejects(
    () => handlers.get(`server:admin:users:wanted-permission`)?.({}, { userId: 7, enabled: `false` }) as Promise<unknown>
  )
  await assert.rejects(
    () => handlers.get(`server:admin:users:account-enabled`)?.({}, { userId: 7, enabled: `true` }) as Promise<unknown>
  )
  await assert.rejects(
    () => handlers.get(`server:admin:users:release-permission`)?.({}, { userId: 7, enabled: `true` }) as Promise<unknown>
  )
})

test('maps notification IPC controls to the exact server API routes', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: 'GET', path, ...(query ? { query } : {}) })
      return { ok: true }
    },
    patchServer: async (path: string, body: unknown) => {
      calls.push({ method: 'PATCH', path, body })
      return { ok: true }
    },
    deleteServer: async (path: string) => {
      calls.push({ method: 'DELETE', path })
      return { ok: true }
    },
    postServer: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get('server:notifications:list')?.({}, { afterId: 12 })
  await handlers.get(`server:notifications:list`)?.({}, { beforeId: 12 })
  await handlers.get(`server:notifications:delete-all`)?.({})
  await handlers.get('server:notifications:set-read')?.({}, { notificationId: 7, read: true })
  await handlers.get(`server:notifications:mark-all-read`)?.({}, undefined)
  await handlers.get('server:notifications:delete')?.({}, { notificationId: 7 })
  await handlers.get('server:admin:notification-tests:create')?.({}, { tone: 'warning' })
  const customNotification = { audience: `teams`, recipientIds: [3, 4], title: `Update`, description: `Tonight's event` }
  await handlers.get(`server:admin:notifications:send`)?.({}, customNotification)

  assert.deepEqual(calls, [
    { method: 'GET', path: '/notifications', query: { afterId: 12 } },
    { method: `GET`, path: `/notifications`, query: { beforeId: 12 } },
    { method: `DELETE`, path: `/notifications` },
    { method: 'PATCH', path: '/notifications/7/read', body: { read: true } },
    { method: `PATCH`, path: `/notifications/read`, body: {} },
    { method: 'DELETE', path: '/notifications/7' },
    { method: 'POST', path: '/admin/notification-tests/warning', body: {} },
    { method: `POST`, path: `/admin/notifications`, body: customNotification }
  ])
})

test(`outgoing invitation reads and cancellation validate IDs before HTTP`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  new ServerIpcHandlers({ handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => handlers.set(channel, handler) } as unknown as IpcMain, {
    getServer: async (path: string) => { calls.push([`GET`, path])
      return { ok: true } },
    deleteServer: async (path: string) => { calls.push([`DELETE`, path])
      return { ok: true } }
  } as unknown as HttpClient).register()
  await handlers.get(`server:teams:invitations`)?.({}, { teamId: 3 })
  await handlers.get(`server:teams:cancel-invitation`)?.({}, { teamId: 3, invitationId: 7 })
  assert.deepEqual(calls, [[`GET`, `/teams/3/invitations`], [`DELETE`, `/teams/3/invitations/7`]])
  for (const invitationId of [undefined, 0, -1, `invalid`]) await assert.rejects(async () => handlers.get(`server:teams:cancel-invitation`)?.({}, { teamId: 3, invitationId }))
  assert.equal(calls.length, 2)
})

test('rejects invalid notification ids and test tones before issuing requests', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  let calls = 0
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async () => {
      calls += 1
      return { ok: true }
    },
    patchServer: async () => {
      calls += 1
      return { ok: true }
    },
    deleteServer: async () => {
      calls += 1
      return { ok: true }
    },
    postServer: async () => {
      calls += 1
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  for (const notificationId of [undefined, 0, -1, 1.5, 'invalid']) {
    await assert.rejects(
      () => handlers.get('server:notifications:set-read')?.({}, { notificationId, read: true }) as Promise<unknown>,
      /notificationId must be a positive integer\./
    )
    await assert.rejects(
      () => handlers.get('server:notifications:delete')?.({}, { notificationId }) as Promise<unknown>,
      /notificationId must be a positive integer\./
    )
  }
  for (const tone of [undefined, 'info', 'WARNING', 3]) {
    await assert.rejects(
      () => handlers.get('server:admin:notification-tests:create')?.({}, { tone }) as Promise<unknown>,
      /tone must be success, error, warning, or custom\./
    )
  }
  assert.equal(calls, 0)
})

test('maps one validated player query onto the server API', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: 'GET', path, query })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get('server:players:list')?.({}, {
    page: 2,
    include: ['P1', 'P2', 'P1'],
    search: ' MAGIC ',
    searchMode: `historic`,
    active: true,
    maxRank: 100,
    minPlaytimeHours: 100,
    maxPlaytimeHours: 10000,
    newAccounts: true,
    banned: true,
    sortBy: 'rank',
    sortOrder: 'asc'
  })

  assert.deepEqual(calls, [{
    method: 'GET',
    path: '/players',
    query: {
      page: 2,
      include: 'P1,P2',
      search: 'MAGIC',
      searchMode: `historic`,
      active: '1',
      maxRank: 100,
      minPlaytimeHours: 100,
      maxPlaytimeHours: 10000,
      newAccounts: '1',
      banned: '1',
      sortBy: 'rank',
      sortOrder: 'asc'
    }
  }])
  await assert.rejects(() => handlers.get('server:players:list')?.({}, { page: 0 }) as Promise<unknown>)
})

test(`maps validated server list and singular reads onto the server API`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: `GET`, path, ...(query && Object.keys(query as object).length > 0 ? { query } : {}) })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get(`server:gameservers:list`)?.({}, {
    page: 2,
    search: ` Duel `,
    official: false,
    minSlots: 20,
    maxSlots: 64,
	minPlayers: 2,
	maxPlayers: 40,
	duels: true,
	yours: true,
	includeMainMenu: false,
    deleted: `all`,
    sortBy: `players`,
    sortOrder: `asc`
  })
  await handlers.get(`server:gameservers:list`)?.({}, { official: null })
  await handlers.get(`server:gameservers:filter-options`)?.({})
  await handlers.get(`server:gameservers:get`)?.({}, { gameServerId: 7 })

  assert.deepEqual(calls, [
    {
      method: `GET`,
      path: `/gameservers`,
      query: {
        page: 2,
        search: `Duel`,
        official: `0`,
        minSlots: 20,
        maxSlots: 64,
		minPlayers: 2,
		maxPlayers: 40,
		duels: `1`,
		yours: `1`,
		includeMainMenu: `0`,
        deleted: `all`,
        sortBy: `players`,
        sortOrder: `asc`
      }
    },
    { method: `GET`, path: `/gameservers`, query: { official: `unknown` } },
	{ method: `GET`, path: `/gameservers/filter-options` },
    { method: `GET`, path: `/gameserver/7` }
  ])

  await assert.rejects(
    () => handlers.get(`server:gameservers:list`)?.({}, { minSlots: 65, maxSlots: 64 }) as Promise<unknown>
  )
  assert.equal(calls.length, 4)
})

test(`game server profile IPC forwards the A2S opt-in and rejects nonboolean values`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { getServer: async (path: string, query?: unknown) => { calls.push({ path, query }) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const handler = handlers.get(`server:gameservers:get`)!
  await handler({}, { gameServerId: 7, a2s: true, host: `ignored` })
  await handler({}, { gameServerId: 8 })
  await assert.rejects(() => handler({}, { gameServerId: 7, a2s: `true` }), /a2s/u)
  assert.deepEqual(calls, [
    { path: `/gameserver/7`, query: { a2s: `true` } },
    { path: `/gameserver/8`, query: {} }
  ])
})

test(`server variable updates are no longer exposed through IPC`, () => {
  const handlers = new Map<string, unknown>()
  const ipcMain = { handle: (channel: string, handler: unknown) => handlers.set(channel, handler) } as unknown as IpcMain
  new ServerIpcHandlers(ipcMain, {} as HttpClient).register()
  assert.equal(handlers.has(`server:gameservers:variables:update`), false)
})

test('maps tick action IPC controls to the admin server routes', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: 'GET', path, ...(query ? { query } : {}) })
      return { ok: true }
    },
    postServer: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get('server:admin:tick-actions:list')?.({})
  await handlers.get('server:admin:tick-actions:start')?.({}, { action: 'leaderboard' })
  await handlers.get(`server:admin:tick-actions:start`)?.({}, { action: `cleanup` })
  await handlers.get(`server:admin:tick-actions:start`)?.({}, { action: `normalizePlayerNames` })
  await handlers.get(`server:admin:tick-actions:start`)?.({}, { action: `enrichEmptyPlayers` })
  await handlers.get(`server:admin:tick-actions:start`)?.({}, { action: `rankAbuseScan` })
  for (const control of [`start`, `stop`, `resume`]) {
    await handlers.get(`server:admin:tick-actions:${control}`)?.({}, { action: `leaderboardXpGaps` })
  }
  await handlers.get(`server:admin:tick-actions:start`)?.({}, { action: `playerSearch` })
  await handlers.get('server:admin:tick-actions:stop')?.({}, { action: 'leaderboard' })
  await handlers.get('server:admin:tick-actions:resume')?.({}, { action: 'leaderboard' })
  await handlers.get('server:admin:tick-action-logs:list')?.({}, { runId: 12, afterId: 30 })

  assert.deepEqual(calls, [
    { method: 'GET', path: '/admin/tick-actions' },
    { method: 'POST', path: '/admin/tick-actions/leaderboard/start', body: {} },
    { method: `POST`, path: `/admin/tick-actions/cleanup/start`, body: {} },
    { method: `POST`, path: `/admin/tick-actions/normalizePlayerNames/start`, body: {} },
    { method: `POST`, path: `/admin/tick-actions/enrichEmptyPlayers/start`, body: {} },
    { method: `POST`, path: `/admin/tick-actions/rankAbuseScan/start`, body: {} },
    ...[`start`, `stop`, `resume`].map(control => ({
      method: `POST`, path: `/admin/tick-actions/leaderboardXpGaps/${control}`, body: {}
    })),
    { method: `POST`, path: `/admin/tick-actions/playerSearch/start`, body: {} },
    { method: 'POST', path: '/admin/tick-actions/leaderboard/stop', body: {} },
    { method: 'POST', path: '/admin/tick-actions/leaderboard/resume', body: {} },
    { method: 'GET', path: '/admin/tick-action-runs/12/logs', query: { afterId: 30 } }
  ])

  const start = handlers.get(`server:admin:tick-actions:start`)!
  const before = calls.length
  await assert.rejects(async () => start({}, { action: `unknown` }), /action must be/)
  assert.equal(calls.length, before)
})

test('maps cached and forced player profile IPC calls separately', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string) => {
      calls.push({ method: 'GET', path })
      return { ok: true }
    },
    postServer: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get('server:player:by-playfab')?.({}, { playfabId: 'P300' })
  await handlers.get('server:player:refresh-by-playfab')?.({}, { playfabId: 'P300' })
  await handlers.get(`server:player:visit-by-playfab`)?.({}, { playfabId: `P/300` })

  assert.deepEqual(calls, [
    { method: 'GET', path: '/players/by-playfab/P300' },
    { method: 'POST', path: '/players/by-playfab/P300/refresh', body: {} },
    { method: `POST`, path: `/players/by-playfab/P%2F300/visit`, body: {} }
  ])
})

test(`player timeline IPC forwards bounded read pages without caller identity`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { getServer: async (path: string, query: unknown) => { calls.push({ path, query }) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const timeline = handlers.get(`server:player:timeline`)!

  await timeline({}, { playerId: 42, limit: 20, before: `cursor`, userId: 99 })
  await timeline({}, { playerId: 42 })
  await timeline({}, { playerId: 42, limit: 101 })
  await assert.rejects(() => timeline({}, { playerId: 0 }), /playerId/u)
  assert.deepEqual(calls, [
    { path: `/player/42/history`, query: { limit: 20, before: `cursor` } },
    { path: `/player/42/history`, query: { limit: 30 } },
    { path: `/player/42/history`, query: { limit: 100 } }
  ])
})

test('maps the complete player query onto the Wanted server API', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: 'GET', path, query })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get('server:wanted:list')?.({}, {
    page: 3,
    include: ['P1', 'P2'],
    search: ' MAGIC ',
    isOnline: false,
    active: true,
    minRank: 10,
    maxRank: 100,
    minOffenses: 2,
    minPlaytimeHours: 5,
    maxPlaytimeHours: 500,
    newAccounts: false,
    banned: true,
    sortBy: 'accountCreated',
    sortOrder: 'desc',
    createdAfter: '2026-01-01',
    createdBefore: '2026-08-26',
    lastSeenAfter: '2026-08-29',
    lastSeenBefore: '2026-09-27'
  })

  assert.deepEqual(calls, [{
    method: 'GET',
    path: '/wanted',
    query: {
      page: 3,
      include: 'P1,P2',
      search: 'MAGIC',
      isOnline: '0',
      active: '1',
      minRank: 10,
      maxRank: 100,
      minOffenses: 2,
      minPlaytimeHours: 5,
      maxPlaytimeHours: 500,
      newAccounts: '0',
      banned: '1',
      sortBy: 'accountCreated',
      sortOrder: 'desc',
      createdAfter: '2026-01-01',
      createdBefore: '2026-08-26',
      lastSeenAfter: '2026-08-29',
      lastSeenBefore: '2026-09-27'
    }
  }])
})

test('maps player action and related unban channels onto the server API', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: 'GET', path, ...(query ? { query } : {}) })
      return { ok: true }
    },
    postServer: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get('server:player-actions:list')?.({}, {
    playerId: 42,
    limit: '50',
    offset: '200',
    actionType: 'ban'
  })
  await handlers.get('server:player-actions:get')?.({}, { playerId: 42, actionId: 9 })
  await handlers.get('server:player-actions:unban')?.({}, {
    playerId: 42,
    actionId: 9,
    input: { gameServerId: 3, reason: 'Manual review' }
  })
  assert.deepEqual(calls, [
    { method: 'GET', path: '/player/42/actions', query: { limit: 50, offset: 200, actionType: 'ban' } },
    { method: 'GET', path: '/player/42/actions/9' },
    { method: 'POST', path: '/player/42/actions/9/unban', body: { gameServerId: 3, reason: 'Manual review' } }
  ])
})

test(`maps player-owned notes and user references onto the server API`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => handlers.set(channel, handler)
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: `GET`, path, ...(query ? { query } : {}) })
      return { ok: true }
    },
    postServer: async (path: string, body: unknown) => {
      calls.push({ method: `POST`, path, body })
      return { ok: true }
    },
    patchServer: async (path: string, body: unknown) => {
      calls.push({ method: `PATCH`, path, body })
      return { ok: true }
    },
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get(`server:player-notes:list`)?.({}, { playerId: 42, limit: 200, offset: 0 })
  await handlers.get(`server:player-notes:create`)?.({}, {
    playerId: 42,
    input: { content: `#[action:9] reviewed`, scope: `admins` },
  })
  await handlers.get(`server:player-notes:update`)?.({}, {
    playerId: 42,
    noteId: 3,
    input: { scope: `public` },
  })
  await handlers.get(`server:user-references:list`)?.({}, { limit: 200, offset: 0 })
  await handlers.get(`server:user-references:get`)?.({}, { userId: 7 })

  assert.deepEqual(calls, [
    { method: `GET`, path: `/player/42/notes`, query: { limit: 200, offset: 0 } },
    { method: `POST`, path: `/player/42/notes`, body: { content: `#[action:9] reviewed`, scope: `admins` } },
    { method: `PATCH`, path: `/player/42/notes/3`, body: { scope: `public` } },
    { method: `GET`, path: `/users/references`, query: { limit: 200, offset: 0 } },
    { method: `GET`, path: `/users/references/7` },
  ])
})

test('maps by-PlayFab action and unrelated unban audits without legacy offense aliases', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    postServer: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  const action = {
    playfabId: 'PLAYER_1',
    playerName: 'Alice',
    gameServerId: 3,
    actionType: 'ban',
    offenseType: 'hacker',
    duration: null,
    reason: 'Evidence',
    scope: 'global'
  }
  const unban = {
    playfabId: 'PLAYER_1',
    playerName: 'Alice',
    gameServerId: 3,
    reason: 'Appeal accepted'
  }

  await handlers.get('server:player-actions:record-by-playfab')?.({}, action)
  await handlers.get('server:player-actions:record-unban-by-playfab')?.({}, unban)

  assert.deepEqual(calls, [
    { method: 'POST', path: '/player-actions/by-playfab', body: action },
    { method: 'POST', path: '/player-actions/unban-by-playfab', body: unban }
  ])
  assert.equal(handlers.has('server:player-offenses:list'), false)
  assert.equal(handlers.has('server:offenses:record-by-playfab'), false)
})

test('rejects invalid player and action ids before issuing player-action requests', async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  let calls = 0
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async () => {
      calls += 1
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()
  const listActions = handlers.get('server:player-actions:list')
  const getAction = handlers.get('server:player-actions:get')

  for (const playerId of [undefined, 0, -1, 1.5, 'invalid']) {
    await assert.rejects(
      () => listActions?.({}, { playerId }) as Promise<unknown>,
      /playerId must be a positive integer\./
    )
  }
  for (const actionId of [undefined, 0, -1, 1.5, 'invalid']) {
    await assert.rejects(
      () => getAction?.({}, { playerId: 42, actionId }) as Promise<unknown>,
      /actionId must be a positive integer\./
    )
  }
  assert.equal(calls, 0)
})

test(`maps Wanted controls and allowlisted audit filters exactly`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  const calls: unknown[] = []
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async (path: string, query?: unknown) => {
      calls.push({ method: `GET`, path, ...(query ? { query } : {}) })
      return { ok: true }
    },
    postServer: async (path: string, body: unknown) => {
      calls.push({ method: `POST`, path, body })
      return { ok: true }
    },
    patchServer: async (path: string, body: unknown) => {
      calls.push({ method: `PATCH`, path, body })
      return { ok: true }
    },
    deleteServer: async (path: string) => {
      calls.push({ method: `DELETE`, path })
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  await handlers.get(`server:wanted:get`)?.({}, { playerId: 42 })
  await handlers.get(`server:wanted:create`)?.({}, {
    playfabId: `PLAYER_1`,
    mock: true,
    source: `Community report`,
    authorId: 999
  })
  await handlers.get(`server:wanted:revert`)?.({}, {
    playerId: 42,
    sourceActionId: 9,
    autoban: true
  })
  await handlers.get(`server:wanted:remove`)?.({}, { playerId: 42 })
  await handlers.get(`server:admin:audit-logs:list`)?.({}, {
    beforeId: 100,
    eventType: `wanted.executed`,
    actorId: 17,
    targetType: `player`,
    targetId: `42`,
    gameServerId: 7,
    outcome: `success`,
    createdFrom: `2026-08-01T00:00:00.000Z`,
    createdTo: `2026-08-31T23:59:59.999Z`,
    limit: 50,
    injected: `discard me`
  })

  assert.deepEqual(calls, [
    { method: `GET`, path: `/wanted/42` },
    {
      method: `POST`,
      path: `/wanted`,
      body: { playfabId: `PLAYER_1`, mock: true, source: `Community report` }
    },
    { method: `POST`, path: `/wanted/42/revert`, body: { sourceActionId: 9 } },
    { method: `DELETE`, path: `/wanted/42` },
    {
      method: `GET`,
      path: `/admin/audit-logs`,
      query: {
        beforeId: 100,
        eventType: `wanted.executed`,
        actorId: 17,
        targetType: `player`,
        targetId: `42`,
        gameServerId: 7,
        outcome: `success`,
        createdFrom: `2026-08-01T00:00:00.000Z`,
        createdTo: `2026-08-31T23:59:59.999Z`,
        limit: 50
      }
    }
  ])
})

test(`rejects invalid Wanted bridge IDs before any request`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => unknown>()
  let calls = 0
  const ipcMain = {
    handle: (channel: string, handler: (_event: unknown, payload?: unknown) => unknown) => {
      handlers.set(channel, handler)
    }
  } as unknown as IpcMain
  const httpClient = {
    getServer: async () => {
      calls += 1
      return { ok: true }
    },
    postServer: async () => {
      calls += 1
      return { ok: true }
    },
    patchServer: async () => {
      calls += 1
      return { ok: true }
    },
    deleteServer: async () => {
      calls += 1
      return { ok: true }
    }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, httpClient).register()

  for (const [channel, payload] of [
    [`server:wanted:get`, { playerId: 0 }],
    [`server:wanted:revert`, { playerId: 42, sourceActionId: 0 }],
    [`server:wanted:remove`, { playerId: -1 }],
    [`server:player-notes:update`, { playerId: 42, noteId: 0, input: { scope: `me` } }],
    [`server:admin:audit-logs:list`, { actorId: 0 }]
  ] as const) {
    await assert.rejects(() => handlers.get(channel)?.({}, payload) as Promise<unknown>, /positive integer/)
  }

  await assert.rejects(
    () => handlers.get(`server:wanted:create`)?.({}, { playfabId: ``, mock: false }) as Promise<unknown>,
    /required/
  )

  await assert.rejects(
    () => handlers.get(`server:wanted:create`)?.({}, { playfabId: `P1`, source: 3 }) as Promise<unknown>,
    /source must be a string/u
  )

  assert.equal(calls, 0)
})
test(`team management IPC validates IDs and forwards only the intended fields`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { patchServer: async (path: string, body: unknown) => { calls.push({ path, body }) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const rename = handlers.get(`server:teams:rename`)!
  const transfer = handlers.get(`server:teams:transfer-ownership`)!
  await rename({}, { teamId: 3, name: `Knights`, ownerUserId: 99 })
  await transfer({}, { teamId: 3, userId: 9, isSuperadmin: true })
  await assert.rejects(() => rename({}, { teamId: 0, name: `Knights` }), /teamId/u)
  await assert.rejects(() => transfer({}, { teamId: 3, userId: -1 }), /userId/u)
  assert.deepEqual(calls, [
    { path: `/teams/3`, body: { name: `Knights` } },
    { path: `/teams/3/ownership`, body: { userId: 9 } },
  ])
})
test(`notification recovery forwards the view and validates restore IDs`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = {
    getServer: async (...args: unknown[]) => { calls.push(args) },
    postServer: async (...args: unknown[]) => { calls.push(args) }
  } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  await handlers.get(`server:notifications:list`)!({}, { visibility: `deleted`, beforeId: 42, userId: 999 })
  const restore = handlers.get(`server:notifications:restore`)
  assert.ok(restore)
  await restore({}, { notificationId: 7, userId: 999 })
  assert.deepEqual(calls, [[`/notifications`, { visibility: `deleted`, beforeId: 42 }], [`/notifications/7/restore`, {}]])
  await assert.rejects(restore({}, { notificationId: 0 }), /notificationId/u)
  await assert.rejects(handlers.get(`server:notifications:list`)!({}, { visibility: `deleted`, afterId: 1 }), /cursor|afterId/u)
  await assert.rejects(handlers.get(`server:notifications:list`)!({}, { visibility: `all` }), /visibility/u)
})

test(`team invitation decisions validate IDs and forward only consent`, async () => {
  const handlers = new Map<string, (_event: unknown, payload?: unknown) => Promise<unknown>>()
  const calls: unknown[] = []
  const ipcMain = { handle: (channel: string, handler: never) => handlers.set(channel, handler) } as unknown as IpcMain
  const client = { patchServer: async (...args: unknown[]) => { calls.push(args) } } as unknown as HttpClient
  new ServerIpcHandlers(ipcMain, client).register()
  const decide = handlers.get(`server:teams:decide-invitation`)
  assert.ok(decide)
  await decide({}, { teamId: 3, invitationId: 7, decision: `accept`, userId: 99 })
  assert.deepEqual(calls, [[`/teams/3/invitations/7`, { decision: `accept` }]])
  for (const input of [{ teamId: 0, invitationId: 7, decision: `accept` }, { teamId: 3, invitationId: -1, decision: `decline` }, { teamId: 3, invitationId: 7, decision: `yes` }]) {
    await assert.rejects(decide({}, input))
  }
  assert.equal(calls.length, 1)
})
