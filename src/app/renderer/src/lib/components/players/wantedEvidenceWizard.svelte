<script lang="ts">
  import { publicErrorMessage } from '@spellbook/shared/publicErrors'
  import { onMount, tick } from 'svelte'
  import { get } from 'svelte/store'
  import type { EvidenceItem } from '$lib/core'
  import type { EvidenceDraft, EvidenceJob } from '@spellbook/shared/evidenceSubmission'
  import { evidenceCategories } from '@spellbook/shared/evidenceSubmission'
  import { cheatOptions, getEvidence } from '$lib/utils/evidenceApi'
  import { fetchPlayerProfile } from '$lib/utils/serverProfilesApi'
  import { getPlayerDisplayName } from '$lib/utils/displayNames'
  import Button from '$lib/components/ui/Button.svelte'
  import Select from '$lib/components/ui/Select.svelte'
  import MultiSelect from '$lib/components/ui/MultiSelect.svelte'
  import PanelHeader from '$lib/components/ui/PanelHeader.svelte'
  import ListRow from '$lib/components/ui/ListRow.svelte'
  import Tag from '$lib/components/ui/Tag.svelte'
  import Icon from '$lib/components/ui/Icon.svelte'
  import ProgressBar from '$lib/components/ui/progressBar.svelte'
  import InfoNotice from '$lib/components/ui/infoNotice.svelte'
  import EvidenceViewer from './evidenceViewer.svelte'
  import PlayerArchive from './PlayerArchive.svelte'
  import EvidenceSourceInput from './evidence/evidenceSourceInput.svelte'
  import EvidenceTrimEditor from './evidence/evidenceTrimEditor.svelte'
  import EvidenceDuplicateNotice from './evidenceDuplicateNotice.svelte'
  import { evidenceSubmission, canReplaceEvidenceDraft } from './evidence/evidenceSubmissionStore'
  import { getEvidenceClipConfirmation, getEvidenceWizardIssue, getEvidenceWizardStep, type EvidenceWizardStep } from './evidence/evidenceWizardState'
  import type { EvidenceImportRow } from './evidence/evidenceImportClient'
  import { formatEvidenceTime } from './evidence/evidenceTrimState'
  import { evidencePlayerSelection, type EvidencePlayerSelection } from './evidence/navigation'
  import { createPlayerArchiveSession } from '$lib/utils/playerArchive'

  export let initialPlayer: EvidencePlayerSelection | null = null
  export let onSubmitted: () => void = () => {}
  let selectedEvidence: EvidenceItem | null = null
  let names: { id: number, name: string }[] = []
  let loadedPlayer: string | null = null
  let error: string | null = null
  let disposed = false
  const initial = get(evidenceSubmission)
  const steps = [{ value: `player`, label: `Player`, title: `Choose a player` },
    { value: `evidence`, label: `Evidence`, title: `Add evidence` }, { value: `details`, label: `Details`, title: `Add details` }]
  let step: EvidenceWizardStep = getEvidenceWizardStep(initial.player, initial.rows)
  let activeKey: string | null = getEvidenceWizardIssue(initial.rows, step === `details` ? `details` : `evidence`)?.key
    ?? initial.rows.find(row => !row.job)?.key ?? initial.rows[0]?.key ?? null
  let previewState: `loading` | `ready` | `failed` = `loading`
  let previewIdentity = ``
  let observedPreview = ``
  let addingSource = false
  let changingSource = false
  let heading: HTMLDivElement
  let currentUser = initial.userId
  let currentPlayer = initial.player?.playfabId ?? null
  let knownKeys = initial.rows.map(row => row.key)
  const search = createPlayerArchiveSession()
  $: player = $evidenceSubmission.player
  $: rows = $evidenceSubmission.rows
  $: busy = $evidenceSubmission.busy
  $: active = rows.find(row => row.key === activeKey) ?? null
  $: hasEditable = rows.some(row => !row.job)
  $: sourcePending = active?.sourceJob ? [`queued`, `running`].includes(active.sourceJob.state) : false
  $: sourceFailed = active?.sourceJob?.state === `failed` || !sourcePending && active?.draft.sourceState === `failed`
  $: sourceRetryable = active?.sourceJob?.state !== `failed` || active.sourceJob.canRetry !== false
  $: stepIndex = steps.findIndex(item => item.value === step)
  $: itemOptions = rows.map((row, index) => {
    const issue = getEvidenceWizardIssue([row], step === `details` ? `details` : `evidence`)
    const status = row.job ? jobLabel(row.job) : issue ? issue.reason === `subtypes` ? `Details needed` : `Check evidence` : null
    return { value: row.key, label: `${index + 1} · ${sourceName(row)}${status ? ` · ${status}` : ``}` }
  })
  $: activeImage = active ? (active.file?.kind ?? active.draft.metadata?.mediaKind ?? (active.draft.source.kind === `file` ? active.draft.source.mediaKind : null)) === `image` : false
  $: previewIdentity = active ? `${$evidenceSubmission.userId}:${active.key}:${active.draft.sourceRevision}:${active.previewUrl}` : ``
  $: if (previewIdentity !== observedPreview) { observedPreview = previewIdentity
    previewState = `loading`
  }
  $: nameOptions = [{ value: `none`, label: `None listed` }, ...names.map(name => ({ value: String(name.id), label: name.name }))]
  $: if (player?.playfabId !== loadedPlayer) void loadNames(player?.playfabId ?? null)
  $: canContinue = active && !active.job && !busy && !addingSource && !changingSource && previewState === `ready`
    && (activeImage || getEvidenceClipConfirmation(active) !== null)
  $: detailsIssue = getEvidenceWizardIssue(rows, `details`)
  $: nextDetails = active?.edit.subtypes.length && detailsIssue?.reason === `subtypes` && detailsIssue.key !== activeKey ? detailsIssue.key : null
  $: canSubmit = hasEditable && !busy && detailsIssue === null

  onMount(() => {
    const completed = new Set<number>()
    const stop = evidenceSubmission.subscribe(state => {
      const changed = state.userId !== currentUser || (state.player?.playfabId ?? null) !== currentPlayer
      const replaced = state.rows.length > 0 && !state.rows.some(row => knownKeys.includes(row.key))
      if (changed || replaced) {
        step = getEvidenceWizardStep(state.player, state.rows)
        activeKey = getEvidenceWizardIssue(state.rows, step === `details` ? `details` : `evidence`)?.key ?? state.rows.find(row => !row.job)?.key ?? state.rows[0]?.key ?? null
        addingSource = false
        changingSource = false
      }
      if (!state.rows.some(row => row.key === activeKey) || state.rows.find(row => row.key === activeKey)?.job && state.rows.some(row => !row.job)) {
        activeKey = state.rows.find(row => !row.job)?.key ?? state.rows[0]?.key ?? null
      }
      const issue = getEvidenceWizardIssue(state.rows, `evidence`)
      if (state.rows.length && state.rows.every(row => row.job)) step = `details`
      if (step === `details` && issue) { step = `evidence`
        activeKey = issue.key
      }
      currentUser = state.userId
      currentPlayer = state.player?.playfabId ?? null
      knownKeys = state.rows.map(row => row.key)
      for (const job of state.jobs) if (job.state === `completed` && state.rows.some(row => row.job?.id === job.id) && !completed.has(job.id)) {
        completed.add(job.id)
        onSubmitted()
      }
    })
    void evidenceSubmission.refresh()
    if (initialPlayer && !get(evidenceSubmission).rows.length) void choosePlayer(initialPlayer)
    return () => { disposed = true
      stop()
    }
  })

  async function moveStep(next: EvidenceWizardStep): Promise<void> {
    step = next
    addingSource = false
    changingSource = false
    await tick()
    if (!disposed) heading?.focus()
  }

  async function choosePlayer(selected: EvidencePlayerSelection): Promise<void> {
    const before = get(evidenceSubmission)
    if (before.busy || before.userId === null) return
    if (before.player?.playfabId !== selected.playfabId) {
      if (before.rows.length && !await canReplaceEvidenceDraft()) return
      const current = get(evidenceSubmission)
      if (disposed || current.userId !== before.userId || current.player?.playfabId !== before.player?.playfabId
        || current.rows.map(row => row.key).join() !== before.rows.map(row => row.key).join()) return
      await evidenceSubmission.clear()
      if (disposed || get(evidenceSubmission).userId !== before.userId || get(evidenceSubmission).rows.length) return
      evidenceSubmission.choosePlayer(selected)
    }
    await moveStep(`evidence`)
  }

  function selectItem(key: string): void {
    activeKey = key
    addingSource = false
    changingSource = false
    if (get(evidenceSubmission).rows.find(row => row.key === key)?.job) step = `details`
  }

  async function addSource(url?: string): Promise<void> {
    const before = get(evidenceSubmission)
    if (url === undefined) await evidenceSubmission.chooseFiles()
    else await evidenceSubmission.addLink(url)
    const current = get(evidenceSubmission)
    if (disposed || current.userId !== before.userId) return
    const added = current.rows.find(row => !before.rows.some(previous => previous.key === row.key))
    if (added) { selectItem(added.key)
      await moveStep(`evidence`)
      void evidenceSubmission.refresh()
    }
  }

  async function replaceSource(url?: string): Promise<void> {
    const row = active
    const userId = get(evidenceSubmission).userId
    if (!row) return
    if (url === undefined) await evidenceSubmission.chooseFile(row.key)
    else await evidenceSubmission.replaceLink(row.key, url)
    const current = get(evidenceSubmission)
    const updated = current.rows.find(item => item.key === row.key)
    if (!disposed && current.userId === userId && activeKey === row.key && updated && !updated.error) changingSource = false
  }

  async function continueEvidence(): Promise<void> {
    if (!canContinue || !active) return
    const current = get(evidenceSubmission).rows.find(row => row.key === active.key)
    if (!current || current.job) return
    const patch = getEvidenceClipConfirmation(current)
    if (patch) evidenceSubmission.edit(current.key, patch)
    const issue = getEvidenceWizardIssue(get(evidenceSubmission).rows, `evidence`)
    if (issue) selectItem(issue.key ?? current.key)
    else await moveStep(`details`)
  }

  async function startAnother(): Promise<void> {
    const userId = get(evidenceSubmission).userId
    await evidenceSubmission.clear()
    if (!disposed && get(evidenceSubmission).userId === userId && !get(evidenceSubmission).rows.length) await moveStep(`evidence`)
  }

  function sourceName(row: EvidenceImportRow): string {
    if (row.draft.source.kind === `file`) return row.draft.source.name
    try { return row.draft.metadata?.provider ?? new URL(row.draft.source.url).hostname }
    catch { return `Media link` }
  }

  function clipSummary(row: EvidenceImportRow): string {
    const clip = getEvidenceClipConfirmation(row)?.clip
    if (clip) return `${formatEvidenceTime(clip.startMs)} – ${formatEvidenceTime(clip.endMs)} · ${((clip.endMs - clip.startMs) / 1000).toFixed(1)} seconds`
    return row.durationMs ? `${formatEvidenceTime(row.durationMs)} · Whole video` : `Image`
  }

  async function loadNames(playfabId: string | null): Promise<void> {
    loadedPlayer = playfabId
    names = []
    if (!playfabId) return
    try {
      const profile = await fetchPlayerProfile(playfabId)
      if (!disposed && loadedPlayer === playfabId) names = profile.names
    } catch { /* A nickname is optional. */ }
  }

  async function view(job: EvidenceJob): Promise<void> {
    if (!job.evidenceId) return
    const userId = $evidenceSubmission.userId
    try {
      const evidence = await getEvidence(job.evidenceId)
      if (!disposed && userId === $evidenceSubmission.userId) selectedEvidence = evidence
    } catch (cause) { error = publicErrorMessage(cause, `Evidence could not be opened.`) }
  }

  async function viewDuplicate(id: number): Promise<void> {
    const userId = $evidenceSubmission.userId
    try {
      const item = await getEvidence(id)
      if (!disposed && userId === $evidenceSubmission.userId) selectedEvidence = item
    } catch (cause) { error = publicErrorMessage(cause, `Evidence could not be opened.`) }
  }

  const jobLabel = (job: EvidenceJob) => ({ queued: `Evidence received · Waiting`, running: `Evidence received · Processing`, completed: `Evidence ready`, failed: `Evidence could not be prepared`, cancelled: `Cancelled` })[job.state]
</script>

<div class="evidence-composer" class:evidence-composer--search={step === `player`}>
  <header class="wizard-header">
    <ol class="wizard-steps" aria-label="Evidence submission steps">
      {#each steps as item, index (item.value)}
        <li class:current={index === stepIndex} class:complete={index < stepIndex} aria-current={index === stepIndex ? `step` : undefined}>
          <span class="step-number">{#if index < stepIndex}<Icon name="fa-check" size="sm" />{:else}{index + 1}{/if}</span><span>{item.label}</span>
        </li>
      {/each}
    </ol>
    <div class="step-heading" bind:this={heading} tabindex="-1"><PanelHeader title={steps[stepIndex].title} variant="section" /></div>
  </header>
  <div class="wizard-body" class:wizard-body--search={step === `player`}>
    {#if error || $evidenceSubmission.error}<div role="alert" class="error"><InfoNotice message={error ?? $evidenceSubmission.error ?? ``} icon="fa-circle-exclamation" tone="var(--color-danger)" /></div>{/if}
    {#if step === `player`}
      <div class="player-search"><PlayerArchive searchOnly session={search} active={$evidenceSubmission.userId !== null}
        onSelect={selected => void choosePlayer(evidencePlayerSelection(selected))}
        onSelectPlayfabId={playfabId => void choosePlayer({ id: null, playfabId, latestName: null, lastLogin: null, playtimeHours: null, activeBanKind: null, isOnline: false })} /></div>
    {:else}
      {#if player}
        <ListRow title={getPlayerDisplayName(player.latestName)} subtitle={player.playfabId} variant="compact">
          <Icon slot="leading" name="fa-user" size="sm" /><svelte:fragment slot="trailing"><Button label="Change player" size="sm" disabled={busy} onClick={() => void moveStep(`player`)} /></svelte:fragment>
        </ListRow>
      {/if}
      {#if rows.length > 1 && hasEditable}<Select label="Evidence" options={itemOptions} value={activeKey ?? ``} disabled={busy} onChange={selectItem} />{/if}
      {#if step === `evidence`}
        {#if !active || addingSource}
          <EvidenceSourceInput disabled={busy || rows.length >= 20} onLink={url => addSource(url)} onFiles={() => void addSource()} />
          <p class="hint">Public links or files up to 250 MB. Videos can be up to 1 minute.</p>
          {#if active}<Button label="Back to clip" disabled={busy} onClick={() => addingSource = false} />{/if}
        {:else if !active.job}
          <ListRow title={sourceName(active)} subtitle={active.draft.source.kind === `url` ? `Public link` : `Selected file`} variant="compact">
            <Icon slot="leading" name={active.draft.source.kind === `url` ? `fa-link` : `fa-file`} size="sm" />
            <svelte:fragment slot="trailing"><Button label="Change" size="sm" disabled={busy} expanded={changingSource} onClick={() => changingSource = !changingSource} /><Button label="Remove" size="sm" disabled={busy} onClick={() => void evidenceSubmission.remove(active!.key)} /></svelte:fragment>
          </ListRow>
          {#if active.error}<div class="error" role="alert"><InfoNotice message={active.error} icon="fa-circle-exclamation" tone="var(--color-danger)" /></div>{/if}
          {#if busy && active.uploadProgress}<ProgressBar label="Uploading evidence" value={active.uploadProgress.total === null ? null : active.uploadProgress.completed} max={active.uploadProgress.total ?? 100} />{/if}
          {#if changingSource}
            <EvidenceSourceInput disabled={busy} initialLink={active.draft.source.kind === `url` ? active.draft.source.url : ``} linkAction="Change link" fileAction="Choose file" onLink={url => replaceSource(url)} onFiles={() => void replaceSource()} />
            <Button label="Cancel" disabled={busy} onClick={() => changingSource = false} />
          {:else}
            {#key previewIdentity}
              {#if active.previewUrl}
                {#if activeImage}
                  <img class="image-preview" src={active.previewUrl} alt="Selected evidence" on:load={() => previewState = `ready`} on:error={() => previewState = `failed`} />
                  {#if previewState === `failed`}<Button label="Prepare preview" disabled={busy} onClick={() => void evidenceSubmission.prepare(active!.key)} />{/if}
                {:else}
                  <EvidenceTrimEditor sourceUrl={active.previewUrl} durationMs={active.durationMs} clip={active.edit.clip} confirmed={active.edit.clipConfirmed} timestampMs={active.draft.metadata?.suggestedStartMs}
                    disabled={busy} onChange={(clip, clipConfirmed) => evidenceSubmission.edit(active!.key, { clip, clipConfirmed, confirmedSourceFingerprint: active!.draft.sourceFingerprint })}
                    onDuration={duration => evidenceSubmission.localDuration(active!.key, duration)} onPrepare={() => void evidenceSubmission.prepare(active!.key)} onPreviewState={state => previewState = state} />
                {/if}
              {:else if active.draft.source.kind === `file` && !active.file}
                <Button label="Choose this file again" disabled={busy} onClick={() => void replaceSource()} />
                {#if active.draft.sourceState === `ready`}<Button label="Prepare preview" disabled={busy} onClick={() => void evidenceSubmission.prepare(active!.key)} />{/if}
              {:else}
                {#if !active.error}<div role="status"><InfoNotice
                  message={sourceFailed
                    ? `This link could not be opened. Try again or change the link.`
                    : active.sourceJob?.kind === `inspect` && active.sourceJob.state !== `completed` || active.draft.sourceState === `unresolved` || active.draft.sourceState === `inspecting`
                      ? `Checking the link...` : active.sourceJob?.phase === `downloading` ? `Downloading the video...` : `Preparing preview...`}
                  icon={sourceFailed ? `fa-circle-exclamation` : `fa-spinner fa-spin`}
                  tone={sourceFailed ? `var(--color-danger)` : `var(--color-light-tertiary)`} /></div>{/if}
                {#if active.sourceJob?.kind === `prepare` && sourcePending}<ProgressBar label="Preparing preview" value={active.sourceJob.total === null ? null : active.sourceJob.completed} max={active.sourceJob.total ?? 100} />{/if}
              {/if}
              {#if !active.previewUrl && sourceRetryable && (active.sourceJob?.state === `failed` || active.draft.sourceState === `failed` || active.error)}<Button label="Try again" disabled={busy} onClick={() => void evidenceSubmission.retrySource(active!.key)} />{/if}
            {/key}
            {#if active.file}<EvidenceDuplicateNotice count={active.duplicates?.count ?? null} matches={active.duplicates?.matches ?? []} onOpen={id => void viewDuplicate(id)} />{/if}
          {/if}
          <Button label="Add another" icon="fa-plus" size="sm" disabled={busy || rows.length >= 20} onClick={() => addingSource = true} />
        {/if}
      {:else}
        {#if active && !active.job}
          <div class="type-field"><span class="field-label">Type</span><Tag label={evidenceCategories.find(option => option.value === active!.draft.type)?.label ?? active.draft.type} icon="fa-lock" compact /></div>
          <MultiSelect label="Cheating shown" options={cheatOptions} value={active.edit.subtypes} disabled={busy} onChange={values => evidenceSubmission.edit(active!.key, { subtypes: values as EvidenceDraft[`subtypes`] })} />
          <Select label="Nickname shown (optional)" options={nameOptions} value={active.edit.nicknameId === null ? `none` : String(active.edit.nicknameId)} searchable disabled={busy} onChange={value => evidenceSubmission.edit(active!.key, { nicknameId: value === `none` ? null : Number(value) })} />
          <ListRow title={sourceName(active)} subtitle={clipSummary(active)} variant="compact"><Icon slot="leading" name={activeImage ? `fa-image` : `fa-video`} size="md" type="solid" /><svelte:fragment slot="trailing"><Button label="Edit" size="sm" disabled={busy} onClick={() => void moveStep(`evidence`)} /></svelte:fragment></ListRow>
          {#if active.error}<div class="error" role="alert"><InfoNotice message={active.error} icon="fa-circle-exclamation" tone="var(--color-danger)" /></div>{/if}
          {#if busy && active.uploadProgress}<ProgressBar label="Uploading evidence" value={active.uploadProgress.total === null ? null : active.uploadProgress.completed} max={active.uploadProgress.total ?? 100} />{/if}
        {/if}
        {#each rows.filter(row => row.job) as row (row.key)}
          {@const job = row.job!}
          <section class="job-result">
            <ListRow title={sourceName(row)} subtitle={jobLabel(job)} variant="compact" />
            {#if job.state === `running`}<div role="status"><InfoNotice message={job.phase === `downloading` ? `Downloading the video...` : `Preparing your evidence...`} icon="fa-spinner fa-spin" tone="var(--color-light-tertiary)" /></div>{/if}
            {#if [`queued`, `running`].includes(job.state)}<ProgressBar label="Preparing evidence" value={job.total === null ? null : job.completed} max={job.total ?? 100} />{/if}
            {#if job.error}<div class="error" role="alert"><InfoNotice message={job.error.message} icon="fa-circle-exclamation" tone="var(--color-danger)" /></div>{/if}
            <div class="job-actions">
              {#if job.state === `completed` && job.evidenceId}<Button label="View evidence" onClick={() => void view(job)} />{/if}
              {#if job.canRetry}<Button label="Retry" onClick={() => void evidenceSubmission.jobAction(job.id, `retry`)} />{/if}
              {#if [`queued`, `running`].includes(job.state)}<Button label="Cancel" onClick={() => void evidenceSubmission.jobAction(job.id, `cancel`)} />{/if}
              {#if [`failed`, `cancelled`].includes(job.state)}<Button label="Edit details" disabled={busy} onClick={() => evidenceSubmission.edit(row.key, {})} />{/if}
            </div>
          </section>
        {/each}
      {/if}
    {/if}
  </div>
  {#if step !== `player`}
    <footer class="wizard-footer">
      {#if hasEditable || !rows.length}<Button label="Back" icon="fa-arrow-left" disabled={busy} onClick={() => void moveStep(step === `evidence` ? `player` : `evidence`)} />{/if}
      {#if step === `evidence`}<Button label="Continue" suffix="→" variant="primary" disabled={!canContinue} onClick={() => void continueEvidence()} />
      {:else if hasEditable && nextDetails}<Button label="Next item" suffix="→" variant="primary" disabled={busy} onClick={() => { selectItem(nextDetails!); void moveStep(`details`) }} />
      {:else if hasEditable}<Button label={busy ? `Sending evidence...` : `Submit evidence`} variant="primary" disabled={!canSubmit} onClick={() => void evidenceSubmission.submit()} />
      {:else}<Button label="Add more evidence" variant="primary" disabled={busy} onClick={() => void startAnother()} />{/if}
    </footer>
  {/if}
</div>
{#if selectedEvidence}<EvidenceViewer evidence={selectedEvidence} items={[selectedEvidence]} onClose={() => selectedEvidence = null} />{/if}

<style>
  .evidence-composer { min-height: 0; height: 100%; box-sizing: border-box; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: var(--gutter-md); overflow: hidden; }
  .evidence-composer--search { grid-template-rows: auto minmax(0, 1fr); }
  .wizard-header { display: grid; gap: var(--gutter-md); margin-inline: var(--gutter-lg); }
  .wizard-steps { display: flex; list-style: none; padding: 0; margin: 0; }
  .wizard-steps li { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: var(--gutter-sm); color: var(--color-light-tertiary); font-size: var(--font-size-xs); }
  .wizard-steps li:not(:last-child)::after { content: ""; position: absolute; top: 12px; left: calc(50% + 20px); right: calc(-50% + 20px); border-top: 1px solid var(--color-dark-tertiary); }
  .step-number { width: 24px; height: 24px; display: grid; place-items: center; box-sizing: border-box; border: 1px solid var(--color-dark-tertiary); border-radius: 50%; }
  .wizard-steps li.current { color: var(--color-light-primary); }
  .current .step-number { background: var(--color-accent-primary); border-color: var(--color-accent-primary); color: var(--color-light-primary); }
  .complete .step-number { border-color: var(--color-accent-secondary); color: var(--color-accent-secondary); }
  .wizard-body { min-height: 0; overflow: hidden auto; display: flex; flex-direction: column; gap: var(--gutter-md); padding: 0 var(--gutter-lg) var(--gutter-lg); }
  .wizard-body > :global(*) { flex-shrink: 0; }
  .wizard-body--search { padding: 0; overflow: hidden; }
  .wizard-body--search > .error { margin-inline: var(--gutter-lg); }
  .player-search { min-height: 0; flex: 1; display: grid; }
  .image-preview { width: 100%; max-height: 360px; object-fit: contain; border-radius: var(--radius); }
  .type-field { display: grid; justify-items: start; gap: var(--gutter-sm); }
  .field-label { color: var(--color-light-secondary); font-size: var(--font-size-xs); font-weight: var(--font-weight-medium); }
  .wizard-footer, .job-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gutter-sm); }
  .wizard-footer { border-top: 1px solid var(--color-dark-secondary); padding-top: var(--gutter-md); margin: 0 var(--gutter-lg) var(--gutter-lg); }
  .wizard-footer :global(button:last-child) { margin-left: auto; }
  .job-result { display: grid; gap: var(--gutter-md); min-width: 0; }
  .job-result { border-top: 1px solid var(--color-dark-secondary); padding-top: var(--gutter-md); }
  p { margin: 0; }
  .hint { font-size: var(--font-size-xs); color: var(--color-light-tertiary); }
  .error { color: var(--color-danger); }
</style>
