import type { EvidenceDraft } from '@spellbook/shared/evidenceSubmission'
import { validateEvidenceClip } from '@spellbook/shared/evidenceClip'
import type { EvidenceImportRow } from './evidenceImportClient'
import type { EvidencePlayerSelection } from './navigation'
import { createEvidenceTrimState } from './evidenceTrimState'

export type EvidenceWizardStep = `player` | `evidence` | `details`
export type EvidenceWizardIssue = { key: string | null, reason: `source` | `duration` | `clip` | `subtypes` }

const mediaKind = (row: EvidenceImportRow) => row.file?.kind ?? row.draft.metadata?.mediaKind
  ?? (row.draft.source.kind === `file` ? row.draft.source.mediaKind : null)

export function getEvidenceWizardStep(player: EvidencePlayerSelection | null, rows: readonly EvidenceImportRow[]): EvidenceWizardStep {
  return !player ? `player` : !rows.length || getEvidenceWizardIssue(rows, `evidence`) ? `evidence` : `details`
}

export function getEvidenceWizardIssue(rows: readonly EvidenceImportRow[], step: `evidence` | `details`): EvidenceWizardIssue | null {
  if (!rows.length) return { key: null, reason: `source` }
  for (const row of rows) {
    if (row.job) continue
    const kind = mediaKind(row)
    if (!kind || !row.previewUrl && !row.draft.previewReady || !row.file && (row.draft.sourceState !== `ready`
      || row.draft.source.kind === `file` && !row.draft.previewReady)) return { key: row.key, reason: `source` }
    if (kind === `video` && (!Number.isSafeInteger(row.durationMs) || row.durationMs! < 1)) return { key: row.key, reason: `duration` }
    try { validateEvidenceClip(row.edit.clip, kind, row.durationMs) }
    catch { return { key: row.key, reason: `clip` } }
    if (row.edit.clip && (!row.edit.clipConfirmed || row.edit.confirmedSourceFingerprint !== row.draft.sourceFingerprint)) {
      return { key: row.key, reason: `clip` }
    }
    if (step === `details` && !row.edit.subtypes.length) return { key: row.key, reason: `subtypes` }
  }
  return null
}

export function getEvidenceClipConfirmation(row: EvidenceImportRow): Pick<EvidenceDraft, `clip` | `clipConfirmed` | `confirmedSourceFingerprint`> | null {
  if (mediaKind(row) !== `video` || !row.durationMs) return null
  try {
    const { range } = createEvidenceTrimState({ durationMs: row.durationMs, clip: row.edit.clip,
      timestampMs: row.draft.metadata?.suggestedStartMs })
    return { clip: validateEvidenceClip(range, `video`, row.durationMs), clipConfirmed: true,
      confirmedSourceFingerprint: row.draft.sourceFingerprint }
  } catch { return null }
}
