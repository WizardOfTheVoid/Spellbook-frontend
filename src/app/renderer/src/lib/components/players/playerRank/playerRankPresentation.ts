import type { PlayerRankDay } from '@spellbook/shared/playerRank'

export type RankChartView = `rank` | `gainPerDay`

export function rankHistoryView(state: { data: { days: readonly PlayerRankDay[] } | null, error: string | null }) {
  if (state.data) return state.data.days.length ? `ready` : `empty`
  return state.error ? `error` : `loading`
}

export function nearestRankDay(days: readonly PlayerRankDay[], ratio: number, view: RankChartView): PlayerRankDay | null {
  if (!days.length) return null
  const position = Math.max(0, Math.min(1, ratio))
  if (view === `gainPerDay`) return days[Math.min(days.length - 1, Math.floor(position * days.length))]!
  const first = Date.parse(`${days[0]!.date}T00:00:00Z`)
  const last = Date.parse(`${days.at(-1)!.date}T00:00:00Z`)
  const target = first + position * Math.max(86400000, last - first)
  return days.reduce((nearest, day) => Math.abs(Date.parse(`${day.date}T00:00:00Z`) - target)
    < Math.abs(Date.parse(`${nearest.date}T00:00:00Z`) - target) ? day : nearest)
}

export function rankNumber(value: number | null | undefined, decimals = 0, signed = false): string {
  return value === null || value === undefined || !Number.isFinite(value) ? `—`
    : new Intl.NumberFormat(`en-US`, { maximumFractionDigits: decimals, signDisplay: signed ? `exceptZero` : `auto` }).format(value)
}

export function rankDateLabel(date: string, compact = false): string {
  return new Intl.DateTimeFormat(`en`, { timeZone: `UTC`, month: `short`, day: `numeric`,
    ...(compact ? {} : { year: `numeric` }) }).format(new Date(`${date}T12:00:00Z`))
}

export function rankSpan(day: Pick<PlayerRankDay, `date` | `previousDate`>): string {
  return day.previousDate ? `${rankDateLabel(day.previousDate)} – ${rankDateLabel(day.date)}` : rankDateLabel(day.date)
}

export function rankChartRows(days: readonly PlayerRankDay[], view: RankChartView) {
  return days.map(day => ({ date: day.date, time: Date.parse(`${day.date}T00:00:00Z`),
    value: view === `rank` ? day.rank : day.ranksPerDay, day }))
}
