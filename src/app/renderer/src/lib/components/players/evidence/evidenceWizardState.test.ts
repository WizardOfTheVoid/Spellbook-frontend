import assert from 'node:assert/strict'
import test from 'node:test'
import type { EvidenceDraft, EvidenceJob } from '@spellbook/shared/evidenceSubmission'
import type { EvidenceImportRow } from './evidenceImportClient'
import type { EvidencePlayerSelection } from './navigation'
import { getEvidenceClipConfirmation, getEvidenceWizardIssue, getEvidenceWizardStep } from './evidenceWizardState'

const fingerprint = `a`.repeat(64)
const player: EvidencePlayerSelection = { id: 12, playfabId: `ABCDEF12345678`, latestName: `DemoKnight`, lastLogin: null,
  playtimeHours: null, activeBanKind: null, isOnline: false }

function makeRow(overrides: Partial<EvidenceImportRow> = {}): EvidenceImportRow {
  const draft: EvidenceDraft = { id: 1, revision: 1, sourceRevision: 1, player: { playerId: 12 },
    source: { kind: `url`, url: `https://example.com/clip` }, type: `cheating`, subtypes: [`flying`], nicknameId: null,
    clip: null, clipConfirmed: false, confirmedSourceFingerprint: null, sourceFingerprint: fingerprint,
    sourceState: `ready`, previewReady: true, metadata: { mediaKind: `video`, durationMs: 8000, suggestedStartMs: null,
      provider: null, mediaId: null, width: null, height: null, thumbnailUrl: null },
    expiresAt: `2099-01-01T00:00:00Z`, handoffUrl: `https://example.com/draft`, submitJobId: null }
  return { key: `draft-1`, draft, edit: { subtypes: draft.subtypes, nicknameId: null, clip: null,
    clipConfirmed: false, confirmedSourceFingerprint: null }, version: 0, savedVersion: 0, file: null,
    durationMs: 8000, previewUrl: `spellbook://evidence-preview/1`, staged: false, intentKey: null,
    job: null, sourceJob: null, error: null, duplicates: null, uploadProgress: null, ...overrides }
}

test(`the wizard starts at the first unfinished step and keeps accepted jobs in Details`, () => {
  const row = makeRow()
  assert.equal(getEvidenceWizardStep(null, []), `player`)
  assert.equal(getEvidenceWizardStep(player, []), `evidence`)
  assert.equal(getEvidenceWizardStep(player, [row]), `details`)
  assert.equal(getEvidenceWizardStep(player, [{ ...row, previewUrl: null, draft: { ...row.draft, previewReady: false } }]), `evidence`)
  assert.equal(getEvidenceWizardStep(player, [{ ...row, job: { id: 9, state: `queued` } as EvidenceJob }]), `details`)
})

test(`local previews can advance without staging but an unstaged recovered file needs reselection`, () => {
  const row = makeRow()
  row.file = { id: `local`, name: `clip.mp4`, kind: `video`, size: 1024, originalSha256: null }
  row.previewUrl = `spellbook://evidence-source/local`
  row.draft = { ...row.draft, source: { kind: `file`, name: `clip.mp4`, mediaKind: `video`, byteSize: 1024 },
    metadata: null, previewReady: false, sourceState: `unresolved`, sourceFingerprint: null }
  assert.equal(getEvidenceWizardIssue([row], `evidence`), null)
  assert.deepEqual(getEvidenceWizardIssue([{ ...row, file: null, previewUrl: null }], `evidence`), { key: `draft-1`, reason: `source` })
  assert.deepEqual(getEvidenceWizardIssue([{ ...row, durationMs: null }], `evidence`), { key: `draft-1`, reason: `duration` })
})

test(`a prepared server copy of a recovered local file needs no new handle`, () => {
  const row = makeRow()
  row.draft.source = { kind: `file`, name: `clip.mp4`, mediaKind: `video`, byteSize: 1024 }
  assert.equal(getEvidenceWizardIssue([row], `evidence`), null)
})

test(`a recovered prepared draft resumes Details while its local preview URL is being registered`, () => {
  const row = makeRow({ previewUrl: null })
  assert.equal(getEvidenceWizardStep(player, [row]), `details`)
  assert.equal(getEvidenceWizardIssue([row], `details`), null)
})

test(`images have no duration or clip confirmation requirement`, () => {
  const row = makeRow({ durationMs: null })
  row.draft.metadata = { ...row.draft.metadata!, mediaKind: `image`, durationMs: null }
  assert.equal(getEvidenceWizardIssue([row], `evidence`), null)
  assert.equal(getEvidenceClipConfirmation(row), null)
})

test(`Continue confirms the displayed suggestion without mutating or confirming another batch item`, () => {
  const row = makeRow({ durationMs: 120000 })
  row.draft.metadata = { ...row.draft.metadata!, durationMs: 120000, suggestedStartMs: 45000 }
  const next = { ...structuredClone(row), key: `draft-2` }
  const before = structuredClone(row)
  const patch = getEvidenceClipConfirmation(row)
  assert.deepEqual(patch, { clip: { startMs: 40000, endMs: 60000 }, clipConfirmed: true, confirmedSourceFingerprint: fingerprint })
  assert.deepEqual(row, before)
  assert.deepEqual(getEvidenceWizardIssue([row], `evidence`), { key: `draft-1`, reason: `clip` })
  assert.deepEqual(getEvidenceWizardIssue([{ ...row, edit: { ...row.edit, ...patch } }, next], `evidence`), { key: `draft-2`, reason: `clip` })
})

test(`a whole exact minute stays whole while longer and invalid ranges need confirmation`, () => {
  const row = makeRow({ durationMs: 60000 })
  assert.equal(getEvidenceWizardIssue([row], `evidence`), null)
  assert.deepEqual(getEvidenceClipConfirmation(row), { clip: null, clipConfirmed: true, confirmedSourceFingerprint: fingerprint })
  const long = { ...row, durationMs: 60001 }
  assert.equal(getEvidenceWizardIssue([long], `evidence`)?.reason, `clip`)
  for (const clip of [{ startMs: 0, endMs: 60001 }, { startMs: -1, endMs: 1000 }, { startMs: 5000, endMs: 3000 }]) {
    assert.equal(getEvidenceWizardIssue([{ ...long, edit: { ...long.edit, clip, clipConfirmed: true, confirmedSourceFingerprint: fingerprint } }], `evidence`)?.reason, `clip`)
  }
})

test(`a changed source fingerprint or shorter duration cannot retain old confirmation`, () => {
  const row = makeRow({ durationMs: 90000 })
  row.edit = { ...row.edit, clip: { startMs: 30000, endMs: 50000 }, clipConfirmed: true, confirmedSourceFingerprint: fingerprint }
  assert.equal(getEvidenceWizardIssue([row], `evidence`), null)
  row.draft.sourceFingerprint = `b`.repeat(64)
  assert.equal(getEvidenceWizardIssue([row], `evidence`)?.reason, `clip`)
  row.durationMs = 40000
  assert.deepEqual(getEvidenceClipConfirmation(row), { clip: { startMs: 20000, endMs: 40000 }, clipConfirmed: true,
    confirmedSourceFingerprint: `b`.repeat(64) })
  assert.equal(getEvidenceWizardStep(player, [row]), `evidence`)
})

test(`Details finds the remaining missing subtypes and ignores already accepted items`, () => {
  const row = makeRow()
  const next = { ...makeRow(), key: `draft-2`, edit: { ...row.edit, subtypes: [] } }
  assert.equal(getEvidenceWizardIssue([row, next], `evidence`), null)
  assert.deepEqual(getEvidenceWizardIssue([row, next], `details`), { key: `draft-2`, reason: `subtypes` })
  next.job = { id: 9, state: `queued` } as EvidenceJob
  assert.equal(getEvidenceWizardIssue([row, next], `details`), null)
})
