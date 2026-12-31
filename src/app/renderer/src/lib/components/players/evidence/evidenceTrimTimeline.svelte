<script lang="ts">
  import type { EvidenceClipRange } from '@spellbook/shared/evidenceClip'
  import DoubleRange from '$lib/components/ui/DoubleRange.svelte'
  import { evidenceClipPosition, evidenceSourcePosition, formatEvidenceTime } from './evidenceTrimState'

  export let durationMs: number
  export let range: EvidenceClipRange
  export let positionMs: number
  export let disabled = false
  export let onChange: (startMs: number, endMs: number) => void
  export let onSeek: (sourceMs: number) => void
  $: position = evidenceSourcePosition(range, evidenceClipPosition(range, positionMs))

  function seek(event: Event): void {
    const input = event.currentTarget as HTMLInputElement
    const next = evidenceSourcePosition(range, evidenceClipPosition(range, input.valueAsNumber))
    input.value = String(next)
    if (!disabled) onSeek(next)
  }

  function containKeys(node: HTMLElement) {
    const stop = (event: KeyboardEvent) => { if (event.key !== `Escape`) event.stopPropagation() }
    node.addEventListener(`keydown`, stop)
    node.addEventListener(`keyup`, stop)
    return { destroy: () => {
      node.removeEventListener(`keydown`, stop)
      node.removeEventListener(`keyup`, stop)
    } }
  }
</script>

<div class="trim-timeline" use:containKeys>
  <DoubleRange ariaLabel="Clip" min={0} max={durationMs} step={1} minimumValue={range.startMs} maximumValue={range.endMs}
    formatValue={formatEvidenceTime} {disabled} {onChange}>
    <input slot="track" class="trim-seek" type="range" min={0} max={durationMs} step={1} value={position} {disabled}
      aria-label="Playback position" aria-valuemin={range.startMs} aria-valuemax={range.endMs} aria-valuenow={position}
      aria-valuetext={formatEvidenceTime(position)} on:input={seek} />
  </DoubleRange>
</div>

<style>
  .trim-timeline { min-width: 0; color: var(--color-light-secondary); }
  .trim-timeline :global(.ui-double-range__control) { height: 32px; margin: 0 12px 12px; --range-duration: 0ms; }
  .trim-timeline :global(.ui-double-range__control.labels-overlap) { margin-bottom: 34px; }
  .trim-seek { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; background: transparent; appearance: none; cursor: pointer; }
  .trim-seek::-webkit-slider-runnable-track { height: 4px; background: transparent; }
  .trim-seek::-webkit-slider-thumb { width: 3px; height: 20px; margin-top: -8px; border-radius: 2px; background: var(--color-light-primary); appearance: none; }
  .trim-seek:focus-visible { outline: 1px solid var(--color-light-secondary); outline-offset: 4px; border-radius: 4px; }
  .trim-seek:disabled { cursor: default; opacity: 0.5; }
</style>
