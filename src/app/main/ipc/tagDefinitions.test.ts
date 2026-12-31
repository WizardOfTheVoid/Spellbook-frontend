import assert from 'node:assert/strict'
import test from 'node:test'
import { CoreIpcHandlers } from './core-ipc-handlers'
import { ActionBuilder } from '../core/actionBuilder'
import { defaultTagDefinitions } from '@spellbook/shared/actions/tagTypeDefinitions'
import type { CoreCommand } from '../../shared/coreAction'

test(`local profile execution loads current definitions before preparing native commands`, async () => {
  const handlers = new Map<string, (...args: any[]) => Promise<any>>()
  const native: CoreCommand[][] = []
  const priorities: string[] = []
  let fail = false
  new CoreIpcHandlers(
    { handle: (name: string, callback: (...args: any[]) => Promise<any>) => handlers.set(name, callback) } as never,
    { commands: new ActionBuilder(),
      getServer: async (path: string) => {
        if (path === `/actions/message-context/7`) return { ok: true, data: { ok: true, data: { adminsOnline: 2, playersOnline: 15, timezone: `Europe/Oslo` } } }
        assert.equal(path, `/definitions/tag-types`)
        if (fail) return { ok: false, data: null }
        return { ok: true, data: { ok: true, data: defaultTagDefinitions.map(row => row.group === `action` && row.slug === `warn` ? { ...row, pastTense: `cautioned` } : row) } }
      },
      executeAction: async (commands: CoreCommand[], options: { priority: string }) => { native.push(commands); priorities.push(options.priority); return { ok: true } }
    } as never,
    {} as never, {} as never,
    { get: () => ({ gameServerId: 7, observedAt: new Date().toISOString() }), subscribe: () => () => {} } as never,
    { next: () => `message-test` } as never,
    { beginGameCommandBatch: () => null, endGameCommandBatch: () => {} } as never,
    {} as never, {} as never, { check: async () => null }
  ).register()
  const run = handlers.get(`core:actionRecipe`)!
  const payload = { gameServerId: 7, target: { type: `player`, playfabId: `PLAYER_1` },
    context: { admin: `Admin`, serverName: `Server`, player: { name: `Alice`, playfabId: `PLAYER_1` }, offenses: 2 },
    recipe: { label: `Warn`, actionDomain: `player`, delayMs: 0, isEnabled: true, blockOnMissingVariables: true, commands: [
      { commandType: `warn`, sortOrder: 0, delayMs: 0, offenseType: `ffa`, message: `Warning` },
      { commandType: `admin_message`, sortOrder: 1, delayMs: 0, message: `[user] was [offense_type_pt]. [offenses_alt] offense.` }
    ] } }
  await run({}, payload)
  assert.equal((native[0][1] as { command: string }).command, `Adminsay "Alice was cautioned. 2nd offense."`)
  payload.recipe.commands[0].commandType = `ban`
  await run({}, payload)
  assert.deepEqual(priorities, [`normal`, `normal`])
  payload.recipe.commands[1].message = `[admins_online]/[players_online] [current_time]/[current_time_utc]`
  await run({}, { ...payload, context: { ...payload.context, now: `2026-09-21T12:34:56Z` } })
  assert.equal((native[2][1] as { command: string }).command, `Adminsay "2/15 14:34:56/12:34:56"`)
  fail = true
  const failure = await run({}, payload)
  assert.equal(failure.result.ok, false)
  assert.equal(failure.prepared, null)
  assert.equal(native.length, 3)
})
