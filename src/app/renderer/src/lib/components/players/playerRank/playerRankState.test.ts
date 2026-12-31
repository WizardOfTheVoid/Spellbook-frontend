import assert from 'node:assert/strict'
import test from 'node:test'
import type { PlayerRankData } from '@spellbook/shared/playerRank'
import { createPlayerRankState, type PlayerRankState } from './playerRankState'

const config = { playerId: 9, period: `30Days`, timeZone: `UTC`, viewerId: 1 } as const
function data(count = 60): PlayerRankData {
  return {
    generatedAt: `2026-12-04T10:00:00Z`, query: { period: `30Days`, timeZone: `UTC` },
    current: { rank: 160, globalXp: 1000000, verifiedAt: null, nextRankXpRemaining: 100, progress: 0.5 },
    summary: { fromDate: null, toDate: null, calendarDays: null, ranksGained: null, xpGained: null,
      averageRanksPerDay: null, averageXpPerDay: null, largestIncrease: null },
    days: Array.from({ length: count }, (_, index) => ({ date: new Date(Date.UTC(2026, 9, index + 1)).toISOString().slice(0, 10),
      recordedAt: new Date(Date.UTC(2026, 9, index + 1)).toISOString(), rank: index + 100, globalXp: 100000 + index,
      previousDate: null, calendarDays: null, ranksGained: null, xpGained: null, ranksPerDay: null, xpPerDay: null }))
  }
}

test(`review selects the exact published jump in UTC and reveals both readings without a second fetch`, async () => {
  const result = data(65)
  const from = result.days[34]!
  const to = result.days[35]!
  const review = { fromDate: from.date, toDate: to.date, fromXp: from.globalXp, toXp: to.globalXp }
  const queries: unknown[] = []
  let state = {} as PlayerRankState
  const controller = createPlayerRankState(async (_id, query) => {
    queries.push(query)
    return result
  }, value => { state = value }, async () => `Europe/Oslo`)
  await controller.configure({ ...config, review })
  assert.deepEqual(queries, [{ period: `allTime`, timeZone: `UTC` }])
  assert.equal(state.selectedDate, to.date)
  assert.ok(state.visibleCount >= 31)
  const changedStatus = { ...review, isWanted: true }
  await controller.configure({ ...config, review: changedStatus })
  assert.equal(queries.length, 1)
  await controller.configure({ ...config, review: { ...review, fromXp: 999 } })
  assert.equal(state.selectedDate, null)
  assert.equal(state.reviewChanged, true)
  await controller.configure(config)
  assert.deepEqual(queries.at(-1), { period: `30Days`, timeZone: `Europe/Oslo` })
})

test(`rank state fetches once and reveals history and selected gains locally`, async () => {
  let calls = 0
  let state: PlayerRankState
  const result = data()
  const controller = createPlayerRankState(async () => { calls += 1
    return result }, value => { state = value })
  await controller.configure(config)
  await controller.configure(config)
  assert.equal(calls, 1)
  assert.equal(state!.visibleCount, 30)
  controller.select(result.days[0]!.date)
  assert.equal(state!.visibleCount, 60)
  assert.equal(state!.selectedDate, result.days[0]!.date)
  controller.more()
  assert.equal(calls, 1)
  assert.equal(state!.visibleCount, 60)
})

test(`a failed refresh keeps compatible data and permits retry`, async () => {
  let fail = false
  let state: PlayerRankState
  const result = data(1)
  const controller = createPlayerRankState(async () => {
    if (fail) throw new Error(`offline`)
    return result
  }, value => { state = value })
  await controller.configure(config)
  fail = true
  await controller.refresh()
  assert.equal(state!.data, result)
  assert.ok(state!.error)
  assert.equal(state!.loading, false)
  fail = false
  await controller.refresh()
  assert.equal(state!.error, null)
})

test(`changing player, query or viewer rejects obsolete responses and clears prior data`, async () => {
  for (const patch of [{ playerId: 10 }, { period: `7Days` as const }, { timeZone: `Europe/Oslo` }, { viewerId: 2 }]) {
    const first = Promise.withResolvers<PlayerRankData>()
    let calls = 0
    let state: PlayerRankState
    const controller = createPlayerRankState(async () => ++calls === 1 ? await first.promise : data(1), value => { state = value })
    const pending = controller.configure(config)
    assert.equal(state!.data, null)
    await controller.configure({ ...config, ...patch })
    assert.equal((state! as PlayerRankState).data?.days.length, 1)
    first.resolve(data(60))
    await pending
    assert.equal((state! as PlayerRankState).data?.days.length, 1)
    assert.equal(state!.loading, false)
  }
})

test(`destroyed or signed-out rank pages cannot receive old results`, async () => {
  const pending = Promise.withResolvers<PlayerRankData>()
  let changes = 0
  let state: PlayerRankState
  const controller = createPlayerRankState(async () => await pending.promise, value => { state = value
    changes += 1 })
  const loading = controller.configure(config)
  controller.destroy()
  const before = changes
  pending.resolve(data())
  await loading
  assert.equal(changes, before)
  assert.equal(state!.data, null)
  const signedOut = createPlayerRankState(async () => { throw new Error(`Must not fetch`) }, value => { state = value })
  await signedOut.configure({ ...config, viewerId: null })
  assert.equal(state!.data, null)
  assert.equal(state!.loading, false)
})

test(`timezone replies belong to their viewer and failed settings start at UTC`, async () => {
  const oldSettings = Promise.withResolvers<string>()
  const calls: unknown[] = []
  let state: PlayerRankState
  const controller = createPlayerRankState(async (id, query) => {
    calls.push({ id, ...query })
    return data(1)
  }, value => { state = value }, async viewerId => {
    if (viewerId === 1) return await oldSettings.promise
    if (viewerId === 3) throw new Error(`Settings unavailable`)
    return `UTC`
  })
  const old = controller.configure({ ...config, timeZone: `Europe/Oslo` })
  await controller.configure({ ...config, playerId: 10, viewerId: 2 })
  oldSettings.resolve(`Europe/Oslo`)
  await old
  assert.deepEqual(calls, [{ id: 10, period: `30Days`, timeZone: `UTC` }])
  await controller.configure({ ...config, viewerId: 3, timeZone: `Europe/Oslo` })
  assert.deepEqual(calls.at(-1), { id: 9, period: `30Days`, timeZone: `UTC` })
  assert.equal(state!.loading, false)
})
