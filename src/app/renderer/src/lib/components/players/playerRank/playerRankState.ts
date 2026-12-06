import { parsePlayerRankQuery, type PlayerRankData, type PlayerRankQuery } from '@spellbook/shared/playerRank'

export type PlayerRankState = {
  data: PlayerRankData | null
  loading: boolean
  error: string | null
  visibleCount: number
  selectedDate: string | null
}
type Configuration = PlayerRankQuery & { playerId: number, viewerId: number | null }
type Source = (playerId: number, query: PlayerRankQuery) => Promise<PlayerRankData>

export function createPlayerRankState(source: Source, changed: (state: PlayerRankState) => void,
  loadTimeZone?: (viewerId: number) => Promise<string>) {
  let config: Configuration | null = null
  let key = ``
  let generation = 0
  let destroyed = false
  let viewerZone: { viewerId: number, timeZone: string } | null = null
  let state: PlayerRankState = { data: null, loading: false, error: null, visibleCount: 30, selectedDate: null }
  const update = (patch: Partial<PlayerRankState>) => {
    state = { ...state, ...patch }
    changed(state)
  }
  async function refresh() {
    if (destroyed || !config?.viewerId || state.loading) return
    const version = generation
    update({ loading: true, error: null })
    try {
      const data = await source(config.playerId, { period: config.period, timeZone: config.timeZone })
      if (version !== generation || destroyed) return
      update({ data, selectedDate: data.days.some(day => day.date === state.selectedDate) ? state.selectedDate : null })
    } catch {
      if (version === generation && !destroyed) update({ error: `Rank history could not be loaded.` })
    } finally {
      if (version === generation && !destroyed) update({ loading: false })
    }
  }
  return {
    async configure(next: Configuration) {
      const nextKey = JSON.stringify([next.playerId, next.period, next.timeZone, next.viewerId])
      if (destroyed || nextKey === key) return
      key = nextKey
      config = next
      generation += 1
      const version = generation
      update({ data: null, loading: false, error: null, visibleCount: 30, selectedDate: null })
      if (!next.viewerId) viewerZone = null
      if (next.viewerId && loadTimeZone) {
        if (viewerZone?.viewerId !== next.viewerId) {
          update({ loading: true })
          let timeZone = `UTC`
          try { timeZone = parsePlayerRankQuery({ timeZone: await loadTimeZone(next.viewerId) }).timeZone } catch {}
          if (destroyed || version !== generation) return
          viewerZone = { viewerId: next.viewerId, timeZone }
          update({ loading: false })
        }
        config = { ...next, timeZone: viewerZone.timeZone }
      }
      await refresh()
    },
    refresh,
    more() {
      if (!destroyed) update({ visibleCount: Math.min(state.data?.days.length ?? 0, state.visibleCount + 30) })
    },
    select(date: string) {
      if (destroyed || !state.data) return
      const index = state.data.days.length - 1 - state.data.days.findIndex(day => day.date === date)
      if (index < 0 || index >= state.data.days.length) return
      update({ selectedDate: date, visibleCount: Math.max(state.visibleCount, Math.ceil((index + 1) / 30) * 30) })
    },
    destroy() {
      destroyed = true
      generation += 1
    }
  }
}
