<script lang="ts">
  import { scaleLinear } from 'd3-scale'
  import type { PlayerRankDay } from '@spellbook/shared/playerRank'
  import { EvilLineChart, type ChartConfig } from '$lib/components/evilcharts/charts/layerchart-line-chart'
  import { EvilBarChart } from '$lib/components/evilcharts/charts/layerchart-bar-chart'
  import RankMarker from './playerRankMarker.svelte'
  import { nearestRankDay, rankChartRows, rankDateLabel, rankNumber, rankSpan, type RankChartView } from './playerRankPresentation'

  let { days, view, selectedDate, largestDate, onSelect, fallbackMarker = true }: {
    fallbackMarker?: boolean
    days: PlayerRankDay[], view: RankChartView, selectedDate: string | null, largestDate: string | null,
    onSelect: (date: string) => void
  } = $props()
  let hovered = $state<PlayerRankDay | null>(null)
  const padding = { top: 16, right: 16, bottom: 28, left: 48 }
  const rows = $derived(rankChartRows(days, view))
  const config = $derived<ChartConfig>({ value: { label: view === `rank` ? `Rank` : `Ranks / day`,
    colors: { light: [`var(--color-accent-primary)`], dark: [`var(--color-accent-primary)`] } } })
  const marked = $derived(rows.find(row => row.date === (selectedDate ?? largestDate)) ?? (fallbackMarker ? rows.at(-1) : null))
  const lineProps = $derived({ xScale: scaleLinear(), padding,
    xDomain: [rows[0]?.time ?? 0, Math.max((rows[0]?.time ?? 0) + 86400000, rows.at(-1)?.time ?? 0)],
    yBaseline: null, yDomain: [Math.max(0, Math.min(...days.map(day => day.rank)) - 2), Math.max(...days.map(day => day.rank)) + 2] })
  const axisLabel = { fill: `var(--color-light-tertiary)`, fontSize: 10 }
  const axisDate = (value: unknown) => rankDateLabel(typeof value === `number` ? new Date(value).toISOString().slice(0, 10) : String(value), true)
  const axisValue = (value: unknown) => rankNumber(Number(value), 1)
  function inspect(event: PointerEvent | MouseEvent) {
    const box = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null
    if (!box) return null
    const x = event.clientX - box.left - padding.left
    const y = event.clientY - box.top
    const width = box.width - padding.left - padding.right
    return width > 0 && x >= 0 && x <= width && y >= padding.top && y <= box.height - padding.bottom
      ? nearestRankDay(days, x / width, view) : null
  }
</script>

<div class="rank-chart" role="presentation" onpointermove={event => { hovered = inspect(event) }}
  onpointerleave={() => { hovered = null }} onclick={event => { const day = inspect(event)
    if (day) onSelect(day.date) }}>
  {#if view === `rank`}
    <EvilLineChart data={rows} {config} xDataKey="time" chartProps={lineProps} animationType="none" curveType="linear"
      accessibility={{ label: `Rank history`, description: `Recorded ranks over time. Details are available in the history below.` }}>
      <EvilLineChart.Grid stroke="var(--color-dark-secondary)" strokeDasharray="0" />
      <EvilLineChart.XAxis dataKey="time" ticks={5} tickFormatter={axisDate} tickLabelProps={axisLabel} />
      <EvilLineChart.YAxis ticks={4} tickFormatter={axisValue} tickLabelProps={axisLabel} />
      <EvilLineChart.Line dataKey="value" connectNulls={false} strokeWidth={2.5} />
      {#if marked && marked.value !== null}<RankMarker x={marked.time} y={marked.value} />{/if}
    </EvilLineChart>
  {:else}
    <EvilBarChart data={rows} {config} xDataKey="date" animationType="none" chartProps={{ padding }}
      accessibility={{ label: `Rank gain per day`, description: `Average rank gain between saved dates. Comparison dates are available in the history below.` }}>
      <EvilBarChart.Grid stroke="var(--color-dark-secondary)" strokeDasharray="0" />
      <EvilBarChart.XAxis dataKey="date" ticks={5} tickFormatter={axisDate} tickLabelProps={axisLabel} />
      <EvilBarChart.YAxis ticks={4} tickFormatter={axisValue} tickLabelProps={axisLabel} />
      <EvilBarChart.Bar dataKey="value" radius={3} barProps={{ insets: { bottom: 0 } }} />
      {#if marked && marked.value !== null}<RankMarker x={marked.date} y={marked.value} />{/if}
    </EvilBarChart>
  {/if}
  {#if hovered}<div class="rank-tooltip" role="tooltip">
    <strong>{rankSpan(hovered)}</strong>
    <dl>
      <div><dt>Rank</dt><dd>{rankNumber(hovered.rank)}</dd></div>
      <div><dt>Rank change</dt><dd>{rankNumber(hovered.ranksGained, 0, true)}</dd></div>
      <div><dt>XP gained</dt><dd>{rankNumber(hovered.xpGained, 0, true)}</dd></div>
      <div><dt>Ranks / day</dt><dd>{rankNumber(hovered.ranksPerDay, 2)}</dd></div>
      <div><dt>XP / day</dt><dd>{rankNumber(hovered.xpPerDay, 2)}</dd></div>
    </dl>
  </div>{/if}
</div>

<style lang="scss">
  .rank-chart { position: relative; width: 100%; height: 280px; min-width: 0; }
  .rank-tooltip { position: absolute; top: 8px; right: 8px; z-index: 5; box-sizing: border-box; width: min(268px, calc(100% - 16px)); padding: 12px; border: 1px solid var(--color-dark-tertiary); border-radius: var(--radius); background: var(--color-dark-primary); color: var(--color-light-secondary); box-shadow: var(--shadow); pointer-events: none; font-size: var(--font-size-xs); }
  .rank-tooltip > strong { display: block; margin-bottom: 10px; color: var(--color-light-primary); font-weight: var(--font-weight-medium); }
  dl, dd { margin: 0; }
  dl { display: grid; gap: 5px; }
  dl > div { display: flex; justify-content: space-between; gap: 12px; }
  dt { color: var(--color-light-tertiary); }
  dd { font-variant-numeric: tabular-nums; }
</style>
