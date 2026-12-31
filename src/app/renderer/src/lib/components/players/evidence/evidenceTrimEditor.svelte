<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { EvidenceClipRange } from '@spellbook/shared/evidenceClip'
  import Button from '$lib/components/ui/Button.svelte'
  import EvidenceVideo from './evidenceVideo.svelte'
  import { createEvidenceTrimState } from './evidenceTrimState'

  export let sourceUrl: string | null = null
  export let durationMs: number | null = null
  export let clip: EvidenceClipRange | null = null
  export let confirmed = false
  export let timestampMs: number | null = null
  export let disabled = false
  export let onChange: (range: EvidenceClipRange, confirmed: boolean) => void
  export let onDuration: (durationMs: number) => void = () => {}
  export let onPrepare: () => void = () => {}
  export let onPreviewState: (state: `loading` | `ready` | `failed`) => void = () => {}
  let playbackFailed = false
  let observedSource: string | null | undefined
  let disposed = false
  onDestroy(() => disposed = true)
  $: trim = durationMs ? createEvidenceTrimState({ durationMs, clip, timestampMs, confirmed: confirmed || durationMs <= 60000 && !clip }) : null
  $: range = trim?.range ?? null
  $: if (sourceUrl !== observedSource) {
    observedSource = sourceUrl
    playbackFailed = false
    onPreviewState(`loading`)
  }

  function setRange(startMs: number, endMs: number): void {
    if (!trim || !range || disabled) return
    const valid = endMs - startMs > 60000
      ? startMs !== range.startMs ? trim.setStart(startMs) : trim.setEnd(endMs)
      : trim.setRange(startMs, endMs)
    if (valid) onChange(trim.range, true)
  }
  function previewState(state: `loading` | `ready` | `failed`): void {
    if (disposed) return
    playbackFailed = state === `failed`
    onPreviewState(state)
  }
</script>

<div class="trim-editor">
  {#if sourceUrl}
    {#key sourceUrl}<EvidenceVideo src={sourceUrl} trim={{ range, durationMs, disabled, onChange: setRange }} onSourceDuration={onDuration} onPreviewState={previewState} />{/key}
  {/if}
  {#if !sourceUrl || playbackFailed}<Button label={playbackFailed ? `Prepare a compatible preview` : `Prepare preview`} {disabled} onClick={onPrepare} />{/if}
</div>

<style>
  .trim-editor { display: grid; gap: var(--gutter-md); min-width: 0; }
</style>
