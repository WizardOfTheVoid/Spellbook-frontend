export type EvidenceProgress = {
  phase: `uploading` | `downloading` | `probing` | `converting` | `validating` | `reusing` | `saving`
  completed: number
  total: number | null
}

export type EvidenceUploadProgress = EvidenceProgress & { fileId: string }
