import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'
import type { EvidenceFileSelection } from '../evidence/evidenceFileSelection'
import type { EvidenceSourceProtocol } from '../evidence/evidenceSourceProtocol'
import { parseEvidenceDraftInput, parseEvidenceDraftPatch } from '@spellbook/shared/evidenceSubmission'

function id(value: unknown): number {
  if (typeof value !== `number` || !Number.isSafeInteger(value) || value < 1) throw new Error(`Reload these evidence details.`)
  return value
}

export function registerEvidenceImportIpcHandlers(ipc: IpcMain, client: HttpClient, files: EvidenceFileSelection, sources?: EvidenceSourceProtocol): void {
  ipc.handle(`server:evidence:create-draft`, (_event, input: unknown) => client.postServer(`/evidence/drafts`, parseEvidenceDraftInput(input)))
  ipc.handle(`server:evidence:drafts`, (_event, cursor: number | null = null) => client.getServer(`/evidence/drafts`, cursor === null ? {} : { cursor: id(cursor) }))
  ipc.handle(`server:evidence:draft`, (_event, draftId: unknown) => client.getServer(`/evidence/drafts/${id(draftId)}`))
  ipc.handle(`server:evidence:handoff`, (_event, token: unknown) => {
    if (typeof token !== `string` || !/^[a-f0-9]{64}$/u.test(token)) throw new Error(`This evidence link is invalid.`)
    return client.getServer(`/evidence/draft-handoffs/${token}`)
  })
  ipc.handle(`server:evidence:update-draft`, (_event, draftId: unknown, revision: unknown, patch: unknown) =>
    client.patchServer(`/evidence/drafts/${id(draftId)}`, { ...parseEvidenceDraftPatch(patch), revision: id(revision) }))
  for (const action of [`inspect`, `prepare`] as const) {
    ipc.handle(`server:evidence:${action}-draft`, (_event, draftId: unknown, revision: unknown) => client.postServer(`/evidence/drafts/${id(draftId)}/${action}`, { revision: id(revision) }))
  }
  ipc.handle(`server:evidence:stage-source`, async (event, value: { draftId: number, revision: number, fileId: string }) => {
    const draftId = id(value?.draftId)
    const revision = id(value?.revision)
    const file = typeof value.fileId === `string` ? files.get(value.fileId) : undefined
    if (!file) throw new Error(`Choose the file again.`)
    return client.stageEvidenceSource(draftId, revision, file.path, progress => {
      if (!event.sender.isDestroyed()) event.sender.send(`server:evidence:progress`, { ...progress, fileId: value.fileId })
    })
  })
  ipc.handle(`server:evidence:submit-draft`, (_event, draftId: unknown, revision: unknown, requestKey: unknown) => {
    if (typeof requestKey !== `string` || !/^[A-Za-z0-9_-]{1,96}$/u.test(requestKey)) throw new Error(`Try submitting the evidence again.`)
    return client.postServer(`/evidence/drafts/${id(draftId)}/submit`, { revision: id(revision), requestKey })
  })
  ipc.handle(`server:evidence:import-jobs`, (_event, cursor: number | null = null, activeOnly = false) => client.getServer(`/evidence/import-jobs`, {
    ...(cursor === null ? {} : { cursor: id(cursor) }), ...(activeOnly === true ? { active: `true` } : {})
  }))
  ipc.handle(`server:evidence:import-job`, (_event, jobId: unknown) => client.getServer(`/evidence/import-jobs/${id(jobId)}`))
  for (const action of [`retry`, `cancel`] as const) ipc.handle(`server:evidence:${action}-job`, (_event, jobId: unknown) => client.postServer(`/evidence/import-jobs/${id(jobId)}/${action}`, {}))
  ipc.handle(`server:evidence:preview-source`, (_event, draftId: unknown) => {
    if (!sources) throw new Error(`The preview is unavailable.`)
    return sources.registerPreview(id(draftId))
  })
}
