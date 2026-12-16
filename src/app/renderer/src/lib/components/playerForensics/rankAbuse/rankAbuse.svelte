<script lang="ts">
  import { onMount, tick } from 'svelte'
  import type { RankAbusePage, RankAbuseRow } from '@spellbook/shared/forensics/rankAbuse'
  import { getServerApi } from '$lib/core'
  import { unwrap } from '$lib/utils/apiResult'
  import { createLatestRequestTracker } from '$lib/utils/archiveRequests'
  import { rankDateLabel, rankNumber } from '../../players/playerRank/playerRankPresentation'
  import PlayerRank from '../../players/playerRank/playerRank.svelte'
  import PanelHeader from '../../ui/PanelHeader.svelte'
  import EmptyState from '../../ui/EmptyState.svelte'
  import ListRow from '../../ui/ListRow.svelte'
  import Button from '../../ui/Button.svelte'
  import PaginationControls from '../../ui/PaginationControls.svelte'
  import DateStamp from '../../ui/dateStamp.svelte'
  import type { RequestWanted } from './rankAbuseWanted'

  export let onMakeWanted: RequestWanted
  export let onDenied: () => void
  let result: RankAbusePage | null = null
  let selected: RankAbuseRow | null = null
  let page = 1
  let loading = true
  let failed = false
  let body: HTMLDivElement
  let position = 0
  const requests = createLatestRequestTracker(value => loading = value)

  onMount(() => {
    void load(1)
    return () => requests.cancel()
  })

  async function load(next: number) {
    const request = requests.start()
    failed = false
    try {
      const data = await unwrap<RankAbusePage>(await getServerApi().forensics.rankAbuse.list(next), `Couldn't load players.`)
      if (!requests.isCurrent(request)) return
      result = data
      page = next
      body.scrollTop = 0
    } catch (error) {
      if (!requests.isCurrent(request)) return
      const status = (error as { status?: number })?.status
      if (status === 401 || status === 403) return onDenied()
      failed = true
    } finally {
      requests.settle(request)
    }
  }

  async function review(row: RankAbuseRow | null) {
    if (row) position = body.scrollTop
    selected = row
    await tick()
    if (body) body.scrollTop = row ? 0 : position
  }

  function makeWanted(row: RankAbuseRow) {
    onMakeWanted(row, () => {
      if (selected?.playerId === row.playerId) selected.isWanted = true
      if (result) result.rows = result.rows.map(item => item.playerId === row.playerId ? { ...item, isWanted: true } : item)
    })
  }
</script>

<section class="panel-view player-forensics rank-abuse">
  {#if selected}
    <PanelHeader title={selected.latestName || selected.playfabId} eyebrow={`XP / Rank abuse · ${selected.playfabId}`}
      leadingIcon="fa-arrow-left" leadingLabel="Back to results" leadingNavigationBack={false} onLeading={() => void review(null)} />
  {:else}
    <PanelHeader title="XP / Rank abuse" eyebrow="Player Forensics">
      <svelte:fragment slot="subtitle">
        {#if result?.publishedAt}<span class="last-scan">Last scan <DateStamp value={result.publishedAt} format="dateTime" /></span>{/if}
      </svelte:fragment>
      <svelte:fragment slot="trailing">
        <Button icon="fa-rotate" label="Refresh" size="sm" disabled={loading} onClick={() => void load(1)} />
      </svelte:fragment>
    </PanelHeader>
  {/if}
  <div class="body" bind:this={body} aria-busy={loading}>
    {#if selected}
      <PlayerRank playerId={selected.playerId} review={selected} period="allTime" isWanted={selected.isWanted}
        {onDenied} onMakeWanted={() => selected && makeWanted(selected)} />
    {:else if failed}
      <EmptyState title="Couldn't load results" message="Try again" onClick={() => void load(page)} />
    {:else if loading}
      <EmptyState title="Loading results" message="Checking the latest scan." />
    {:else if !result?.publishedAt}
      <EmptyState title="Waiting for the first scan" message="Results will appear here after the scan finishes." />
    {:else if !result.rows.length}
      <EmptyState title="No flagged players" message="No players matched the current scan." />
    {:else}
      <div class="results">
        {#each result.rows as row (row.playerId)}
          <ListRow title={row.latestName || row.playfabId} subtitle={row.playfabId} onClick={() => void review(row)}>
            <svelte:fragment slot="meta">
              <span class="jump">
                <span>{rankDateLabel(row.toDate)}</span>
                <span>Rank {rankNumber(row.fromRank)} → {rankNumber(row.toRank)}</span>
                <strong>{rankNumber(row.ranksGained, 0, true)}</strong>
                <span>{rankNumber(row.xpGained, 0, true)} XP</span>
              </span>
            </svelte:fragment>
            <svelte:fragment slot="trailing">
              <Button label={row.isWanted ? `Already Wanted` : `Make Wanted`} icon="fa-gavel" size="sm"
                disabled={row.isWanted} onClick={() => makeWanted(row)} />
            </svelte:fragment>
          </ListRow>
        {/each}
      </div>
    {/if}
  </div>
  {#if !selected && (page > 1 || result?.hasMore)}
    <div class="pager">
      <PaginationControls currentPage={page} totalPages={null} hasPrevious={page > 1} hasNext={Boolean(result?.hasMore)}
        disabled={loading} onPrevious={() => void load(page - 1)} onNext={() => void load(page + 1)} />
    </div>
  {/if}
</section>

<style>
  .rank-abuse { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: var(--gutter-lg); height: 100%; padding-top: var(--gutter-lg); }
  .body { overflow: auto; min-width: 0; padding: 0 var(--gutter-lg) var(--gutter-lg); }
  .results { display: grid; gap: var(--gutter-sm); }
  .last-scan, .jump { color: var(--color-light-tertiary); font-size: var(--font-size-xs); }
  .jump { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gutter-sm) var(--gutter-md); font-variant-numeric: tabular-nums; }
  .jump strong { color: var(--color-accent-primary); font-size: var(--font-size-sm); }
  .jump span:nth-child(2) { color: var(--color-light-secondary); }
  .pager { margin: 0 var(--gutter-lg) var(--gutter-lg); }
</style>
