<script lang="ts">
  import { publicErrorMessage } from '@spellbook/shared/publicErrors'
  import { onDestroy } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import type { ContentAssetSession } from './contentAssets'
  import { coverPositionForDrag } from './contentCoverPosition'
  import { playContentDragSfx } from './contentDragSfx'

  export let assetSession: ContentAssetSession
  export let assetId: string | null = null
  export let label = `Cover image`
  export let alt = ``
  export let compact = false
  export let reposition = false
  export let position = 50
  export let onPosition: (value: number) => void = () => {}
  export let onChange: (id: string | null) => void
  let input: HTMLInputElement
  let url = ``
  let loading = false
  let error = ``
  let request = 0
  let closed = false
  let drag: { y: number, position: number, overflow: number } | null = null
  function startPosition(event: PointerEvent) {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
    const holder = event.currentTarget
    const image = holder.querySelector(`img`)
    if (!image?.naturalWidth) return
    event.preventDefault()
    const scale = Math.max(holder.clientWidth / image.naturalWidth, holder.clientHeight / image.naturalHeight)
    const overflow = image.naturalHeight * scale - holder.clientHeight
    if (overflow <= 0) return
    drag = { y: event.clientY, position, overflow }
    holder.setPointerCapture(event.pointerId)
    playContentDragSfx(`drag-start`)
  }
  function movePosition(event: PointerEvent) { if (drag) onPosition(coverPositionForDrag(drag.position, event.clientY - drag.y, drag.overflow)) }
  function endPosition(event: PointerEvent) {
    if (!drag) return
    movePosition(event)
    playContentDragSfx(Math.abs(event.clientY - drag.y) > 2 ? `drop` : `snap`)
    drag = null
    if (event.currentTarget instanceof HTMLElement && event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }
  function cancelPosition() {
    if (drag) playContentDragSfx(`snap`)
    drag = null
  }
  function positionKey(event: KeyboardEvent) {
    if (![`ArrowUp`, `ArrowDown`, `Home`, `End`].includes(event.key)) return
    event.preventDefault()
    onPosition(event.key === `Home` ? 0 : event.key === `End` ? 100 : Math.max(0, Math.min(100, position + (event.key === `ArrowUp` ? 2 : -2))))
  }
  $: void load(assetId, assetSession)
  async function load(id: string | null, session: ContentAssetSession) {
    const token = ++request
    url = ``
    if (!id) return
    try { const next = await session.resolve(id)
      if (!closed && token === request) url = next
    } catch { if (!closed && token === request) error = `This image could not be loaded.` }
  }
  async function upload(file?: File) {
    if (!file || loading) return
    loading = true
    error = ``
    try { const image = await assetSession.upload(file)
      if (!closed) onChange(image.id)
    } catch (failure) { if (!closed) error = publicErrorMessage(failure, `Could not save the image.`) }
    finally { if (!closed) { loading = false
      input.value = `` } }
  }
  onDestroy(() => { closed = true
    request++ })
</script>

<div class="content-image-upload" class:compact>
  <input bind:this={input} type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif" aria-label={`Choose ${label.toLowerCase()}`} class="content-file-input" on:change={event => void upload(event.currentTarget.files?.[0])} />
  {#if url}
    {#if reposition}<div class="content-cover-crop" class:dragging={drag !== null} role="slider" tabindex="0" aria-label="Cover image position" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(position)} on:pointerdown={startPosition} on:pointermove={movePosition} on:pointerup={endPosition} on:pointercancel={cancelPosition} on:keydown={positionKey}><img src={url} {alt} draggable="false" style:object-position={`50% ${position}%`} /><span><Icon name="fa-up-down" /> Drag to reposition</span></div>
    {:else}<img src={url} {alt} />{/if}
  {/if}
  <button type="button" class="content-upload-target" disabled={loading} on:click={() => input.click()}>
    <Icon name={url ? `fa-image` : `fa-cloud-arrow-up`} size="lg" />
    <strong>{loading ? `Saving image…` : url ? `Replace ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}</strong>
    {#if !compact && !url}<small>Optional · PNG, JPEG, WebP, AVIF or GIF · up to 10 MB</small>{/if}
  </button>
  {#if assetId}<div class="content-image-actions"><IconButton icon="fa-trash" tone="danger" size="sm" ariaLabel={`Remove ${label.toLowerCase()}`} disabled={loading} onClick={() => onChange(null)} /></div>{/if}
  {#if error}<p role="alert" class="content-inline-error">{error}</p>{/if}
</div>
