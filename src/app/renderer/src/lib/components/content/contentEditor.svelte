<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { OutputData } from '@bloklabs/core'
  import Button from '../ui/Button.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import Tag from '../ui/Tag.svelte'
  import ContentBlockEditor from './contentBlockEditor.svelte'
  import ContentImageUpload from './contentImageUpload.svelte'
  import type { ContentAssetSession } from './contentAssets'
  import type { ContentEditorState } from './contentEditorController'
  import { articleStatus } from './contentLibraryModel'
  import type { ContentDraft, ContentDraftPatch } from './contentTypes'

  export let draft: ContentDraft
  export let publicUrl: string | null = null
  export let saveState: ContentEditorState[`saveState`]
  export let assetSession: ContentAssetSession
  export let disabled = false
  export let publishEnabled = false
  export let onPublish: () => void = () => {}
  export let onPatch: (patch: ContentDraftPatch) => void
  export let onDirty: () => void
  export let onRegisterReader: (read: () => Promise<OutputData>) => () => void
  export let onPreview: () => void
  export let onDelete: () => void
  export let onLibrary: () => void
  export let onInspector: () => void
  export let onFocusLayer: (id: string) => void
  let stopReader: (() => void) | undefined
  let blockEditor: ContentBlockEditor
  export async function focusLayer(id: string) { return await blockEditor?.focusLayer(id) ?? false }
  export async function moveLayer(id: string, target: string, after: boolean) { return await blockEditor?.moveLayer(id, target, after) ?? false }
  export async function removeLayer(id: string) { return await blockEditor?.removeLayer(id) ?? false }
  export async function menuLayer(id: string) { return await blockEditor?.menuLayer(id) ?? false }
  function ready(read: () => Promise<OutputData>) { stopReader?.()
    stopReader = onRegisterReader(read) }
  onDestroy(() => stopReader?.())
</script>

<header class="content-document-header">
  <div class="content-document-identity"><div class="content-library-toggle"><IconButton icon="fa-sidebar" ariaLabel="Open library" size="sm" onClick={onLibrary} /></div><div><div class="content-document-heading"><h2>{#if publicUrl}<a href={publicUrl} target="_blank" rel="noopener noreferrer" title="Open published article"><span>{draft.title || (draft.kind === `release` ? `New release` : `New article`)}</span><Icon name="fa-arrow-up-right-from-square" size="sm" /></a>{:else}{draft.title || (draft.kind === `release` ? `New release` : `New article`)}{/if}</h2><Tag label={articleStatus(draft)} compact /></div><p><Icon name={draft.kind === `release` ? `fa-box-open` : `fa-newspaper`} size="sm" />{draft.kind === `release` ? `Release article` : `News article`}</p></div></div>
  <div class="content-document-actions"><span class="content-save-state" class:saved={saveState === `saved`} aria-live="polite">{saveState === `saved` ? `✓ Saved` : saveState === `saving` ? `Saving…` : saveState === `error` || saveState === `conflict` ? `Not saved` : saveState === `idle` ? `New draft` : `Unsaved changes`}</span><Button label="Preview" icon="fa-eye" size="sm" {disabled} onClick={onPreview} /><IconButton icon="fa-trash" tone="danger" ariaLabel="Delete draft" tooltip="Delete draft" size="sm" {disabled} onClick={onDelete} /><Button label={draft.liveRevisionId ? `Update` : `Publish`} icon="fa-arrow-up-from-bracket" variant="primary" size="sm" disabled={disabled || !publishEnabled} onClick={onPublish} /><div class="content-inspector-toggle"><IconButton icon="fa-sliders" ariaLabel="Open article details" size="sm" onClick={onInspector} /></div></div>
</header>
<section class="content-writing" aria-label="Article editor" class:busy={disabled} inert={disabled}>
  <div class="content-editor-paper">
    <label class="content-visually-hidden" for="content-article-title">Article title</label><input id="content-article-title" class="content-title-input" placeholder="Give your article a title…" value={draft.title} on:input={event => onPatch({ title: event.currentTarget.value })} />
    <label class="content-visually-hidden" for="content-summary">Article summary</label><textarea id="content-summary" class="content-summary-input" rows="1" placeholder="A short introduction to your article…" value={draft.summary} on:input={event => onPatch({ summary: event.currentTarget.value })}></textarea>
    <ContentImageUpload {assetSession} assetId={draft.coverAssetId} alt={draft.coverAlt} reposition position={draft.coverPosition ?? 50} onPosition={coverPosition => onPatch({ coverPosition })} onChange={coverAssetId => onPatch({ coverAssetId, coverPosition: 50 })} />
    <ContentBlockEditor bind:this={blockEditor} accountId={draft.accountId} documentId={draft.id} body={draft.body} {assetSession} {onDirty} {onFocusLayer} onReady={ready} />
  </div>
</section>
