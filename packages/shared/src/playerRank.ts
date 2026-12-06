import { validTimezone } from './actions/actionTime.js'

export const playerRankPeriods = { '7Days': 7, '30Days': 30, '90Days': 90, allTime: null } as const
export type PlayerRankPeriod = keyof typeof playerRankPeriods
export type PlayerRankQuery = { period: PlayerRankPeriod, timeZone: string }
export type PlayerRankReading = { id: number, runId: number, globalXp: number, startedAt: string, finishedAt: string }
export type PlayerRankDay = {
  date: string
  recordedAt: string
  rank: number
  globalXp: number
  previousDate: string | null
  calendarDays: number | null
  ranksGained: number | null
  xpGained: number | null
  ranksPerDay: number | null
  xpPerDay: number | null
}
export type PlayerRankData = {
  generatedAt: string
  query: PlayerRankQuery
  current: {
    rank: number | null
    globalXp: number | null
    verifiedAt: string | null
    nextRankXpRemaining: number | null
    progress: number | null
  }
  summary: {
    fromDate: string | null
    toDate: string | null
    calendarDays: number | null
    ranksGained: number | null
    xpGained: number | null
    averageRanksPerDay: number | null
    averageXpPerDay: number | null
    largestIncrease: PlayerRankDay | null
  }
  days: PlayerRankDay[]
}

export function parsePlayerRankQuery(value: unknown): PlayerRankQuery {
  if (!value || typeof value !== `object` || Array.isArray(value)) throw new RangeError(`Invalid rank query.`)
  const input = value as Record<string, unknown>
  const period = input.period ?? `30Days`
  const timeZone = input.timeZone ?? `UTC`
  if (typeof period !== `string` || !Object.hasOwn(playerRankPeriods, period)) throw new RangeError(`Invalid rank period.`)
  if (typeof timeZone !== `string` || !timeZone || !validTimezone(timeZone)) throw new RangeError(`Invalid timezone.`)
  return { period: period as PlayerRankPeriod, timeZone }
}
