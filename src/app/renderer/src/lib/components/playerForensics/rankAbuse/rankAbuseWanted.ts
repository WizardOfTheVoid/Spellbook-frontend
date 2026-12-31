import { writable } from 'svelte/store'
import type { RankAbusePlayer } from '@spellbook/shared/forensics/rankAbuse'

export type RequestWanted = (player: RankAbusePlayer, applied: () => void) => void
type Selection = { player: RankAbusePlayer, applied: () => void, busy: boolean }

export function createRankAbuseWanted(submit: (id: number) => Promise<void>) {
  const state = writable<Selection | null>(null)
  let session = ``
  let selection: Selection | null = null
  function set(value: Selection | null) {
    selection = value
    state.set(value)
  }
  return {
    subscribe: state.subscribe,
    dispose() {
      session = ``
      set(null)
    },
    current: () => selection,
    sync(viewerId: number | null, location: string) {
      const next = viewerId ? `${viewerId}:${location}` : ``
      if (next !== session) set(null)
      session = next
    },
    open(player: RankAbusePlayer, applied: () => void) {
      if (!session || selection || player.isWanted) return
      set({ player: { ...player }, applied, busy: false })
    },
    cancel() { if (!selection?.busy) set(null) },
    async confirm() {
      if (!session || !selection || selection.busy) return
      const pending = { ...selection, busy: true }
      set(pending)
      try {
        await submit(pending.player.playerId)
        if (selection !== pending) return
        pending.applied()
        return `saved`
      } catch (error) {
        if (selection !== pending) return
        const status = (error as { status?: number })?.status
        if (status === 401 || status === 403) return `denied`
        if (status !== 409) return `error`
        pending.applied()
        return `existing`
      } finally {
        if (selection === pending) set(null)
      }
    }
  }
}
