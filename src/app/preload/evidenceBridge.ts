import type { EvidenceUploadProgress } from '../shared/evidenceProgress'

type Listener = (event: unknown, progress: EvidenceUploadProgress) => void
type EvidenceIpc = {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(channel: string, listener: Listener): unknown
  removeListener(channel: string, listener: Listener): unknown
}

export function createEvidenceBridge(ipc: EvidenceIpc) {
  return {
    imports: {
      createDraft: (input: unknown) => ipc.invoke(`server:evidence:create-draft`, input),
      drafts: (cursor: number | null = null) => ipc.invoke(`server:evidence:drafts`, cursor),
      draft: (draftId: number) => ipc.invoke(`server:evidence:draft`, draftId),
      handoff: (token: string) => ipc.invoke(`server:evidence:handoff`, token),
      updateDraft: (draftId: number, revision: number, patch: unknown) => ipc.invoke(`server:evidence:update-draft`, draftId, revision, patch),
      inspectDraft: (draftId: number, revision: number) => ipc.invoke(`server:evidence:inspect-draft`, draftId, revision),
      prepareDraft: (draftId: number, revision: number) => ipc.invoke(`server:evidence:prepare-draft`, draftId, revision),
      stageSource: (draftId: number, revision: number, fileId: string) => ipc.invoke(`server:evidence:stage-source`, { draftId, revision, fileId }),
      submitDraft: (draftId: number, revision: number, requestKey: string) => ipc.invoke(`server:evidence:submit-draft`, draftId, revision, requestKey),
      jobs: (cursor: number | null = null, activeOnly = false) => ipc.invoke(`server:evidence:import-jobs`, cursor, activeOnly),
      job: (jobId: number) => ipc.invoke(`server:evidence:import-job`, jobId),
      retryJob: (jobId: number) => ipc.invoke(`server:evidence:retry-job`, jobId),
      cancelJob: (jobId: number) => ipc.invoke(`server:evidence:cancel-job`, jobId),
      preview: (draftId: number) => ipc.invoke(`server:evidence:preview-source`, draftId) as Promise<string>
    },
    comment: (evidenceId: number, body: string, positionMs: number | null = null) => ipc.invoke(`server:evidence:comment`, { evidenceId, body, positionMs }),
    offenses: (evidenceId: number, offenseIds: number[]) => ipc.invoke(`server:evidence:offenses`, { evidenceId, offenseIds }),
    view: (evidenceId: number, sessionId: string, watchedMs: number) => ipc.invoke(`server:evidence:view`, { evidenceId, sessionId, watchedMs }),
    delete: (evidenceId: number) => ipc.invoke(`server:evidence:delete`, { evidenceId }),
    deleteComment: (evidenceId: number, commentId: number) => ipc.invoke(`server:evidence:delete-comment`, { evidenceId, commentId }),
    release: (ids: string[]) => ipc.invoke(`server:evidence:release`, ids),
    onProgress(callback: (progress: EvidenceUploadProgress) => void): () => void {
      const listener: Listener = (_event, progress) => callback(progress)
      ipc.on(`server:evidence:progress`, listener)
      return () => { ipc.removeListener(`server:evidence:progress`, listener) }
    }
  }
}
