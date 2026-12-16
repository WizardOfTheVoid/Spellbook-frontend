<script lang="ts">
  import { publicErrorMessage } from '@spellbook/shared/publicErrors'
  import { onDestroy } from 'svelte'
  import Button from '../ui/Button.svelte'
  import Input from '../ui/Input.svelte'
  import Select from '../ui/Select.svelte'
  import Tag from '../ui/Tag.svelte'
  import { articleStatus } from './contentLibraryModel'
  import type { ContentApprovedRevision } from '@spellbook/shared/content/contentArticles'
  import type { ContentDeliveryStatus } from '../../../../../shared/contentDeskBridge'
  import type { ContentPublicationActions } from './contentPublicationActions'
  import type { ContentDraft } from './contentTypes'

  export let draft: ContentDraft
  export let actions: ContentPublicationActions
  export let busy: boolean
  export let onWithdraw: (() => void) | undefined = undefined
  export let onRestore: ((id: string) => Promise<boolean>) | undefined = undefined
  let status: ContentDeliveryStatus | null = null
  let history: ContentApprovedRevision[] | null = null
  let selected = ``
  let error = ``
  let selectedRepair = ``
  let messageLink = ``
  let reading = false
  let reviewing = false
  let generation = 0
  let timer: ReturnType<typeof setTimeout>
  $: version = `${draft.id}:${draft.publicationVersion}`
  $: start(version)

  function start(_version: string) {
    clearTimeout(timer)
    selectedRepair = ``
    messageLink = ``
    status = null
    history = null
    reading = false
    reviewing = false
    error = ``
    void readStatus(++generation)
  }
  async function readStatus(token: number) {
    try {
      const result = await actions.status(draft.id)
      if (token !== generation) return
      status = result
      if (!result.attention) { reviewing = false
        selectedRepair = `` }
      error = ``
      if (result.pending) timer = setTimeout(() => void readStatus(token), 10000)
    } catch { if (token === generation) error = `Could not load the announcement status.` }
  }
  async function run(action: () => Promise<void>) {
    const token = generation
    if (reading || busy) return
    reading = true
    error = ``
    try { await action() }
    catch (failure) { if (token === generation) error = publicErrorMessage(failure, `Try again.`) }
    finally { if (token === generation) reading = false }
  }
  async function loadHistory() {
    const token = generation
    const revisions = await actions.history(draft.id)
    if (token === generation) {
      history = revisions
      selected = revisions[0]?.id ?? ``
    }
  }
  async function retry() {
    const token = generation
    await actions.retry(draft)
    if (token === generation) { clearTimeout(timer)
      await readStatus(token) }
  }
  onDestroy(() => { generation++
    clearTimeout(timer) })
</script>

<section class="content-inspector-section content-publication" aria-label="Publication">
  <div class="content-publication-row content-publication-heading">
    <h3>{draft.deletedAt ? `Announcement removal` : `Publication`}</h3>
    <Tag label={articleStatus(draft)} compact />
  </div>
  <div class="content-publication-row">
    <span class="content-muted">Discord</span>
    <span class="content-delivery-state" class:attention={Boolean(status?.attention || status?.failed)} class:pending={Boolean(status?.pending)} class:delivered={Boolean(status?.delivered)}>
      {status ? status.attention ? `Needs attention` : status.failed ? `Delivery failed` : status.pending ? `Sending…` : status.delivered ? `Up to date` : `Not sent` : error ? `Unavailable` : `Checking…`}
    </span>
  </div>
  {#if status?.attention || status?.failed}
    <div class="content-publication-controls">
      {#if status.attention}
        <Button label={reviewing ? `Close review` : `Review announcement`} size="sm" expanded={reviewing} disabled={busy || reading} onClick={() => {
          reviewing = !reviewing
          selectedRepair = reviewing && status?.repairs?.length === 1 ? status.repairs[0].guildId : ``
          messageLink = ``
        }} />
      {/if}
      {#if status.failed}<Button label="Retry delivery" size="sm" disabled={!(status.retryable ?? status.failed) || busy || reading} onClick={() => void run(retry)} />{/if}
    </div>
  {/if}
  {#if reviewing}
    <div class="content-announcement-review">
      {#each (status?.repairs ?? []) as target (target.guildId)}
        <div class="content-announcement-target">
          <h4>{target.guildName?.trim() || `Discord announcement`}</h4>
          {#if selectedRepair !== target.guildId}
            <Button label="Review" size="sm" disabled={busy || reading} onClick={() => { selectedRepair = target.guildId
              messageLink = `` }} />
          {:else}
            {#if target.action === `locate`}
              <Input label="Original Discord message link" type="url" value={messageLink} placeholder="Paste message link" disabled={busy || reading} onChange={value => messageLink = value} />
            {:else if target.action === `useOriginal`}
              <p>Update the original release announcement in this server?</p>
            {:else if target.action === `reannounce`}
              <p>The announcement was deleted. Send the approved article again?</p>
            {:else}
              <p>Choose an updates channel in Discord settings, then check again.</p>
            {/if}
            <div class="content-publication-controls">
              <Button size="sm" label={target.action === `locate` ? `Check message` : target.action === `reannounce` ? `Reannounce` : target.action === `useOriginal` ? `Update announcement` : `Check channel`}
                disabled={busy || reading || (target.action === `locate` && !messageLink.trim())} onClick={() => void run(async () => {
                  const token = generation
                  await actions.repair(draft, target, messageLink.trim() || undefined)
                  if (token === generation) { selectedRepair = ``
                    reviewing = false
                    await readStatus(token) }
                })} />
              <Button label="Cancel" size="sm" disabled={reading} onClick={() => { selectedRepair = ``
                reviewing = false }} />
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
  {#if error}<div class="content-publication-error" role="alert"><p>{error}</p><Button label="Refresh" size="sm" disabled={busy || reading} onClick={() => void run(() => readStatus(generation))} /></div>{/if}
  {#if onRestore || draft.liveRevisionId && onWithdraw}
    <div class="content-publication-footer">
      {#if onRestore}<Button label="Version history" size="sm" disabled={busy || reading} onClick={() => history ? history = null : void run(loadHistory)} />{/if}
      {#if draft.liveRevisionId && onWithdraw}<Button label="Unpublish" variant="danger" size="sm" disabled={busy || reading} onClick={onWithdraw} />{/if}
    </div>
  {/if}
  {#if onRestore && history}
    <div class="content-publication-history">
      <Select label="Approved versions" value={selected} options={history.map(item => ({ value: item.id, label: `${item.content.title} · ${new Date(item.approvedAt).toLocaleString()}` }))} disabled={busy || reading} onChange={value => selected = value} />
      <Button label="Restore to draft" size="sm" disabled={!selected || busy || reading} onClick={() => void run(async () => { await onRestore?.(selected) })} />
    </div>
  {/if}
</section>
