<script lang="ts">
  import { onMount } from 'svelte'
  import { parseRankAbuseSettings, type RankAbuseSettings } from '@spellbook/shared/forensics/rankAbuse'
  import { getServerApi } from '$lib/core'
  import { unwrap } from '$lib/utils/apiResult'
  import { notifySuccess } from '$lib/notifications/notificationEvents'
  import Button from '../../ui/Button.svelte'
  import EmptyState from '../../ui/EmptyState.svelte'
  import PanelHeader from '../../ui/PanelHeader.svelte'
  import Input from '../../ui/Input.svelte'

  export let onDenied: () => void
  let rank = ``
  let months = ``
  let ready = false
  let busy = false
  let error = ``
  let disposed = false

  onMount(() => {
    void request()
    return () => { disposed = true }
  })

  async function request(save = false) {
    if (busy) return
    busy = true
    error = ``
    try {
      const api = getServerApi().forensics.rankAbuse
      const result = save ? await api.saveSettings(parseRankAbuseSettings({
        rankThreshold: rank.trim() ? Number(rank) : NaN, activeMonths: Number(months)
      })) : await api.settings()
      const data = await unwrap<RankAbuseSettings>(result, `Couldn't load settings.`)
      if (disposed) return
      rank = String(data.rankThreshold)
      months = String(data.activeMonths)
      ready = true
      if (save) notifySuccess(`Settings saved for the next scan.`)
    } catch (cause) {
      if (disposed) return
      const status = (cause as { status?: number })?.status
      if (status === 401 || status === 403) return onDenied()
      error = cause instanceof RangeError ? cause.message : `Couldn't ${save ? `save` : `load`} settings. Try again.`
    } finally {
      busy = false
    }
  }
</script>

<section class="panel-view player-forensics forensic-settings">
  <PanelHeader title="Settings" eyebrow="Player Forensics" />
  {#if ready}
    <form on:submit|preventDefault={() => void request(true)}>
      <PanelHeader title="Rank abuse" variant="section" />
      <Input label="Flag gains above" type="number" value={rank} min={0} step={1} required disabled={busy}
        hint="Ranks gained in one day" onChange={value => rank = value} />
      <Input label="Active within" type="number" value={months} min={1} step={1} required disabled={busy}
        hint="Months since the player was last active" onChange={value => months = value} />
      <p>Changes apply to everyone from the next scan.</p>
      {#if error}<p role="alert">{error}</p>{/if}
      <Button label={busy ? `Saving…` : `Save`} variant="primary" icon="fa-check" disabled={busy} onClick={() => void request(true)} />
    </form>
  {:else if error}
    <EmptyState title={error} message="Retry" onClick={() => void request()} />
  {:else}
    <EmptyState title="Loading settings" message="" />
  {/if}
</section>

<style>
  .forensic-settings { display: flex; flex-direction: column; gap: var(--gutter-lg); height: 100%; overflow: auto; padding-block: var(--gutter-lg); }
  form { display: grid; gap: var(--gutter-lg); max-width: 460px; margin-inline: var(--gutter-lg); }
  p { margin: 0; color: var(--color-light-secondary); font-size: var(--font-size-sm); }
  p[role=alert] { color: var(--color-danger); }
  form :global(button) { justify-self: start; }
</style>
