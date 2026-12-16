<script lang="ts">
  import 'vidstack/player/styles/default/theme.css'
  import 'vidstack/player/styles/default/layouts/video.css'
  import 'vidstack/player'
  import 'vidstack/player/ui'
  import 'vidstack/player/layouts/default'
  import type {} from 'vidstack/svelte'
  import { isVideoProvider } from 'vidstack'
  import { onDestroy, tick } from 'svelte'
  import type { MediaCanPlayEvent, MediaDurationChangeEvent, MediaStorage, MediaTimeChangeEvent, MediaVolumeChangeEvent } from 'vidstack'
  import type { EvidenceClipRange } from '@spellbook/shared/evidenceClip'
  import type { EvidenceComment } from '$lib/core'
  import Icon from '$lib/components/ui/Icon.svelte'
  import { readEvidenceVolume, saveEvidenceVolume } from './evidenceViewerState'
  import { EvidencePlayback } from './evidencePlayback'
  import { evidencePositionMs, evidenceSeekPosition } from './evidenceTimeline'
  import EvidenceTimeline from './evidenceTimeline.svelte'
  import EvidenceTrimTimeline from './evidenceTrimTimeline.svelte'
  import { evidenceClipPosition, evidenceSourcePosition, formatEvidenceTime } from './evidenceTrimState'

  export let src: string
  export let poster: string | null = null
  export let menuContainer: string | null = null
  export let onView: (() => void) | null = null
  export let comments: EvidenceComment[] = []
  export let selectedCommentId: number | null = null
  export let onSelectComment: (id: number) => void = () => undefined
  export let onTimeChange: (positionMs: number) => void = () => undefined
  export let trim: { range: EvidenceClipRange | null, durationMs: number | null, disabled: boolean,
    onChange: (startMs: number, endMs: number) => void } | null = null
  export let onSourceDuration: (durationMs: number) => void = () => undefined
  export let onPreviewState: (state: `loading` | `ready` | `failed`) => void = () => undefined
  let player: HTMLElementTagNameMap[`media-player`] | undefined
  let positionMs = 0
  let observedRange: EvidenceClipRange | null = null
  let pendingPosition: number | null = null
  let disposed = false
  onDestroy(() => disposed = true)
  $: trimming = trim !== null
  $: source = trimming ? { src, type: `video/mp4` as const } : src
  $: selectedRange = trim?.range ?? null
  $: currentTimeLabel = selectedRange ? formatEvidenceTime(Math.floor(evidenceClipPosition(selectedRange, positionMs) / 1000) * 1000) : `0:00`
  $: selectedDuration = selectedRange ? formatEvidenceTime(Math.round((selectedRange.endMs - selectedRange.startMs) / 100) * 100) : `0:00`
  $: trimDisabled = Boolean(trim && (trim.disabled || !selectedRange || !trim.durationMs))
  $: if (trimming) void syncTrim(player, selectedRange)
  let durationMs = 0
  let viewed = false
  const playback = new EvidencePlayback()
  let volume = 0.5
  try { if (typeof window !== `undefined`) volume = readEvidenceVolume(window.localStorage) }
  catch { /* Playback remains usable when storage is unavailable. */ }

  const storage: MediaStorage = {
    getVolume: async () => volume,
    getMuted: async () => null,
    getTime: async () => null,
    getLang: async () => null,
    getCaptions: async () => null,
    getPlaybackRate: async () => null,
    getVideoQuality: async () => null,
    getAudioGain: async () => null
  }

  function volumeChanged(event: MediaVolumeChangeEvent): void {
    if (!event.triggers.hasType(`media-volume-change-request`) && !event.triggers.hasType(`media-unmute-request`)) return
    volume = event.detail.volume
    try { saveEvidenceVolume(window.localStorage, volume) }
    catch { /* Playback remains usable when storage is unavailable. */ }
  }

  function startWatching(): void {
    if (!trim && player && !player.paused && !player.state.seeking && !player.state.waiting && !document.hidden) {
      playback.start(player.currentTime, performance.now())
    }
  }

  function sampleWatching(stop = false): void {
    if (!player || trim) return
    if (document.hidden) {
      playback.suspend()
      return
    }
    const reached = stop
      ? playback.stop(player.currentTime, performance.now(), player.playbackRate)
      : playback.sample(player.currentTime, performance.now(), player.playbackRate)
    if (!viewed && reached) {
      viewed = true
      onView?.()
    }
  }

  function visibilityChanged(): void {
    if (document.hidden) playback.suspend()
    else startWatching()
  }

  export function getPositionMs(): number {
    if (selectedRange) return evidenceSourcePosition(selectedRange, Math.round((player?.currentTime ?? 0) * 1000))
    return evidencePositionMs(player?.currentTime ?? 0, player?.duration)
  }

  export function seek(positionMs: number): void {
    if (selectedRange && player) {
      if (!trimDisabled) {
        if (pendingPosition !== null) pendingPosition = positionMs
        else seekTrim(positionMs)
      }
      return
    }
    const position = evidenceSeekPosition(positionMs, (player?.duration ?? 0) * 1000)
    if (!player || position === null) return
    playback.suspend()
    player.currentTime = position / 1000
    onTimeChange(position)
  }

  function timeChanged(): void {
    sampleWatching()
    onTimeChange(getPositionMs())
  }

  function durationChanged(event: MediaDurationChangeEvent): void {
    durationMs = Number.isFinite(event.detail) && event.detail > 0 ? Math.floor(event.detail * 1000) : 0
  }

  async function syncTrim(target: typeof player, range: EvidenceClipRange | null): Promise<void> {
    if (!target) return
    if (!range) { target.pause()
      observedRange = null
      pendingPosition = null
      return
    }
    if (observedRange?.startMs === range.startMs && observedRange.endMs === range.endMs) return
    pendingPosition = positionMs
    observedRange = { ...range }
    await tick()
    if (!disposed && target === player && selectedRange?.startMs === range.startMs && selectedRange.endMs === range.endMs) applyTrimPosition()
  }

  function applyTrimPosition(): void {
    if (disposed || !player || !selectedRange || pendingPosition === null) return
    if (!player.state.canPlay) return
    // Native readiness avoids the player's throttled seek state.
    if (isVideoProvider(player.provider) && (player.provider.media.seeking || player.provider.media.readyState < 2)) return
    if (!player.paused) { void player.pause()
      return
    }
    const position = pendingPosition
    pendingPosition = null
    player.remoteControl.changeClipStart(selectedRange.startMs / 1000)
    player.remoteControl.changeClipEnd(selectedRange.endMs / 1000)
    seekTrim(position)
  }

  function seekTrim(sourceMs: number): void {
    if (!player || !selectedRange || !isVideoProvider(player.provider)) return
    const position = evidenceSourcePosition(selectedRange, evidenceClipPosition(selectedRange, sourceMs))
    player.provider.setCurrentTime(position / 1000)
  }

  function paused(): void {
    sampleWatching(true)
    applyTrimPosition()
  }

  function sourceTimeChanged(event: MediaTimeChangeEvent): void {
    if (trimming) positionMs = Math.round(event.detail * 1000)
  }

  function sourceReady(event: MediaCanPlayEvent): void {
    if (disposed) return
    if (Number.isFinite(event.detail.duration) && event.detail.duration > 0) onSourceDuration(Math.round(event.detail.duration * 1000))
    onPreviewState(`ready`)
    applyTrimPosition()
  }

  function sourceFailed(): void {
    playback.suspend()
    if (!disposed) onPreviewState(`failed`)
  }

  function sourceError(event: Event): void {
    if (event.target === player || trimming) sourceFailed()
  }

  function changeRange(startMs: number, endMs: number): void {
    if (!trim || trimDisabled) return
    positionMs = getPositionMs()
    trim.onChange(startMs, endMs)
  }

  function playClip(): void {
    if (!selectedRange || !player || !isVideoProvider(player.provider)) return
    const position = Math.round(player.provider.media.currentTime * 1000)
    if (position < selectedRange.startMs || position >= selectedRange.endMs) seekTrim(selectedRange.startMs)
  }

  function trimKeydown(event: KeyboardEvent): void {
    if (event.key !== `Escape` || event.defaultPrevented || !trim || !player?.state.fullscreen) return
    event.preventDefault()
    event.stopPropagation()
    player.remoteControl.exitFullscreen(`prefer-media`, event)
  }

  function trimKeyboard(node: HTMLElement) {
    node.addEventListener(`keydown`, trimKeydown)
    return { destroy: () => node.removeEventListener(`keydown`, trimKeydown) }
  }

  function selectComment(id: number): void {
    const comment = comments.find(item => item.id === id)
    if (typeof comment?.positionMs === `number`) seek(comment.positionMs)
    selectedCommentId = id
    onSelectComment(id)
  }
</script>

<svelte:document on:visibilitychange={visibilityChanged} />

<media-player bind:this={player} use:trimKeyboard title="Cheating evidence" src={source} {storage} poster={poster ?? undefined} autoplay={!trimming} playsinline preload="auto"
  data-trim={trimming || undefined} keyDisabled={trimDisabled || trimming && pendingPosition !== null}
  on:volume-change={volumeChanged} on:playing={startWatching} on:seeked={() => { startWatching(); applyTrimPosition() }} on:rate-change={startWatching}
  on:duration-change={durationChanged} on:time-update={timeChanged} on:pause={paused} on:ended={() => sampleWatching(true)}
  on:waiting={() => sampleWatching(true)} on:seeking={() => playback.suspend()} on:error|capture={sourceError}
  on:time-change={sourceTimeChanged} on:can-play={sourceReady} on:play={playClip}>
  <media-provider></media-provider>
  {#if trim}
    <media-controls class="trim-controls">
      {#if selectedRange && trim.durationMs}
        <EvidenceTrimTimeline durationMs={trim.durationMs} range={selectedRange} {positionMs} disabled={trimDisabled} onChange={changeRange} onSeek={seek} />
      {/if}
      <media-controls-group class="trim-control-row">
        <media-play-button disabled={trimDisabled || pendingPosition !== null}>
          <span class="when-paused"><Icon name="fa-play" size="md" /></span><span class="when-playing"><Icon name="fa-pause" size="md" /></span>
        </media-play-button>
        <media-mute-button>
          <span class="when-muted"><Icon name="fa-volume-xmark" size="md" /></span><span class="when-audible"><Icon name="fa-volume-high" size="md" /></span>
        </media-mute-button>
        <media-volume-slider class="vds-slider">
          <div class="vds-slider-track"></div><div class="vds-slider-track-fill vds-slider-track"></div><div class="vds-slider-thumb"></div>
        </media-volume-slider>
        <span class="trim-time">{currentTimeLabel} / {selectedDuration}</span>
        <media-fullscreen-button>
          <span class="when-windowed"><Icon name="fa-expand" size="md" /></span><span class="when-fullscreen"><Icon name="fa-compress" size="md" /></span>
        </media-fullscreen-button>
      </media-controls-group>
    </media-controls>
  {:else}
    <media-video-layout {menuContainer} colorScheme="dark"></media-video-layout>
    <EvidenceTimeline {player} {comments} {durationMs} {selectedCommentId} onSelectComment={selectComment} />
  {/if}
</media-player>

<style lang="scss">
  media-player { width: 100%; height: 100%; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; aspect-ratio: auto; --video-border-radius: 0; }
  media-provider { min-width: 0; height: 100%; aspect-ratio: auto; }
  media-player :global(video) { width: 100%; height: 100%; aspect-ratio: auto; object-fit: contain; }
  media-player[data-trim] { display: grid; grid-template-rows: auto auto; height: auto; max-height: none; overflow: hidden; border-radius: var(--radius); background: black; --media-brand: var(--color-accent-primary); }
  media-player[data-trim] media-provider { height: auto; max-height: 300px; aspect-ratio: 16 / 9; }
  .trim-controls { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gutter-sm); padding: var(--gutter-sm) var(--gutter-md); background: var(--color-dark-primary); }
  .trim-controls :global(.trim-timeline) { pointer-events: auto; }
  .trim-control-row { min-width: 0; display: flex; align-items: center; gap: var(--gutter-sm); pointer-events: auto; }
  .trim-control-row media-play-button, .trim-control-row media-mute-button, .trim-control-row media-fullscreen-button { display: grid; place-items: center; width: 32px; height: 32px; border-radius: var(--radius); color: var(--color-light-primary); cursor: pointer; }
  .trim-control-row :global([role=button]:focus-visible) { outline: 1px solid var(--color-accent-primary); }
  .trim-control-row media-play-button:global([data-disabled]) { opacity: 0.5; cursor: default; }
  media-play-button:global([data-paused]) .when-playing, media-play-button:global(:not([data-paused])) .when-paused,
  media-mute-button:global([data-muted]) .when-audible, media-mute-button:global(:not([data-muted])) .when-muted,
  media-fullscreen-button:global([data-active]) .when-windowed, media-fullscreen-button:global(:not([data-active])) .when-fullscreen { display: none; }
  .trim-control-row media-volume-slider { width: 64px; min-width: 32px; height: 32px; }
  .trim-time { white-space: nowrap; font-size: var(--font-size-xs); color: var(--color-light-secondary); font-variant-numeric: tabular-nums; }
  .trim-control-row media-fullscreen-button { margin-left: auto; }
  media-player[data-trim]:global([data-fullscreen]) { height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
  media-player[data-trim]:global([data-fullscreen]) media-provider { height: 100%; max-height: none; aspect-ratio: auto; }
</style>
