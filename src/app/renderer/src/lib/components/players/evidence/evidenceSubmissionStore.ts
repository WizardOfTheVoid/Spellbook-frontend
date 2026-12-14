import { authState } from '$lib/auth/user'
import { getServerApi } from '$lib/core'
import { unwrap } from '$lib/utils/apiResult'
import { createEvidenceImportClient, type EvidenceImportPorts } from './evidenceImportClient'
import { unsavedChanges } from '$lib/utils/unsavedChanges'
import { notifySuccess, notifyError } from '$lib/notifications/notificationEvents'

const api = () => getServerApi().evidence.imports
const read = <T>(result: Parameters<typeof unwrap>[0]) => unwrap<T>(result, `Evidence could not be loaded.`)
const ports: EvidenceImportPorts = {
  create: async input => read(await api().createDraft(input)),
  update: async (id, revision, patch) => read(await api().updateDraft(id, revision, patch)),
  get: async id => read(await api().draft(id)),
  inspect: async (id, revision) => read(await api().inspectDraft(id, revision)),
  prepare: async (id, revision) => read(await api().prepareDraft(id, revision)),
  stage: async (id, revision, fileId) => read(await api().stageSource(id, revision, fileId)),
  submit: async (id, revision, key) => read(await api().submitDraft(id, revision, key)),
  drafts: async cursor => read(await api().drafts(cursor)),
  jobs: async (cursor, activeOnly) => read(await api().jobs(cursor, activeOnly)),
  job: async id => read(await api().job(id)),
  retry: async id => read(await api().retryJob(id)),
  cancel: async id => read(await api().cancelJob(id)),
  preview: id => api().preview(id),
  select: () => getServerApi().evidence.select(),
  release: ids => getServerApi().evidence.release(ids),
  checkDuplicates: async (size, hash, clip, duration) => read(await getServerApi().evidence.checkDuplicates(size, hash, clip, duration))
}

export const evidenceSubmission = createEvidenceImportClient(ports)
export async function canReplaceEvidenceDraft(preserve = false): Promise<boolean> {
  const stop = unsavedChanges.register(() => evidenceSubmission.hasDraft(), preserve ? { title: `Open another evidence draft?`,
    message: `Your current draft will be saved. You can return to it later.`, confirmLabel: `Save and open`, confirmTone: `primary` } : undefined)
  try { return await unsavedChanges.canLeave() } finally { stop() }
}
let timer: ReturnType<typeof setInterval> | undefined
let stopProgress: (() => void) | undefined
let polls = 0
const activeJobs = new Set<number>()
let jobUserId: number | null = null
evidenceSubmission.subscribe(state => {
  if (state.userId !== jobUserId) { activeJobs.clear()
    jobUserId = state.userId
  }
  for (const job of state.jobs) {
    if ([`queued`, `running`].includes(job.state)) activeJobs.add(job.id)
    else if (activeJobs.delete(job.id)) {
      if (job.state === `completed`) notifySuccess(`Evidence is ready.`)
      if (job.state === `failed`) notifyError(job.error?.message ?? `Evidence could not be prepared. Open recent submissions to try again.`)
    }
  }
})
authState.subscribe(({ user }) => {
  evidenceSubmission.syncUser(user?.isActive ? user.id : null)
  clearInterval(timer)
  stopProgress?.()
  stopProgress = undefined
  if (user?.isActive) {
    stopProgress = getServerApi().evidence.onProgress?.(progress => evidenceSubmission.uploadProgress(progress.fileId, progress))
    void evidenceSubmission.refresh()
    timer = setInterval(() => {
      if (activeJobs.size || ++polls % 10 === 0 || evidenceSubmission.hasDraft()) void evidenceSubmission.refresh()
    }, 1500)
  }
})
