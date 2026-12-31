import { PublicError, publicErrorMessage } from '@spellbook/shared/publicErrors'
import { writable } from 'svelte/store'
import type { EvidenceDraft, EvidenceDraftInput, EvidenceDraftPatch, EvidenceJob, EvidenceRecoveryPage } from '@spellbook/shared/evidenceSubmission'
import type { EvidenceSelectedFile, EvidenceDuplicateCheck, EvidenceProgress } from '$lib/core'
import type { EvidenceClipRange } from '@spellbook/shared/evidenceClip'
import type { EvidencePlayerSelection } from './navigation'
import { validateEvidenceClip } from '@spellbook/shared/evidenceClip'
import { createEvidenceTrimState } from './evidenceTrimState'

type Edit = Pick<EvidenceDraft, `subtypes` | `nicknameId` | `clip` | `clipConfirmed` | `confirmedSourceFingerprint`>
export type EvidenceImportRow = {
  key: string, draft: EvidenceDraft, edit: Edit, version: number, savedVersion: number,
  file: EvidenceSelectedFile | null, durationMs: number | null, previewUrl: string | null,
  staged: boolean, intentKey: string | null, job: EvidenceJob | null, sourceJob: EvidenceJob | null, error: string | null
  duplicates: EvidenceDuplicateCheck | null
  uploadProgress: EvidenceProgress | null
}
type State = {
  userId: number | null, player: EvidencePlayerSelection | null, rows: EvidenceImportRow[],
  savedDrafts: EvidenceDraft[], jobs: EvidenceJob[], draftCursor: number | null, jobCursor: number | null, busy: boolean, error: string | null
}
export type EvidenceImportPorts = {
  create(input: EvidenceDraftInput): Promise<EvidenceDraft>
  update(id: number, revision: number, patch: EvidenceDraftPatch): Promise<EvidenceDraft>
  get(id: number): Promise<EvidenceDraft>
  inspect(id: number, revision: number): Promise<EvidenceJob>
  prepare(id: number, revision: number): Promise<EvidenceJob>
  stage(id: number, revision: number, fileId: string): Promise<EvidenceDraft>
  submit(id: number, revision: number, requestKey: string): Promise<EvidenceJob>
  drafts(cursor?: number | null): Promise<EvidenceRecoveryPage<EvidenceDraft>>
  jobs(cursor?: number | null, activeOnly?: boolean): Promise<EvidenceRecoveryPage<EvidenceJob>>
  job(id: number): Promise<EvidenceJob>
  retry(id: number): Promise<EvidenceJob>
  cancel(id: number): Promise<EvidenceJob>
  preview(id: number): Promise<string>
  select(): Promise<EvidenceSelectedFile[]>
  release(ids: string[]): Promise<unknown>
  checkDuplicates?(size: number, hash: string, clip: EvidenceClipRange | null, durationMs: number | null): Promise<EvidenceDuplicateCheck>
}

const empty = (userId: number | null): State => ({ userId, player: null, rows: [], savedDrafts: [], jobs: [], draftCursor: null, jobCursor: null, busy: false, error: null })
const merge = <T extends { id: number }>(fresh: T[], previous: T[]) => [...new Map([...previous, ...fresh].map(item => [item.id, item])).values()].sort((a, b) => b.id - a.id)
const editing = (draft: EvidenceDraft): Edit => ({ subtypes: draft.subtypes, nicknameId: draft.nicknameId, clip: draft.clip,
  clipConfirmed: draft.clipConfirmed, confirmedSourceFingerprint: draft.confirmedSourceFingerprint })
const message = (error: unknown) => publicErrorMessage(error, `Evidence could not be prepared.`)
const sourceFailure = (job: EvidenceJob | null) => job?.state === `failed` ? job.error?.message ?? `This link could not be prepared. Try again or change the source.` : null

export function createEvidenceImportClient(ports: EvidenceImportPorts) {
  let current = empty(null)
  const state = writable(current)
  let generation = 0
  let polling = false
  let draftsExpanded = false
  let jobsExpanded = false
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const saving = new Map<string, Promise<void>>()
  const parked = new Map<number, EvidenceImportRow>()
  const change = (patch: Partial<State>) => { current = { ...current, ...patch }
    state.set(current)
  }
  const row = (key: string) => current.rows.find(item => item.key === key)
  const update = (key: string, patch: Partial<EvidenceImportRow>) => change({ rows: current.rows.map(item => item.key === key ? { ...item, ...patch } : item) })
  const guarded = (version: number) => version === generation && current.userId !== null
  const captureError = (error: unknown) => change({ error: message(error) })

  function syncUser(userId: number | null): void {
    if (userId === current.userId) return
    const files = [...new Set([...current.rows, ...parked.values()].flatMap(item => item.file ? [item.file.id] : []))]
    generation += 1
    draftsExpanded = false
    jobsExpanded = false
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    saving.clear()
    parked.clear()
    current = empty(userId)
    state.set(current)
    if (files.length) void ports.release?.(files).catch(() => {})
  }

  function choosePlayer(player: EvidencePlayerSelection | null): void {
    if (current.busy || current.rows.length) return
    change({ player, error: null })
  }

  function resume(draft: EvidenceDraft, player?: EvidencePlayerSelection): boolean {
    if (current.userId === null || current.busy || current.rows.some(item => !item.job)) return false
    const saved = parked.get(draft.id)
    const sourceMatches = saved?.draft.sourceRevision === draft.sourceRevision
    const incoming = saved && sourceMatches ? { ...saved, draft: draft.revision > saved.draft.revision ? draft : saved.draft,
      edit: draft.revision > saved.draft.revision ? editing(draft) : saved.edit } : makeRow(draft)
    if (saved?.file && !sourceMatches) void ports.release([saved.file.id]).catch(() => {})
    const playfabId = `playfabId` in draft.player ? draft.player.playfabId : player?.playfabId ?? ``
    change({ player: player ?? { id: `playerId` in draft.player ? draft.player.playerId : null, playfabId,
      latestName: null, lastLogin: null, playtimeHours: null, activeBanKind: null, isOnline: false },
      rows: [incoming], error: null })
    parked.delete(draft.id)
    return true
  }

  async function openDraft(draft: EvidenceDraft, player?: EvidencePlayerSelection): Promise<boolean> {
    if (current.userId === null || current.busy) return false
    const version = generation
    change({ busy: true, error: null })
    try {
      for (const item of current.rows) await flush(item.key)
      const job = draft.submitJobId ? await ports.job(draft.submitJobId) : null
      const sourceJob = !job && draft.sourceJobId ? await ports.job(draft.sourceJobId) : null
      if (!guarded(version)) return false
      for (const item of current.rows) if (!item.job) parked.set(item.draft.id, item)
      change({ rows: [], busy: false, savedDrafts: merge([...parked.values()].map(item => item.draft), current.savedDrafts) })
      if (!resume(draft, player)) return false
      if (job) update(`draft-${draft.id}`, { job })
      else {
        let item = row(`draft-${draft.id}`)!
        if (sourceJob && (!item.sourceJob || sourceJob.id >= item.sourceJob.id)) {
          update(item.key, { sourceJob, error: sourceFailure(sourceJob) })
          item = row(item.key)!
        }
        if (item.draft.source.kind === `url` && [`unresolved`, `inspecting`].includes(item.draft.sourceState) && !item.sourceJob) {
          change({ busy: true })
          await inspectSource(item.key)
        }
      }
      return current.rows[0]?.draft.id === draft.id
    } catch (error) { if (guarded(version)) captureError(error)
      return false
    } finally { if (guarded(version)) change({ busy: false }) }
  }

  function makeRow(draft: EvidenceDraft, file: EvidenceSelectedFile | null = null): EvidenceImportRow {
    return { key: `draft-${draft.id}`, draft, edit: editing(draft), version: 0, savedVersion: 0, file,
      durationMs: draft.metadata?.durationMs ?? null, previewUrl: file ? `spellbook://evidence-source/${file.id}` : null,
      staged: false, intentKey: null, job: null, sourceJob: null, error: null, duplicates: null, uploadProgress: null }
  }

  async function add(source: EvidenceDraftInput[`source`], file: EvidenceSelectedFile | null = null): Promise<void> {
    const version = generation
    const player = current.player
    if (!player || current.rows.length >= 20) throw new PublicError(`Choose a player and up to 20 files.`)
    const draft = await ports.create({ player: player.id === null ? { playfabId: player.playfabId } : { playerId: player.id },
      source, type: `cheating`, subtypes: [], nicknameId: null, clip: null })
    if (!guarded(version)) return
    change({ rows: [...current.rows, makeRow(draft, file)] })
    if (file) void duplicates(`draft-${draft.id}`)
    if (source.kind === `url`) await inspectSource(`draft-${draft.id}`)
  }

  async function addLink(url: string): Promise<void> {
    if (current.busy || current.userId === null) return
    const version = generation
    change({ busy: true, error: null })
    try { await add({ kind: `url`, url: url.trim() }) }
    catch (error) { if (guarded(version)) captureError(error) }
    finally { if (guarded(version)) change({ busy: false }) }
  }

  async function chooseFiles(): Promise<void> {
    if (current.busy || current.userId === null) return
    const version = generation
    change({ busy: true, error: null })
    try {
      const selected = await ports.select()
      if (!guarded(version)) { await ports.release(selected.map(file => file.id))
        return
      }
      const accepted = selected.slice(0, 20 - current.rows.length)
      const rejected = selected.filter(file => !accepted.includes(file) || file.size > 250 * 1024 * 1024)
      await ports.release(rejected.map(file => file.id))
      for (const file of accepted.filter(item => !rejected.includes(item))) {
        await add({ kind: `file`, name: file.name, byteSize: file.size, mediaKind: file.kind, clientOriginalSha256: file.originalSha256 }, file)
        if (!guarded(version)) return
      }
      if (rejected.length) change({ error: `Choose up to 20 files, each under 250 MB.` })
    } catch (error) { if (guarded(version)) captureError(error) }
    finally { if (guarded(version)) change({ busy: false }) }
  }

  async function replaceSource(key: string, source: EvidenceDraftInput[`source`], file: EvidenceSelectedFile | null = null): Promise<void> {
    const version = generation
    await flush(key)
    const item = row(key)
    if (!item || !guarded(version)) { if (file) await ports.release([file.id])
      return
    }
    const kind = item.draft.metadata?.mediaKind ?? (item.draft.source.kind === `file` ? item.draft.source.mediaKind : `video`)
    const clip = source.kind === `file` && source.mediaKind !== kind ? null : item.edit.clip
    const draft = await ports.update(item.draft.id, item.draft.revision, { source, clip, clipConfirmed: false, confirmedSourceFingerprint: null })
    if (!guarded(version)) { if (file) await ports.release([file.id])
      return
    }
    update(key, { ...makeRow(draft, file), edit: { ...editing(draft), clipConfirmed: false, confirmedSourceFingerprint: null } })
    if (file) void duplicates(key)
    if (item.file && item.file.id !== file?.id) await ports.release([item.file.id])
    if (source.kind === `url`) await inspectSource(key)
  }

  async function replaceLink(key: string, url: string): Promise<void> {
    if (current.busy || current.userId === null || row(key)?.job) return
    const version = generation
    change({ busy: true, error: null })
    try { await replaceSource(key, { kind: `url`, url: url.trim() }) }
    catch (error) { if (guarded(version)) update(key, { error: message(error) }) }
    finally { if (guarded(version)) change({ busy: false }) }
  }

  async function chooseFile(key: string): Promise<void> {
    if (current.busy || current.userId === null || row(key)?.job) return
    const version = generation
    let selected: EvidenceSelectedFile[] = []
    change({ busy: true, error: null })
    try {
      selected = await ports.select()
      const file = selected[0]
      await ports.release(selected.slice(1).map(item => item.id))
      if (!file) return
      if (!guarded(version)) { await ports.release([file.id])
        return
      }
      if (file.size > 250 * 1024 * 1024) throw new PublicError(`Choose a file up to 250 MB.`)
      await replaceSource(key, { kind: `file`, name: file.name, byteSize: file.size, mediaKind: file.kind, clientOriginalSha256: file.originalSha256 }, file)
    } catch (error) {
      if (selected[0] && row(key)?.file?.id !== selected[0].id) await ports.release([selected[0].id])
      if (guarded(version)) update(key, { error: message(error) })
    } finally { if (guarded(version)) change({ busy: false }) }
  }

  function edit(key: string, patch: Partial<Edit>): void {
    const item = row(key)
    if (!item || current.busy || item.job && ![`failed`, `cancelled`].includes(item.job.state)) return
    update(key, { edit: { ...item.edit, ...patch }, version: item.version + 1, intentKey: null, job: null, error: null })
    clearTimeout(timers.get(key))
    timers.set(key, setTimeout(() => { void flush(key).catch(error => update(key, { error: message(error) })) }, 500))
  }

  async function flush(key: string): Promise<void> {
    clearTimeout(timers.get(key))
    if (saving.has(key)) await saving.get(key)
    const version = generation
    const save = async () => {
      let item = row(key)
      while (item && item.savedVersion < item.version && guarded(version)) {
        const editVersion = item.version
        const draft = await ports.update(item.draft.id, item.draft.revision, item.edit)
        if (!guarded(version) || !row(key)) return
        update(key, { draft, savedVersion: editVersion })
        item = row(key)
      }
      void duplicates(key)
    }
    const pending = save()
    saving.set(key, pending)
    try { await pending } finally { if (saving.get(key) === pending) saving.delete(key) }
  }

  async function duplicates(key: string): Promise<void> {
    const item = row(key)
    if (!item?.file?.originalSha256 || !ports.checkDuplicates) return
    const version = generation
    const currentSource = () => guarded(version) && row(key)?.version === item.version
      && row(key)?.draft.sourceRevision === item.draft.sourceRevision && row(key)?.file?.id === item.file?.id
    try {
      const result = await ports.checkDuplicates(item.file.size, item.file.originalSha256, item.edit.clip, item.durationMs)
      if (currentSource()) update(key, { duplicates: result })
    } catch { if (currentSource()) update(key, { duplicates: null }) }
  }

  async function inspectSource(key: string): Promise<void> {
    const version = generation
    const sourceRevision = row(key)?.draft.sourceRevision
    const currentSource = () => guarded(version) && row(key)?.draft.sourceRevision === sourceRevision
    try {
      await flush(key)
      const item = row(key)
      if (!item || item.job || !currentSource()) return
      const sourceJob = await ports.inspect(item.draft.id, item.draft.revision)
      if (currentSource()) update(key, { sourceJob, error: null })
    } catch (error) { if (currentSource()) update(key, { error: message(error) }) }
  }

  async function retrySource(key: string): Promise<void> {
    const item = row(key)
    if (!item || item.job || current.busy || current.userId === null) return
    const inspection = !item.draft.metadata || item.sourceJob?.kind === `inspect` && item.sourceJob.state !== `completed`
    if (item.draft.source.kind !== `url` || !inspection) return prepare(key)
    const version = generation
    change({ busy: true, error: null })
    try { await inspectSource(key) }
    finally { if (guarded(version)) change({ busy: false }) }
  }

  async function prepare(key: string): Promise<void> {
    if (current.busy || current.userId === null) return
    const version = generation
    const sourceRevision = row(key)?.draft.sourceRevision
    const currentSource = () => guarded(version) && row(key)?.draft.sourceRevision === sourceRevision
    change({ busy: true, error: null })
    try {
      await flush(key)
      let item = row(key)
      if (!item || item.job || !currentSource()) return
      if (item.file && !item.staged) {
        const draft = await ports.stage(item.draft.id, item.draft.revision, item.file.id)
        if (!currentSource()) return
        update(key, { draft, staged: true, edit: editing(draft) })
        item = row(key)!
      }
      const sourceJob = await ports.prepare(item.draft.id, item.draft.revision)
      if (currentSource()) update(key, { sourceJob, previewUrl: null, error: null })
    } catch (error) { if (currentSource()) update(key, { error: message(error) }) }
    finally { if (guarded(version)) change({ busy: false }) }
  }

  async function submit(): Promise<void> {
    if (current.busy || current.userId === null) return
    const version = generation
    change({ busy: true, error: null })
    try {
      for (const key of current.rows.map(item => item.key)) {
        await flush(key)
        let item = row(key)
        if (!item || item.job) continue
        if (!item.edit.subtypes.length) throw new PublicError(`Choose at least one cheating type for each item.`)
        if (item.file && !item.staged) {
          const draft = await ports.stage(item.draft.id, item.draft.revision, item.file.id)
          if (!guarded(version)) return
          const durationMs = draft.metadata?.durationMs ?? item.durationMs
          const saved = editing(draft)
          const edit = reconcileDuration(saved, durationMs)
          update(key, { draft, staged: true, edit, durationMs, version: item.version + (edit === saved ? 0 : 1) })
          item = row(key)!
        }
        const kind = item.draft.metadata?.mediaKind ?? item.file?.kind ?? (item.draft.source.kind === `file` ? item.draft.source.mediaKind : `video`)
        validateEvidenceClip(item.edit.clip, kind, item.draft.metadata?.durationMs ?? item.durationMs)
        if (item.edit.clip && (!item.edit.clipConfirmed || item.edit.confirmedSourceFingerprint !== item.draft.sourceFingerprint)) {
          throw new PublicError(`Check the selected clip and continue again.`)
        }
        const intentKey = item.intentKey ?? crypto.randomUUID()
        update(key, { intentKey })
        const job = await ports.submit(item.draft.id, item.draft.revision, intentKey)
        if (!guarded(version)) return
        update(key, { job })
        if (item.file) await ports.release([item.file.id])
      }
    } catch (error) { if (guarded(version)) captureError(error) }
    finally { if (guarded(version)) change({ busy: false }) }
  }

  async function refresh(): Promise<void> {
    if (polling || current.busy || current.userId === null) return
    const version = generation
    polling = true
    try {
      const [drafts, jobs, active] = await Promise.all([ports.drafts(), ports.jobs(), ports.jobs(null, true)])
      if (!guarded(version)) return
      const ended = await Promise.all(current.jobs.filter(job => [`queued`, `running`].includes(job.state)
        && !active.items.some(item => item.id === job.id) && !jobs.items.some(item => item.id === job.id)).map(job => ports.job(job.id)))
      if (!guarded(version)) return
      const allJobs = merge([...jobs.items, ...active.items, ...ended], current.jobs)
      change({ savedDrafts: merge(drafts.items, current.savedDrafts).filter(draft => !allJobs.some(job => job.draftId === draft.id && ![`failed`, `cancelled`].includes(job.state))),
        jobs: allJobs, draftCursor: draftsExpanded ? current.draftCursor : drafts.nextCursor, jobCursor: jobsExpanded ? current.jobCursor : jobs.nextCursor })
      for (const item of current.rows) {
        if (saving.has(item.key)) continue
        const draft = await ports.get(item.draft.id)
        if (!guarded(version)) return
        const latest = row(item.key)
        if (!latest || draft.revision < latest.draft.revision || draft.sourceRevision < latest.draft.sourceRevision
          || latest.draft.sourceRevision !== item.draft.sourceRevision) continue
        const sourceChanged = draft.sourceRevision !== latest.draft.sourceRevision
        const jobId = latest.job?.id ?? draft.submitJobId
        const job = jobId ? jobs.items.find(job => job.id === jobId) ?? await ports.job(jobId) : null
        const knownSource = sourceChanged ? null : latest.sourceJob
        const sourceJobId = Math.max(draft.sourceJobId ?? 0, knownSource?.id ?? 0)
        const prepared = sourceJobId && (!knownSource || knownSource.id !== sourceJobId || [`queued`, `running`].includes(knownSource.state))
          ? await ports.job(sourceJobId) : knownSource
        let previewUrl = sourceChanged ? null : latest.previewUrl
        const remotePreview = previewUrl?.startsWith(`spellbook://evidence-preview/`)
        if (draft.previewReady && (!prepared || prepared.state === `completed`)
          && (!remotePreview || draft.sourceFingerprint !== latest.draft.sourceFingerprint)) previewUrl = await ports.preview(draft.id)
        else if (!draft.previewReady && remotePreview) previewUrl = null
        if (!guarded(version)) return
        const final = row(item.key)
        if (!final || draft.revision < final.draft.revision || final.draft.sourceRevision !== latest.draft.sourceRevision) continue
        const previewChanged = final.sourceJob?.id !== latest.sourceJob?.id
        const sourceJob = !sourceChanged && previewChanged ? final.sourceJob : prepared
        if (!sourceChanged && (previewChanged || final.previewUrl !== latest.previewUrl)) previewUrl = final.previewUrl
        let edit = final.version === final.savedVersion ? editing(draft) : final.edit
        const incomingEdit = edit
        if (sourceChanged || final.draft.sourceFingerprint && draft.sourceFingerprint !== final.draft.sourceFingerprint) edit = { ...edit, clipConfirmed: false, confirmedSourceFingerprint: null }
        if (draft.metadata?.mediaKind === `image` && edit.clip) edit = { ...edit, clip: null, clipConfirmed: false, confirmedSourceFingerprint: null }
        const durationMs = draft.metadata?.durationMs ?? (sourceChanged ? null : final.durationMs)
        const reconciled = reconcileDuration(edit, durationMs)
        update(item.key, { draft, job, sourceJob, previewUrl, edit: reconciled,
          ...(sourceChanged ? { file: null, staged: false, intentKey: null, duplicates: null, uploadProgress: null } : {}),
          error: sourceFailure(sourceJob) ?? (sourceChanged || sourceJob?.id !== final.sourceJob?.id ? null : final.error),
          version: final.version + (reconciled === incomingEdit ? 0 : 1), durationMs })
        if (sourceChanged && final.file) await ports.release([final.file.id])
      }
      for (const item of current.rows) {
        if (!guarded(version)) return
        if (item.draft.source.kind === `url` && item.draft.sourceState === `ready` && item.draft.metadata
          && !item.draft.previewReady && !item.previewUrl && (!item.sourceJob || item.sourceJob.kind === `inspect` && item.sourceJob.state === `completed`)
          && !item.job && !item.error) await prepare(item.key)
      }
    } catch (error) { if (guarded(version)) captureError(error) }
    finally { polling = false }
  }

  async function loadMore(kind: `drafts` | `jobs`): Promise<void> {
    const cursor = kind === `drafts` ? current.draftCursor : current.jobCursor
    if (cursor === null || current.userId === null || current.busy) return
    const version = generation
    try {
      if (kind === `drafts`) {
        const page = await ports.drafts(cursor)
        if (guarded(version)) { draftsExpanded = true
          change({ savedDrafts: merge(page.items, current.savedDrafts), draftCursor: page.nextCursor })
        }
      } else {
        const page = await ports.jobs(cursor)
        if (guarded(version)) { jobsExpanded = true
          change({ jobs: merge(page.items, current.jobs), jobCursor: page.nextCursor })
        }
      }
    } catch (error) { if (guarded(version)) captureError(error) }
  }

  function reconcileDuration(edit: Edit, durationMs: number | null): Edit {
    if (!edit.clip || !durationMs) return edit
    try { validateEvidenceClip(edit.clip, `video`, durationMs)
      return edit
    } catch { return { ...edit, clip: createEvidenceTrimState({ durationMs, clip: edit.clip }).range,
      clipConfirmed: false, confirmedSourceFingerprint: null }
    }
  }

  async function remove(key: string): Promise<void> {
    const item = row(key)
    if (!item || current.busy) return
    clearTimeout(timers.get(key))
    change({ rows: current.rows.filter(row => row.key !== key) })
    if (item.file) await ports.release([item.file.id])
  }

  async function jobAction(id: number, action: `retry` | `cancel`): Promise<void> {
    const version = generation
    try { await ports[action](id)
      if (guarded(version)) await refresh()
    } catch (error) { if (guarded(version)) captureError(error) }
  }

  async function editJob(id: number): Promise<void> {
    const version = generation
    try {
      if (current.busy || current.rows.some(item => !item.job)) throw new PublicError(`Finish the current draft before opening another.`)
      const job = await ports.job(id)
      if (!guarded(version)) return
      if (![`failed`, `cancelled`].includes(job.state)) return
      const draft = await ports.get(job.draftId)
      if (!guarded(version) || current.rows.some(item => !item.job)) return
      const edited = await ports.update(draft.id, draft.revision, {})
      if (guarded(version)) resume(edited)
    } catch (error) { if (guarded(version)) captureError(error) }
  }

  return { subscribe: state.subscribe, syncUser, choosePlayer, resume, openDraft, addLink, chooseFiles, chooseFile, replaceLink, edit, submit, prepare, retrySource, refresh, loadMore, remove, jobAction, editJob,
    uploadProgress: (fileId: string, progress: EvidenceProgress) => { for (const item of current.rows) if (item.file?.id === fileId) update(item.key, { uploadProgress: progress }) },
    localDuration: (key: string, durationMs: number) => {
      const item = row(key)
      if (item && (item.draft.metadata?.durationMs ?? null) === null && Number.isFinite(durationMs) && durationMs > 0) update(key, { durationMs: Math.round(durationMs) })
    },
    hasDraft: () => current.rows.some(item => !item.job),
    clear: async () => { for (const key of current.rows.map(item => item.key)) await remove(key) }
  }
}
