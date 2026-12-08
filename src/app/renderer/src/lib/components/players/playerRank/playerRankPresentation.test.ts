import assert from 'node:assert/strict'
import test from 'node:test'
import type { PlayerRankDay } from '@spellbook/shared/playerRank'
import { nearestRankDay, rankChartRows, rankHistoryView, rankNumber, rankSpan } from './playerRankPresentation'

const day: PlayerRankDay = { date: `2026-12-04`, recordedAt: `2026-12-04T10:00:00Z`, rank: 130, globalXp: 300000,
  previousDate: `2026-12-01`, calendarDays: 3, ranksGained: 30, xpGained: 90000, ranksPerDay: 10, xpPerDay: 30000 }

test(`rank presentation distinguishes missing, zero and signed values`, () => {
  assert.equal(rankNumber(null), `—`)
  assert.equal(rankNumber(0), `0`)
  assert.equal(rankNumber(30, 0, true), `+30`)
  assert.equal(rankNumber(-3, 0, true), `-3`)
  assert.equal(rankNumber(1.2345, 2), `1.23`)
})

test(`chart views retain the increase and its whole comparison span`, () => {
  const rank = rankChartRows([day], `rank`)[0]!
  const gain = rankChartRows([day], `gainPerDay`)[0]!
  assert.equal(rank.value, 130)
  assert.equal(gain.value, 10)
  assert.equal(gain.day, day)
  assert.match(rankSpan(day), /Dec 1/)
  assert.match(rankSpan(day), /Dec 4/)
  assert.equal(rankChartRows([{ ...day, ranksPerDay: null }], `gainPerDay`)[0]?.value, null)
  assert.equal(rankChartRows([{ ...day, rank: 120, ranksPerDay: -5 }], `gainPerDay`)[0]?.value, -5)
})

test(`rank inspection follows the plotted dates across sparse records`, () => {
  const days = [`2026-12-01`, `2026-12-02`, `2026-12-31`].map(date => ({ ...day, date }))
  assert.equal(nearestRankDay(days, 1 / 30, `rank`)?.date, `2026-12-02`)
  assert.equal(nearestRankDay(days, 0, `rank`)?.date, `2026-12-01`)
  assert.equal(nearestRankDay(days, 1, `rank`)?.date, `2026-12-31`)
  assert.equal(nearestRankDay(days, 0.5, `gainPerDay`)?.date, `2026-12-02`)
  assert.equal(nearestRankDay([], 0.5, `rank`), null)
})

test(`a failed read is distinct from a successful empty history`, () => {
  assert.equal(rankHistoryView({ data: null, error: `offline` }), `error`)
  assert.equal(rankHistoryView({ data: { days: [] }, error: null }), `empty`)
  assert.equal(rankHistoryView({ data: { days: [day] }, error: `offline` }), `ready`)
})
