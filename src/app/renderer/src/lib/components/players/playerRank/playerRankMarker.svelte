<script lang="ts">
  import { getChartContext } from 'layerchart'
  let { x, y }: { x: string | number, y: number } = $props()
  const chart = getChartContext()
  const cx = $derived.by(() => {
    const scale = chart.xScale
    const offset = `bandwidth` in scale ? (scale as unknown as { bandwidth(): number }).bandwidth() / 2 : 0
    return Number(scale(x as never)) + offset
  })
</script>

<circle {cx} cy={Number(chart.yScale(y as never))} r="5" fill="var(--color-accent-primary)" stroke="var(--color-dark-primary)" stroke-width="2" aria-hidden="true" />
