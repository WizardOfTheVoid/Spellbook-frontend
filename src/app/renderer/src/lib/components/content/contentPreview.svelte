<script lang="ts">
  import { publicErrorMessage } from '@spellbook/shared/publicErrors'
  import { onMount, tick } from 'svelte'
  import '@bloklabs/core/view.css'
  import ContentDiscordPreview from './contentDiscordPreview.svelte'
  import ContentDownloadCta from './contentDownloadCta.svelte'
  import Button from '../ui/Button.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import Tabs from '../ui/tabs.svelte'
  import type { ContentPreviewModel } from './contentPreviewModel'
  import { enhanceImageComparisons } from '@spellbook/shared/content/imageCompareController.js'
  import './imageCompare/imageCompare.scss'
  function comparisonPreview(node: HTMLElement, _html: string) {
    let generation = 0
    let cleanup = () => {}
    async function refresh() {
      const current = ++generation
      await tick()
      if (generation !== current) return
      cleanup()
      cleanup = enhanceImageComparisons(node)
    }
    void refresh()
    return { update: () => { void refresh() }, destroy: () => { generation++
      cleanup() } }
  }
  export let preview: ContentPreviewModel
  export let onClose: () => void
  export let onShare: (() => Promise<void>) | null = null
  let sharing = false
  let shareError = ``
  async function share() {
    if (!onShare || sharing) return
    sharing = true
    shareError = ``
    try { await onShare() }
    catch (error) { shareError = publicErrorMessage(error, `Could not share the article. Try again.`) }
    finally { sharing = false }
  }
  let mode: `website` | `discord` = `website`
  let dialog: HTMLDialogElement
  let backdropPointer: { id: number, x: number, y: number } | null = null
  function isBackdrop(event: PointerEvent) {
    const bounds = dialog.getBoundingClientRect()
    return event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
  }
  function pointerDown(event: PointerEvent) {
    backdropPointer = event.button === 0 && event.isPrimary && isBackdrop(event) ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null
  }
  function pointerUp(event: PointerEvent) {
    const start = backdropPointer
    const close = start && event.button === 0 && start.id === event.pointerId && Math.hypot(start.x - event.clientX, start.y - event.clientY) <= 5 && isBackdrop(event)
    backdropPointer = null
    if (close) onClose()
  }
  onMount(() => { const previous = document.activeElement
    dialog.showModal()
    return () => { dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus() } })
</script>

<dialog bind:this={dialog} class="content-preview-dialog" on:close={onClose} on:cancel={onClose} on:pointerdown={pointerDown} on:pointerup={pointerUp} on:pointercancel={() => backdropPointer = null} aria-label="Article preview">
  <header><div><span class="content-eyebrow">ARTICLE PREVIEW</span><h2>{preview.website.title || `Preview your article`}</h2></div><div class="content-preview-actions">{#if onShare}<Button label={sharing ? `Sharing…` : `Share`} icon="fa-share-nodes" size="sm" disabled={sharing} onClick={() => void share()} />{/if}<IconButton icon="fa-xmark" ariaLabel="Close preview" size="sm" onClick={onClose} /></div></header>
  {#if shareError}<p role="alert" class="content-inline-error">{shareError}</p>{/if}
  <div class="content-preview-tabs"><Tabs items={[{ value: `website`, label: `Website` }, { value: `discord`, label: `Discord` }]} value={mode} label="Preview format" compact panel={false} onChange={value => mode = value as typeof mode} /></div>
  <div class="content-preview-body">
    {#if mode === `website`}
      <article class="content-website-preview" data-blok-theme="dark">
        <header class="content-article-heading"><h1>{preview.website.title || `Untitled article`}</h1><p class="content-preview-summary">{preview.website.summary}</p></header>
        {#if preview.website.coverUrl}<img class="content-preview-cover" src={preview.website.coverUrl} alt={preview.website.coverAlt} style:object-position={`50% ${preview.website.coverPosition}%`} />{/if}
        {#if preview.website.downloadUrl}<ContentDownloadCta url={preview.website.downloadUrl} placement="top" />{/if}
        <div class="content-article-body" use:comparisonPreview={preview.website.bodyHtml}>{@html preview.website.bodyHtml}</div>
        {#if preview.website.downloadUrl}<ContentDownloadCta url={preview.website.downloadUrl} placement="bottom" />{/if}
      </article>
    {:else}<div class="content-discord-preview"><ContentDiscordPreview title={preview.discord.title} summary={preview.discord.summary} imageUrl={preview.discord.imageUrl} /></div>{/if}
  </div>
</dialog>
