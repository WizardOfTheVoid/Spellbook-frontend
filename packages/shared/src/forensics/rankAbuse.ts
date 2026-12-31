export type RankAbuseSettings = { rankThreshold: number, activeMonths: number }
export type RankAbuseJump = {
  fromDate: string, toDate: string, fromXp: number, toXp: number, fromRank: number, toRank: number,
  ranksGained: number, xpGained: number
}
export type RankAbusePlayer = { playerId: number, playfabId: string, latestName: string | null, isWanted: boolean }
export type RankAbuseRow = RankAbusePlayer & RankAbuseJump
export type RankAbusePage = { rows: RankAbuseRow[], hasMore: boolean, publishedAt: string | null }
export const rankAbuseReason = `SpellBook Anti Cheat: Rank Abuse`

export function parseRankAbuseSettings(input: unknown): RankAbuseSettings {
  const { rankThreshold, activeMonths } = (input ?? {}) as Partial<RankAbuseSettings>
  if (typeof rankThreshold !== `number` || !Number.isSafeInteger(rankThreshold) || rankThreshold < 0
    || typeof activeMonths !== `number` || !Number.isSafeInteger(activeMonths) || activeMonths < 1 || activeMonths > 108000) {
    throw new RangeError(`Enter a whole number of ranks and a positive number of months.`)
  }
  return { rankThreshold, activeMonths }
}
