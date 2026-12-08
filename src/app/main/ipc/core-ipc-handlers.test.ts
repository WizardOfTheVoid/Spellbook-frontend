import assert from 'node:assert/strict'
import test from 'node:test'
import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'
import { ActionBuilder } from '../core/actionBuilder'
import type { CoreCommand, CoreActionOptions } from '../../shared/coreAction'
import type { AppHealthService } from '../health/app-health-service'
import type { RequestIdFactory } from '../request-id-factory'
import { CurrentGameSnapshotStore } from '../services/currentGameSnapshotStore'
import { ManualActionAccess } from '../services/actions/manualActionAccess'
import type { ListPlayersPoller } from '../services/listPlayersPoller'
import type { OverlayActivityGuard } from '../services/overlay-activity-guard'
import type { OverlayWindowController } from '../window/overlay-window-controller'
import type { CoreCallResult } from '../types'
import { CoreIpcHandlers } from './core-ipc-handlers'
import { createGameChecks, initialGameState, type GameState } from '../../shared/gameState'
import type { GameStateService } from '../gameState/gameStateService'

type Handler = (...args: unknown[]) => unknown

test(`a missing Discord message variable returns a preparation failure without submitting input`, async () => {
  const handlers = new Map<string, Handler>()
  let submissions = 0
  let ended = 0
  new CoreIpcHandlers(
    { handle: (name: string, handler: Handler) => handlers.set(name, handler) } as unknown as IpcMain,
    { commands: new ActionBuilder(), getServer: async () => ({ ok: true, data: { ok: true, data: [] } }),
      executeAction: async () => { submissions++; return { ok: true } }
    } as unknown as HttpClient,
    {} as AppHealthService, {} as ListPlayersPoller,
    { get: () => ({ gameServerId: 7, observedAt: new Date().toISOString() }), subscribe: () => () => {} } as unknown as CurrentGameSnapshotStore,
    { next: () => `missing-link` } as unknown as RequestIdFactory,
    { beginGameCommandBatch: () => null, endGameCommandBatch: () => { ended++ } } as unknown as OverlayActivityGuard,
    {} as OverlayWindowController, { isInGameServer: () => true } as GameStateService,
    { check: async () => null }
  ).register()
  const result = await handlers.get(`core:actionRecipe`)!({}, {
    gameServerId: 7, target: { type: `server` }, context: { admin: `Admin`, serverName: `Arena`, variables: [{ key: `discord_url`, value: `` }] },
    recipe: { label: `Discord ad`, actionDomain: `server`, isEnabled: true, blockOnMissingVariables: true,
      delayMs: 0, commands: [{ commandType: `server_message`, sortOrder: 0, delayMs: 0, message: `Join [discord_url]` }] }
  }) as { result: CoreCallResult, prepared: unknown }
  assert.equal(result.result.ok, false)
  assert.equal(result.result.error?.code, `MISSING_MESSAGE_VARIABLES`)
  assert.equal(result.prepared, null)
  assert.equal(submissions, 0)
  assert.equal(ended, 1)
  assert.ok(!/RangeError|discord_url|core:actionRecipe/u.test(result.result.error?.message ?? ``))
})

type PostCall = {
  commands: CoreCommand[]
  options: CoreActionOptions
}

type CoreMessageHandlerFixture = {
  handler: Handler
  postCalls: PostCall[]
  inactiveChecks: () => number
}

function createCoreMessageHandlerFixture(inactiveResult: CoreCallResult | null = null,
  state: GameState = { ...initialGameState, available: true, running: true, connected: true }
): CoreMessageHandlerFixture {
  const handlers = new Map<string, Handler>()
  const postCalls: PostCall[] = []
  let inactiveChecks = 0

  new CoreIpcHandlers(
    { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as unknown as IpcMain,
    {
      commands: new ActionBuilder(),
      executeAction: async (commands: CoreCommand[], options: CoreActionOptions) => {
        postCalls.push({ commands, options })
        return { ok: true, status: 200, statusText: 'OK', data: { delivered: true } }
      }
    } as unknown as HttpClient,
    {} as AppHealthService,
    {} as ListPlayersPoller,
    { subscribe: () => () => undefined } as unknown as CurrentGameSnapshotStore,
    { next: (scope: string) => `test-${scope}` } as RequestIdFactory,
    {
      getInactiveGameCommandResult: () => {
        inactiveChecks += 1
        return inactiveResult
      }
    } as unknown as OverlayActivityGuard,
    {} as OverlayWindowController,
    createGameChecks(() => state) as GameStateService,
    { check: async () => null }
  ).register()

  const handler = handlers.get('core:message')
  assert.ok(handler)

  return { handler, postCalls, inactiveChecks: () => inactiveChecks }
}

test('core message forwards an admin payload through Core input', async () => {
  const { handler, postCalls, inactiveChecks } = createCoreMessageHandlerFixture()

  const result = await handler({}, { kind: 'admin', message: 'Hello' })

  assert.deepEqual(postCalls, [{
    commands: [{ type: `console`, command: `Adminsay "Hello"`, consoleKey: `NumpadSubtract`, delayMs: 0 }],
    options: { id: `test-message`, author: `user`, priority: `normal` }
  }])
  assert.equal(inactiveChecks(), 1)
  assert.deepEqual(result, { ok: true, status: 200, statusText: 'OK', data: { delivered: true } })
})

for (const [channel, payload] of [
  [`core:command`, { command: `TBSEndGame 1` }],
  [`core:commandBatch`, { commands: [{ type: `server_message`, message: `Hello`, delayMs: 0 }] }],
  [`core:message`, { kind: `server`, message: `Hello` }],
  [`core:actionRecipe`, { gameServerId: 7, target: { type: `server` }, context: { admin: `Admin`, serverName: `Server` },
    recipe: { label: `Notice`, actionDomain: `server`, isEnabled: true, blockOnMissingVariables: false,
      delayMs: 0, commands: [{ commandType: `server_message`, sortOrder: 0, delayMs: 0, message: `Hello` }] } }]
] as const) {
  test(`${channel} does not submit commands when server action access is denied`, async () => {
    const handlers = new Map<string, Handler>()
    let submissions = 0
    const denied: CoreCallResult = { ok: false, status: 403, statusText: `ACTION_EXECUTION_DENIED`, data: null,
      error: { code: `ACTION_EXECUTION_DENIED`, message: `Denied by the server` } }
    new CoreIpcHandlers(
      { handle: (name: string, handler: Handler) => handlers.set(name, handler) } as unknown as IpcMain,
      { commands: new ActionBuilder(), getServer: async () => ({ ok: true, data: { ok: true, data: [] } }),
        executeAction: async () => {
          submissions++
          return { ok: true }
        } } as unknown as HttpClient,
      {} as AppHealthService, {} as ListPlayersPoller,
      { get: () => ({ gameServerId: 7, observedAt: new Date().toISOString() }), subscribe: () => () => {} } as unknown as CurrentGameSnapshotStore,
      { next: () => `test` } as unknown as RequestIdFactory,
      { getInactiveGameCommandResult: () => null, beginGameCommandBatch: () => null, endGameCommandBatch: () => {} } as unknown as OverlayActivityGuard,
      {} as OverlayWindowController, { isInGameServer: () => true } as GameStateService,
      { check: async () => denied }
    ).register()
    const result = await handlers.get(channel)!({}, payload) as CoreCallResult | { result: CoreCallResult }
    assert.equal(submissions, 0)
    assert.equal(`result` in result ? result.result : result, denied)
  })
}

test('core message accepts server payloads', async () => {
  const { handler, postCalls } = createCoreMessageHandlerFixture()

  await handler({}, { kind: 'server', message: 'Round starts now' })

  assert.deepEqual(postCalls, [{
    commands: [{ type: `console`, command: `Serversay "Round starts now"`, consoleKey: `NumpadSubtract`, delayMs: 0 }],
    options: { id: `test-message`, author: `user`, priority: `normal` }
  }])
})

test(`player recipes do not submit input for a target outside the current roster`, async () => {
  const handlers = new Map<string, Handler>()
  const snapshots = new CurrentGameSnapshotStore()
  const player = { index: 0, name: `Player`, playfabId: `PLAYER`, rawLine: `` }
  const snapshot = { gameServerId: 7, externalId: `lobby-7`, observedAt: new Date().toISOString(),
    serverName: `Arena`, serverAddress: null, players: [], parseWarnings: [] }
  snapshots.replace(snapshot)
  const submitted: CoreCommand[][] = []
  const http = {
    authenticatedEpoch: 1,
    commands: new ActionBuilder(),
    getServer: async (path: string) => ({ ok: true, data: { ok: true, data: path === `/definitions/tag-types` ? [] : {
      canExecuteActions: true, actionExecutionReason: null, gameServer: { id: 7, externalId: `lobby-7` }
    } } }),
    executeAction: async (commands: CoreCommand[]) => {
      submitted.push(commands)
      return { ok: true, status: 200, statusText: `OK`, data: null }
    }
  } as unknown as HttpClient
  const gameState = { isInGameServer: () => true } as GameStateService
  new CoreIpcHandlers(
    { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as unknown as IpcMain,
    http, {} as AppHealthService, {} as ListPlayersPoller, snapshots,
    { next: () => `test-player` } as unknown as RequestIdFactory,
    { beginGameCommandBatch: () => null, endGameCommandBatch: () => {} } as unknown as OverlayActivityGuard,
    { sendToCurrent: () => {} } as unknown as OverlayWindowController, gameState, new ManualActionAccess(http, snapshots, gameState)
  ).register()
  const payload = { gameServerId: 7, target: { type: `player`, playfabId: `PLAYER` },
    context: { admin: `Admin`, serverName: `Arena`, player },
    recipe: { label: `Kick`, actionDomain: `player`, isEnabled: true, blockOnMissingVariables: false,
      delayMs: 0, commands: [{ commandType: `kick`, sortOrder: 0, delayMs: 0, message: `Test reason` }] } }
  const run = () => handlers.get(`core:actionRecipe`)!({}, payload) as Promise<{ result: CoreCallResult }>
  assert.equal((await run()).result.ok, false)
  assert.equal(submitted.length, 0)
  snapshots.replace({ ...snapshot, players: [player] })
  assert.equal((await run()).result.ok, true)
  assert.equal(submitted.length, 1)
})

for (const [name, changes] of Object.entries({
  stopped: { running: false },
  menu: { map: `Hastings`, playerCount: 1 },
  disconnected: { connected: false },
  unavailable: { available: false }
})) {
  test(`core message rejects ${name} game state without submitting input`, async () => {
    const { handler, postCalls } = createCoreMessageHandlerFixture(null,
      { ...initialGameState, available: true, running: true, connected: true, ...changes })

    const result = await handler({}, { kind: `server`, message: `Hello` }) as CoreCallResult

    assert.equal(result.ok, false)
    assert.equal(result.error?.code, `NOT_IN_GAME_SERVER`)
    assert.deepEqual(postCalls, [])
  })
}

test(`core message allows a connected server while the game is not focused`, async () => {
  const { handler, postCalls } = createCoreMessageHandlerFixture(null,
    { ...initialGameState, available: true, running: true, connected: true, focused: false })

  const result = await handler({}, { kind: `admin`, message: `Hello` }) as CoreCallResult

  assert.equal(result.ok, true)
  assert.equal(postCalls.length, 1)
})

test('core message rejects an invalid kind before checking activity', async () => {
  const { handler, postCalls, inactiveChecks } = createCoreMessageHandlerFixture()

  const result = await handler({}, { kind: 'warn', message: 'Hello' })

  assert.deepEqual(result, {
    ok: false,
    status: 400,
    statusText: 'INVALID_REQUEST',
    data: null,
    error: { code: 'INVALID_REQUEST', message: 'Message kind must be admin or server.' }
  })
  assert.equal(inactiveChecks(), 0)
  assert.deepEqual(postCalls, [])
})

test('core message rejects a blank message before checking activity', async () => {
  const { handler, postCalls, inactiveChecks } = createCoreMessageHandlerFixture()

  const result = await handler({}, { kind: 'admin', message: '   ' })

  assert.deepEqual(result, {
    ok: false,
    status: 400,
    statusText: 'INVALID_REQUEST',
    data: null,
    error: { code: 'INVALID_REQUEST', message: 'Message is required.' }
  })
  assert.equal(inactiveChecks(), 0)
  assert.deepEqual(postCalls, [])
})

test('core message does not call Core while the overlay is inactive', async () => {
  const inactiveResult: CoreCallResult = {
    ok: false,
    status: 409,
    statusText: 'OVERLAY_INACTIVE',
    data: null,
    error: { code: 'OVERLAY_INACTIVE', message: 'Bring the overlay to the foreground first.' }
  }
  const { handler, postCalls, inactiveChecks } = createCoreMessageHandlerFixture(inactiveResult)

  const result = await handler({}, { kind: 'admin', message: 'Hello' })

  assert.equal(result, inactiveResult)
  assert.equal(inactiveChecks(), 1)
  assert.deepEqual(postCalls, [])
})

test('native ListPlayers calls the isolated Core endpoint without a restore target', async () => {
  const handlers = new Map<string, Handler>()
  const calls: Array<{ path: string; init?: RequestInit }> = []
  const expected: CoreCallResult = {
    ok: false,
    status: 501,
    statusText: 'Not Implemented',
    data: {
      ok: false,
      requestId: 'test-native-listplayers',
      error: {
        code: 'NATIVE_LISTPLAYERS_NOT_IMPLEMENTED',
        message: 'Native ListPlayers is not implemented.'
      }
    }
  }

  new CoreIpcHandlers(
    { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as unknown as IpcMain,
    {
      callCore: async (path: string, init?: RequestInit) => {
        calls.push({ path, init })
        return expected
      }
    } as unknown as HttpClient,
    {} as AppHealthService,
    {} as ListPlayersPoller,
    { subscribe: () => () => undefined } as unknown as CurrentGameSnapshotStore,
    { next: (scope: string) => `test-${scope}` } as RequestIdFactory,
    {} as OverlayActivityGuard,
    {} as OverlayWindowController,
    {} as GameStateService,
    { check: async () => { throw new Error(`Discovery must not need a server claim`) } }
  ).register()

  const handler = handlers.get('core:nativeListPlayers')
  assert.ok(handler)

  const result = await handler()

  assert.equal(result, expected)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, '/v2/native/listplayers')
  assert.equal(calls[0].init?.method, 'POST')
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), {
    id: 'test-native-listplayers'
  })
})

test(`snapshot IPC reads state and delegates both manual refresh channels to the Main poller`, async () => {
  const handlers = new Map<string, Handler>()
  const expectedSnapshot = { version: 4, players: [] }
  const expectedResult = { ok: true, status: 200, statusText: `OK`, data: null }
  let refreshCalls = 0

  new CoreIpcHandlers(
    { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as unknown as IpcMain,
    {} as HttpClient,
    {} as AppHealthService,
    { refreshNow: async (author: string) => {
      assert.equal(author, `user`)
      refreshCalls += 1
      return expectedResult
    } } as unknown as ListPlayersPoller,
    {
      get: () => expectedSnapshot,
      subscribe: () => () => undefined
    } as unknown as CurrentGameSnapshotStore,
    {} as RequestIdFactory,
    {} as OverlayActivityGuard,
    {} as OverlayWindowController,
    {} as GameStateService,
    { check: async () => { throw new Error(`Discovery must not need a server claim`) } }
  ).register()

  assert.equal(handlers.get(`core:currentGameSnapshot`)?.(), expectedSnapshot)
  assert.equal(await handlers.get(`core:refreshCurrentGameSnapshot`)?.(), expectedResult)
  assert.equal(await handlers.get(`core:listPlayers`)?.(), expectedResult)
  assert.equal(refreshCalls, 2)
})

test(`snapshot changes publish only through the existing overlay boundary`, () => {
  const handlers = new Map<string, Handler>()
  const sent: unknown[][] = []
  let listener: ((snapshot: unknown) => void) | null = null

  new CoreIpcHandlers(
    { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as unknown as IpcMain,
    {} as HttpClient,
    {} as AppHealthService,
    {} as ListPlayersPoller,
    { subscribe: (next: (snapshot: unknown) => void) => { listener = next; return () => undefined } } as unknown as CurrentGameSnapshotStore,
    {} as RequestIdFactory,
    {} as OverlayActivityGuard,
    { sendToCurrent: (...args: unknown[]) => { sent.push(args); return false } } as unknown as OverlayWindowController,
    {} as GameStateService,
    { check: async () => null }
  ).register()

  const publish = listener as ((snapshot: unknown) => void) | null
  assert.ok(publish)
  publish({ version: 5, players: [] })
  publish(null)
  assert.deepEqual(sent, [
    [`core:currentGameSnapshotChanged`, { version: 5, players: [] }],
    [`core:currentGameSnapshotChanged`, null]
  ])
})

test(`profile actions accept snapshots below 60 seconds and refresh stale data before submission`, async context => {
  context.mock.timers.enable({ apis: [`Date`], now: Date.parse(`2026-10-25T06:00:00Z`) })
  const handlers = new Map<string, Handler>()
  const submitted: CoreCommand[][] = []
  let snapshot = { gameServerId: 7, observedAt: new Date().toISOString() }
  let refreshes = 0
  let refreshedServerId = 7
  new CoreIpcHandlers(
    { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as unknown as IpcMain,
    { commands: new ActionBuilder(), getServer: async () => ({ ok: true, data: { ok: true, data: [] } }),
      executeAction: async (commands: CoreCommand[]) => {
        submitted.push(commands)
        return { ok: true, status: 200, statusText: `OK`, data: { ok: true } }
      } } as unknown as HttpClient,
    {} as AppHealthService,
    { refreshNow: async () => {
      refreshes += 1
      snapshot = { gameServerId: refreshedServerId, observedAt: new Date().toISOString() }
      return { ok: true, status: 200, statusText: `OK`, data: null }
    } } as unknown as ListPlayersPoller,
    { get: () => snapshot, subscribe: () => () => undefined } as unknown as CurrentGameSnapshotStore,
    { next: () => `profile-1` } as unknown as RequestIdFactory,
    { beginGameCommandBatch: () => null, endGameCommandBatch: () => undefined } as unknown as OverlayActivityGuard,
    {} as OverlayWindowController,
    {} as GameStateService,
    { check: async () => null }
  ).register()

  const payload = {
    gameServerId: 7, target: { type: `server` }, context: { admin: `Admin`, serverName: `Server` },
    recipe: { label: `Notice`, actionDomain: `server`, isEnabled: true, blockOnMissingVariables: false,
      delayMs: 0, commands: [{ commandType: `server_message`, sortOrder: 0, delayMs: 0, message: `Hello` }] }
  }
  for (const age of [15_000, 25_000, 59_999]) {
    snapshot = { gameServerId: 7, observedAt: new Date(Date.now() - age).toISOString() }
    const fresh = await handlers.get(`core:actionRecipe`)?.({}, payload) as { result: CoreCallResult }
    assert.equal(fresh.result.ok, true)
    assert.equal(refreshes, 0)
  }
  snapshot = { gameServerId: 7, observedAt: new Date(Date.now() - 60_000).toISOString() }
  const result = await handlers.get(`core:actionRecipe`)?.({}, payload) as { result: CoreCallResult }

  assert.equal(result.result.ok, true)
  assert.equal(refreshes, 1)
  assert.equal(submitted.length, 4)

  snapshot = { gameServerId: 7, observedAt: new Date(Date.now() - 60_000).toISOString() }
  refreshedServerId = 8
  const changed = await handlers.get(`core:actionRecipe`)?.({}, payload) as { result: CoreCallResult }
  assert.equal(changed.result.ok, false)
  assert.equal(changed.result.status, 400)
  assert.equal(refreshes, 2)
  assert.equal(submitted.length, 4)
})
