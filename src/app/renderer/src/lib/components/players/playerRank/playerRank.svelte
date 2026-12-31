<script lang="ts">
  import { onMount, tick } from 'svelte'
  import type { PlayerRankPeriod } from '@spellbook/shared/playerRank'
  import type { RankAbuseJump } from '@spellbook/shared/forensics/rankAbuse'
  import { authState } from '$lib/auth/user'
  import { actionsApi } from '$lib/utils/actionsApi'
  import { fetchPlayerRank } from '$lib/utils/playerRankApi'
  import Select from '$lib/components/ui/Select.svelte'
  import Button from '$lib/components/ui/Button.svelte'
  import Tabs from '$lib/components/ui/tabs.svelte'
  import EmptyState from '$lib/components/ui/EmptyState.svelte'
  import DashboardStatCard from '$lib/components/dashboard/dashboardStatCard.svelte'
  import RankChart from './playerRankChart.svelte'
  import { createPlayerRankState, type PlayerRankState } from './playerRankState'
  import { rankDateLabel, rankHistoryView, rankNumber, rankSpan, type RankChartView } from './playerRankPresentation'

  let { playerId, period, onPeriodChange, review, onMakeWanted, isWanted = false, onDenied }: {
    playerId: number, period: PlayerRankPeriod, onPeriodChange?: (period: PlayerRankPeriod) => void
    review?: RankAbuseJump, onMakeWanted?: () => void, isWanted?: boolean, onDenied?: () => void
  } = $props()
  let mounted = $state(false)
  let root: HTMLElement
  let view = $state<RankChartView>(`rank`)
  let viewState = $state.raw<PlayerRankState>({ data: null, loading: true, error: null, visibleCount: 30, selectedDate: null })
  const controller = createPlayerRankState(fetchPlayerRank, value => { viewState = value },
    async () => (await actionsApi<{ timezone?: string }>(`userSettings`)).timezone ?? `UTC`, () => onDenied?.())
  const data = $derived(viewState.data)
  const largest = $derived(review ? data?.days.find(day => !viewState.reviewChanged && day.date === review?.toDate) : data?.summary.largestIncrease)
  const selected = $derived(data?.days.find(day => day.date === viewState.selectedDate))
  const days = $derived(data ? [...data.days].reverse().slice(0, viewState.visibleCount) : [])
  const historyView = $derived(rankHistoryView(viewState))
  const span = $derived(data?.summary.fromDate && data.summary.toDate
    ? `${rankDateLabel(data.summary.fromDate)} – ${rankDateLabel(data.summary.toDate)}` : ``)
  const periods = [{ value: `7Days`, label: `7 days` }, { value: `30Days`, label: `30 days` },
    { value: `90Days`, label: `90 days` }, { value: `allTime`, label: `All time` }]

  onMount(() => {
    mounted = true
    return () => controller.destroy()
  })
  $effect(() => { if (mounted) void controller.configure({ playerId, period, review, timeZone: `UTC`, viewerId: $authState.user?.id ?? null }) })

  async function select(date: string, reveal = false) {
    controller.select(date)
    if (!reveal) return
    await tick()
    const row = root?.querySelector<HTMLButtonElement>(`[data-rank-date="${date}"]`)
    row?.scrollIntoView({ block: review ? `center` : `nearest` })
    row?.focus({ preventScroll: true })
  }
</script>

<section class="player-rank" bind:this={root} aria-label="Player rank" aria-busy={viewState.loading}>
  <div class="rank-heading">
    <div><h2>Rank progression</h2><p>{span || `Player history`}</p></div>
    {#if onMakeWanted && $authState.user?.isSuperadmin}
      <Button label={isWanted ? `Already Wanted` : `Make Wanted`} icon="fa-gavel" disabled={isWanted} onClick={onMakeWanted} />
    {/if}
    {#if !review}<Select label="Rank period" showLabel={false} value={period} options={periods} onChange={value => onPeriodChange?.(value as PlayerRankPeriod)} />{/if}
  </div>
  {#if review && viewState.reviewChanged}
    <div class="rank-saved">
      <strong>History has changed. Saved readings</strong>
      <span>{rankDateLabel(review.fromDate)} · Rank {rankNumber(review.fromRank)} · {rankNumber(review.fromXp)} XP</span>
      <span>{rankDateLabel(review.toDate)} · Rank {rankNumber(review.toRank)} · {rankNumber(review.toXp)} XP</span>
    </div>
  {/if}
  {#if viewState.error}<div class="rank-error" role="status"><span>{viewState.error}</span><Button label="Retry" size="sm" disabled={viewState.loading} onClick={() => void controller.refresh()} /></div>{/if}
  <div class="rank-metrics">
    <DashboardStatCard label="Current rank" value={rankNumber(data?.current.rank)} variant="impact">
      {#if data?.current.progress !== null && data?.current.progress !== undefined}
        <div class="next-rank"><progress max="1" value={data.current.progress} aria-label="Progress to next rank"></progress><small>{rankNumber(data.current.nextRankXpRemaining)} XP to next rank</small></div>
      {/if}
    </DashboardStatCard>
    <DashboardStatCard label="Ranks gained" value={rankNumber(data?.summary.ranksGained, 0, true)} variant="impact" />
    <DashboardStatCard label="Ranks / day" value={rankNumber(data?.summary.averageRanksPerDay, 2)} variant="impact" />
    <button class="largest-increase" type="button" disabled={!largest} onclick={() => largest && void select(largest.date, true)}
      aria-label={review ? `Show flagged rank increase` : `Show largest rank increase`}>
      <DashboardStatCard label={review ? `Flagged increase` : `Largest increase`} value={rankNumber(review?.ranksGained ?? largest?.ranksGained, 0, true)}
        caption={review ? rankSpan({ previousDate: review.fromDate, date: review.toDate }) : largest ? rankSpan(largest) : ``} variant="impact" />
    </button>
  </div>
  <div class="rank-supporting"><span>XP gained <strong>{rankNumber(data?.summary.xpGained, 0, true)}</strong></span><span>XP / day <strong>{rankNumber(data?.summary.averageXpPerDay, 0)}</strong></span></div>

  {#if historyView !== `error`}<div class="rank-chart-card">
    <Tabs label="Rank chart" value={view} compact items={[{ value: `rank`, label: `Rank` }, { value: `gainPerDay`, label: `Gain per day` }]} onChange={value => { view = value as RankChartView }}>
      {#if data?.days.length}<RankChart days={data.days} {view} selectedDate={viewState.selectedDate} largestDate={largest?.date ?? null} fallbackMarker={!review} onSelect={date => void select(date)} />
      {:else}<div class="rank-empty"><EmptyState title={viewState.loading ? `Loading rank history` : `No rank history`} message={viewState.loading ? `Loading this player's progress.` : `No records for this period.`} /></div>{/if}
    </Tabs>
    {#if selected}<div class="rank-selection" role="status"><span>{rankSpan(selected)}</span><strong>Rank {rankNumber(selected.rank)}</strong><span>{rankNumber(selected.ranksGained, 0, true)} ranks</span><span>{rankNumber(selected.xpGained, 0, true)} XP</span><span>{rankNumber(selected.ranksPerDay, 2)} ranks/day</span><span>{rankNumber(selected.xpPerDay, 2)} XP/day</span></div>{/if}
  </div>{/if}

  {#if days.length}
    <section class="rank-history" aria-label="Rank history">
      <div class="rank-history-heading"><h3>History</h3><small>{rankNumber(data?.days.length)} records</small></div>
      <div class="rank-row rank-row-head" aria-hidden="true"><span>Date</span><span>Rank</span><span>Change</span><span>XP gained</span></div>
      {#each days as day (day.date)}
        <button type="button" class="rank-row" class:rank-row-selected={viewState.selectedDate === day.date} data-rank-date={day.date}
          class:rank-row-review={!viewState.reviewChanged && (review?.fromDate === day.date || review?.toDate === day.date)}
          aria-pressed={viewState.selectedDate === day.date} onclick={() => void select(day.date)}>
          <span class="rank-row-date">{rankDateLabel(day.date)}{#if day.calendarDays && day.calendarDays > 1}<small>{rankSpan(day)}</small>{/if}</span>
          <strong>{rankNumber(day.rank)}</strong>
          <span class:rank-gain={day.ranksGained !== null && day.ranksGained > 0}>{rankNumber(day.ranksGained, 0, true)}</span>
          <span>{rankNumber(day.xpGained, 0, true)}</span>
        </button>
      {/each}
      {#if data && days.length < data.days.length}<div class="rank-more"><Button label="Show more" size="sm" onClick={() => controller.more()} /></div>{/if}
    </section>
  {/if}
</section>

<style lang="scss">
  .player-rank { display: grid; gap: var(--gutter-lg); min-width: 0; container: player-rank / inline-size; }
  .rank-heading, .rank-history-heading { display: flex; align-items: center; justify-content: space-between; gap: var(--gutter-md); }
  .rank-heading :global(.ui-select) { width: 140px; flex-shrink: 0; }
  .rank-heading { flex-wrap: wrap; }
  .rank-heading > div { flex: 1; }
  .rank-saved { display: grid; gap: var(--gutter-sm); color: var(--color-light-secondary); font-size: var(--font-size-sm); }
  .rank-row-review { box-shadow: inset 3px 0 var(--color-accent-primary); }
  h2, h3, p { margin: 0; }
  h2 { font-size: var(--font-size-lg); font-weight: var(--font-weight-medium); }
  h3 { font-size: var(--font-size-md); font-weight: var(--font-weight-medium); }
  .rank-heading p { margin-top: 5px; color: var(--color-light-tertiary); font-size: var(--font-size-xs); }
  .rank-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--gutter-sm); align-items: stretch; }
  .rank-metrics :global(.dashboard-stat) { height: 100%; box-sizing: border-box; align-content: start; }
  .rank-metrics :global(strong) { font-variant-numeric: tabular-nums; }
  .largest-increase { padding: 0; border: 0; background: none; text-align: left; color: inherit; font: inherit; cursor: pointer; border-radius: var(--radius); }
  .largest-increase:disabled { cursor: default; }
  .largest-increase:not(:disabled):hover :global(.dashboard-stat) { border-color: var(--color-accent-primary); }
  .largest-increase:focus-visible { outline: 2px solid var(--color-accent-primary); outline-offset: 3px; }
  .next-rank { display: grid; gap: 6px; margin-top: 6px; }
  progress { width: 100%; height: 3px; border: 0; border-radius: 8px; overflow: hidden; accent-color: var(--color-accent-primary); }
  progress::-webkit-progress-bar { background: var(--color-dark-secondary); }
  progress::-webkit-progress-value { background: var(--color-accent-primary); }
  .next-rank small, .rank-history-heading small { color: var(--color-light-tertiary); font-size: var(--font-size-xs); }
  .rank-supporting { display: flex; flex-wrap: wrap; gap: var(--gutter-lg); margin-top: calc(-1 * var(--gutter-sm)); font-size: var(--font-size-xs); color: var(--color-light-tertiary); }
  .rank-supporting strong { margin-left: 8px; font-weight: var(--font-weight-medium); color: var(--color-light-secondary); font-variant-numeric: tabular-nums; }
  .rank-chart-card { border: 1px solid var(--color-dark-secondary); border-radius: var(--radius); padding: var(--gutter-md); min-width: 0; }
  .rank-chart-card :global(.tabs__list) { margin-bottom: var(--gutter-md); }
  .rank-empty { min-height: 280px; display: grid; place-items: center; }
  .rank-selection { display: flex; flex-wrap: wrap; gap: 8px 18px; padding-top: var(--gutter-md); color: var(--color-light-secondary); font-size: var(--font-size-xs); border-top: 1px solid var(--color-dark-secondary); }
  .rank-selection strong { color: var(--color-accent-primary); font-weight: var(--font-weight-medium); }
  .rank-history { display: grid; }
  .rank-history-heading { margin-bottom: var(--gutter-md); }
  .rank-row { display: grid; grid-template-columns: minmax(0, 1.8fr) 0.6fr 0.7fr 1fr; align-items: center; gap: 12px; padding: 12px 10px; border: 0; border-bottom: 1px solid var(--color-dark-secondary); background: transparent; color: var(--color-light-secondary); font: inherit; font-size: var(--font-size-sm); text-align: left; cursor: pointer; }
  .rank-row > :not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; }
  .rank-row:hover, .rank-row-selected { background: rgbaa(var(--color-accent-primary), 0.06); }
  .rank-row:focus-visible { outline: 1px solid var(--color-accent-primary); outline-offset: -1px; }
  .rank-row-head { color: var(--color-light-tertiary); font-size: var(--font-size-xs); cursor: default; padding-top: 0; }
  .rank-row-head:hover { background: transparent; }
  .rank-row strong { font-weight: var(--font-weight-medium); color: var(--color-light-primary); }
  .rank-row-date { display: grid; gap: 4px; }
  .rank-row-date small { font-size: var(--font-size-caption); color: var(--color-light-tertiary); }
  .rank-gain { color: var(--color-accent-primary); }
  .rank-more { display: flex; justify-content: center; padding-top: var(--gutter-md); }
  .rank-error { display: flex; align-items: center; justify-content: space-between; gap: var(--gutter-md); color: var(--color-light-secondary); font-size: var(--font-size-sm); }
  @container player-rank (max-width: 640px) { .rank-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @container player-rank (max-width: 380px) { .rank-row { grid-template-columns: minmax(0, 1.5fr) 0.6fr 0.7fr 1fr; gap: 6px; padding-inline: 4px; font-size: var(--font-size-xs); } .rank-heading h2 { font-size: var(--font-size-md); } .rank-heading :global(.ui-select) { width: 126px; } }
</style>
