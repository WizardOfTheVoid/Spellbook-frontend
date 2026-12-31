<script lang="ts">
  import type { ContentPublicUrlMode } from '@spellbook/shared/content/contentPublic'
  import { contentAuthoringAddress } from '@spellbook/shared/content/contentUrls'
  import { onDestroy } from 'svelte'
  import Tabs from '../ui/tabs.svelte'
  import Input from '../ui/Input.svelte'
  import Textarea from '../ui/Textarea.svelte'
  import Select from '../ui/Select.svelte'
  import DateInput from '../ui/DateInput.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import Button from '../ui/Button.svelte'
  import ContentImageUpload from './contentImageUpload.svelte'
  import ContentDiscordPreview from './contentDiscordPreview.svelte'
  import { contentTeaserText } from './contentPreviewModel'
  import { formatContentTeaser } from '@spellbook/shared/content/contentTeaser'
  import type { ContentDraft, ContentDraftPatch, ReleaseDetails } from './contentTypes'
  import type { ContentAssetSession } from './contentAssets'

  export let draft: ContentDraft
  export let assetSession: ContentAssetSession
  export let disabled = false
  export let publicUrlMode: ContentPublicUrlMode = `id`
  export let tab: `details` | `discord` = `details`
  export let onTab: (value: `details` | `discord`) => void
  export let onPatch: (patch: ContentDraftPatch) => void
  export let onClose: () => void
  let imageUrl: string | null = null
  let imageRequest = 0
  let closed = false
  let teaserInput: HTMLTextAreaElement
  const estimateOptions = [{ value: `tba`, label: `To be announced` }, { value: `day`, label: `Day` }, { value: `month`, label: `Month` }, { value: `quarter`, label: `Quarter` }]
  const imageOptions = [{ value: `article`, label: `Use article cover` }, { value: `custom`, label: `Choose another image` }, { value: `none`, label: `No image` }]
  $: teaser = contentTeaserText(draft)
  $: formatted = formatContentTeaser(draft)
  $: imageId = formatted.imageId
  $: void resolveImage(imageId, assetSession)
  async function resolveImage(id: string | null, session: ContentAssetSession) { const token = ++imageRequest
    imageUrl = null
    if (!id) return
    try { const url = await session.resolve(id)
      if (!closed && token === imageRequest) imageUrl = url
    } catch {} }
  function release(patch: Partial<ReleaseDetails>) { if (draft.releaseDetails) onPatch({ releaseDetails: { ...draft.releaseDetails, ...patch } }) }
  onDestroy(() => { closed = true
    imageRequest++ })
</script>

<aside class="content-inspector" aria-label="Article settings" inert={disabled}>
  <div class="content-inspector-heading">
    <Tabs items={[{ value: `details`, label: `Details` }, { value: `discord`, label: `Discord` }]} value={tab} label="Article settings" compact panel={false} {disabled} onChange={value => onTab(value as typeof tab)} />
    <div class="content-drawer-close"><IconButton icon="fa-xmark" ariaLabel="Close article details" size="sm" {disabled} onClick={onClose} /></div>
  </div>
  {#if tab === `details`}
    <div class="content-inspector-section content-settings-fields">
      <h3>Article details</h3>
      <Input label="URL name" id="content-article-slug" readonly={!contentAuthoringAddress(draft, publicUrlMode).slugEditable} placeholder="article-title" value={draft.slug} {disabled} onChange={slug => onPatch({ slug })} />
      <Input label="Cover description" placeholder="Describe the cover image" value={draft.coverAlt} {disabled} onChange={coverAlt => onPatch({ coverAlt })} />
    </div>
    {#if draft.releaseDetails}
      <div class="content-inspector-section content-settings-fields">
        <h3>Release details <span class="content-optional">Optional</span></h3>
        <Input label="Version" placeholder="e.g. 3.11.0" value={draft.releaseDetails.version} {disabled} onChange={version => release({ version })} />
        <Select label="Estimated release" value={draft.releaseDetails.estimateType} options={estimateOptions} {disabled} onChange={value => release({ estimateType: value as ReleaseDetails[`estimateType`], estimate: `` })} />
        {#if draft.releaseDetails.estimateType === `day`}
          <DateInput label="Estimate" value={draft.releaseDetails.estimate} {disabled} onChange={estimate => release({ estimate })} />
        {:else if draft.releaseDetails.estimateType !== `tba`}
          <Input label="Estimate" type={draft.releaseDetails.estimateType === `month` ? `month` : `text`} placeholder="e.g. Q1 2027" value={draft.releaseDetails.estimate} {disabled} onChange={estimate => release({ estimate })} />
        {/if}
        <DateInput label="Released on" value={draft.releaseDetails.releasedOn} {disabled} onChange={releasedOn => release({ releasedOn })} />
      </div>
    {/if}
    <slot />
  {:else}
    <div class="content-inspector-section content-settings-fields">
      <h3>Discord teaser</h3><p class="content-muted">A short message that links to the full article.</p>
      <Textarea label="Message" rows={5} placeholder="Write a short teaser…" value={teaser} hint={`${teaser.length} characters · Markdown supported`} bind:element={teaserInput} {disabled} onChange={summaryOverride => onPatch({ discordTeaser: { ...draft.discordTeaser, summaryOverride } })} />
      <div class="content-teaser-meta">{#if draft.discordTeaser.summaryOverride !== null}<Button label="Use article summary" size="sm" {disabled} onClick={() => onPatch({ discordTeaser: { ...draft.discordTeaser, summaryOverride: null } })} />{:else}<small>Using article summary</small>{/if}</div>
    </div>
    <div class="content-inspector-section content-settings-fields">
      <Select label="Teaser image" value={draft.discordTeaser.coverMode} options={imageOptions} {disabled} onChange={value => onPatch({ discordTeaser: { ...draft.discordTeaser, coverMode: value as `article` | `custom` | `none` } })} />
      {#if draft.discordTeaser.coverMode === `custom`}<ContentImageUpload {assetSession} assetId={draft.discordTeaser.coverAssetId} label="teaser image" compact onChange={coverAssetId => onPatch({ discordTeaser: { ...draft.discordTeaser, coverAssetId } })} />{/if}
    </div>
    <div class="content-inspector-section"><h3>Message preview</h3><ContentDiscordPreview title={formatted.title} summary={formatted.description} {imageUrl} /></div>
  {/if}
</aside>
