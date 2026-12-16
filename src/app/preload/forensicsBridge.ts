import type { CoreCallResult } from '../main/types'
import type { RankAbuseSettings } from '@spellbook/shared/forensics/rankAbuse'

export function createRankAbuseBridge(ipc: { invoke(channel: string, ...args: unknown[]): Promise<unknown> }) {
  return {
    list: async (page: number) => await ipc.invoke(`server:forensics:rankAbuse:list`, page) as CoreCallResult,
    settings: async () => await ipc.invoke(`server:forensics:rankAbuse:settings`) as CoreCallResult,
    saveSettings: async (settings: RankAbuseSettings) => await ipc.invoke(`server:forensics:rankAbuse:saveSettings`, settings) as CoreCallResult,
    makeWanted: async (playerId: number) => await ipc.invoke(`server:forensics:rankAbuse:makeWanted`, playerId) as CoreCallResult
  }
}

export function createForensicsBridge(ipc: { invoke(channel: string, ...args: unknown[]): Promise<unknown> }) {
  return {
    vectors: async () => await ipc.invoke(`server:forensics:alt:vectors`) as CoreCallResult,
    ping: async (playerId: number) => await ipc.invoke(`server:forensics:alt:ping`, playerId) as CoreCallResult,
    triangulate: async (playerId: number) => await ipc.invoke(`server:forensics:alt:triangulate`, playerId) as CoreCallResult
  }
}
