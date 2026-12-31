import type { PlayerRankData, PlayerRankQuery } from '@spellbook/shared/playerRank'
import { getServerApi } from '$lib/core'
import { unwrap } from './apiResult'

export async function fetchPlayerRank(playerId: number, query: PlayerRankQuery): Promise<PlayerRankData> {
  return unwrap<PlayerRankData>(await getServerApi().playerRank(playerId, query), `Rank history could not be loaded.`)
}
