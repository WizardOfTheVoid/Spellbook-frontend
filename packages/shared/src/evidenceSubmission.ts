import { cheatOptions, type CheatSubtype, type EvidenceCategory } from './evidencePresentation.js'
import { maxEvidenceSourceBytes, validateEvidenceClipDraft, type EvidenceClipRange, type EvidenceMediaKind } from './evidenceClip.js'

export type { EvidenceClipRange, EvidenceMediaKind } from './evidenceClip.js'
export { evidenceCategories, type EvidenceCategory } from './evidencePresentation.js'

export type EvidencePlayerReference = { playerId: number } | { playfabId: string }
export type EvidenceDraftSource =
  | { kind: `url`, url: string }
  | { kind: `file`, name: string, byteSize: number, mediaKind: EvidenceMediaKind, clientDurationMs?: number | null, clientOriginalSha256?: string | null }
export type EvidenceSourceMetadata = {
  mediaKind: EvidenceMediaKind
  provider: string | null
  mediaId: string | null
  durationMs: number | null
  width: number | null
  height: number | null
  thumbnailUrl: string | null
  suggestedStartMs: number | null
}
export type EvidenceDraftInput = {
  player: EvidencePlayerReference
  source: EvidenceDraftSource
  type: EvidenceCategory
  subtypes: CheatSubtype[]
  nicknameId: number | null
  clip: EvidenceClipRange | null
}
export type EvidenceDraftPatch = Partial<Pick<EvidenceDraftInput, `source` | `subtypes` | `nicknameId` | `clip`>> & {
  clipConfirmed?: boolean
  confirmedSourceFingerprint?: string | null
}
export type EvidenceDraft = EvidenceDraftInput & {
  id: number
  revision: number
  sourceRevision: number
  sourceState: `unresolved` | `inspecting` | `ready` | `failed`
  sourceFingerprint: string | null
  metadata: EvidenceSourceMetadata | null
  clipConfirmed: boolean
  confirmedSourceFingerprint: string | null
  previewReady: boolean
  handoffUrl: string
  expiresAt: string
  submitJobId: number | null
  sourceJobId?: number | null
}
export type EvidenceJobKind = `inspect` | `prepare` | `submit`
export type EvidenceJobState = `queued` | `running` | `completed` | `failed` | `cancelled`
export type EvidenceJob = {
  id: number
  draftId: number
  kind: EvidenceJobKind
  state: EvidenceJobState
  phase: string
  completed: number
  total: number | null
  attempt: number
  canRetry: boolean
  error: { code: string, message: string } | null
  evidenceId: number | null
  evidenceUrl: string | null
  createdAt: string
  updatedAt: string
}
export type EvidenceRecoveryPage<T> = { items: T[], nextCursor: number | null }

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== `object` || Array.isArray(value)) throw new TypeError(`Invalid evidence details.`)
  return value as Record<string, unknown>
}
const positiveId = (value: unknown): value is number => typeof value === `number` && Number.isSafeInteger(value) && value > 0
const nickname = (value: unknown): number | null => {
  if (value !== null && !positiveId(value)) throw new TypeError(`Choose a valid nickname.`)
  return value as number | null
}
const subtypes = (value: unknown): CheatSubtype[] => {
  if (!Array.isArray(value) || value.length > cheatOptions.length || new Set(value).size !== value.length
    || value.some(item => !cheatOptions.some(option => option.value === item))) throw new TypeError(`Choose a valid cheating type.`)
  return [...value] as CheatSubtype[]
}

export function parseEvidenceSource(value: unknown): EvidenceDraftSource {
  const source = record(value)
  if (source.kind === `url`) {
    if (typeof source.url !== `string` || source.url.trim().length > 4096) throw new TypeError(`Enter a valid media link.`)
    const url = new URL(source.url.trim())
    if (![`https:`, `http:`].includes(url.protocol) || url.username || url.password) throw new TypeError(`Enter a public media link.`)
    return { kind: `url`, url: url.href }
  }
  if (source.kind !== `file` || typeof source.name !== `string` || !source.name.trim() || source.name.length > 255
    || !positiveId(source.byteSize) || source.byteSize > maxEvidenceSourceBytes
    || ![`image`, `video`].includes(String(source.mediaKind))) throw new TypeError(`Choose an image or video up to 250 MB.`)
  if (source.clientDurationMs !== undefined && source.clientDurationMs !== null
    && (typeof source.clientDurationMs !== `number` || !Number.isFinite(source.clientDurationMs) || source.clientDurationMs <= 0)) {
    throw new TypeError(`The video duration is invalid.`)
  }
  if (source.clientOriginalSha256 !== undefined && source.clientOriginalSha256 !== null
    && (typeof source.clientOriginalSha256 !== `string` || !/^[a-f0-9]{64}$/u.test(source.clientOriginalSha256))) {
    throw new TypeError(`The selected file changed. Choose it again.`)
  }
  return {
    kind: `file`, name: source.name.trim(), byteSize: source.byteSize, mediaKind: source.mediaKind as EvidenceMediaKind,
    ...(source.clientDurationMs === undefined ? {} : { clientDurationMs: source.clientDurationMs as number | null }),
    ...(source.clientOriginalSha256 === undefined ? {} : { clientOriginalSha256: source.clientOriginalSha256 as string | null })
  }
}

export function parseEvidenceDraftInput(value: unknown): EvidenceDraftInput {
  const input = record(value)
  const player = record(input.player)
  const playfabId = typeof player.playfabId === `string` ? player.playfabId.trim().toUpperCase() : null
  if ((positiveId(player.playerId) ? 1 : 0) + (playfabId && /^[A-F0-9]{13,17}$/u.test(playfabId) ? 1 : 0) !== 1
    || player.playerId !== undefined && !positiveId(player.playerId)
    || player.playfabId !== undefined && (!playfabId || !/^[A-F0-9]{13,17}$/u.test(playfabId))
    || input.type !== `cheating`) throw new TypeError(`Choose a player and an enabled evidence category.`)
  const source = parseEvidenceSource(input.source)
  return {
    player: positiveId(player.playerId) ? { playerId: player.playerId } : { playfabId: playfabId! }, source, type: `cheating`,
    subtypes: subtypes(input.subtypes), nicknameId: nickname(input.nicknameId),
    clip: validateEvidenceClipDraft(input.clip as EvidenceClipRange | null, source.kind === `file` ? source.mediaKind : `video`)
  }
}

export function parseEvidenceDraftPatch(value: unknown): EvidenceDraftPatch {
  const input = record(value)
  const allowed = [`source`, `subtypes`, `nicknameId`, `clip`, `clipConfirmed`, `confirmedSourceFingerprint`]
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new TypeError(`Invalid evidence changes.`)
  const patch: EvidenceDraftPatch = {}
  if (`source` in input) patch.source = parseEvidenceSource(input.source)
  if (`subtypes` in input) patch.subtypes = subtypes(input.subtypes)
  if (`nicknameId` in input) patch.nicknameId = nickname(input.nicknameId)
  if (`clip` in input) patch.clip = validateEvidenceClipDraft(input.clip as EvidenceClipRange | null, patch.source?.kind === `file` ? patch.source.mediaKind : `video`)
  if (`clipConfirmed` in input) {
    if (typeof input.clipConfirmed !== `boolean`) throw new TypeError(`Invalid clip confirmation.`)
    patch.clipConfirmed = input.clipConfirmed
  }
  if (`confirmedSourceFingerprint` in input) {
    if (input.confirmedSourceFingerprint !== null && (typeof input.confirmedSourceFingerprint !== `string` || !/^[a-f0-9]{64}$/u.test(input.confirmedSourceFingerprint))) throw new TypeError(`Invalid source confirmation.`)
    patch.confirmedSourceFingerprint = input.confirmedSourceFingerprint as string | null
  }
  return patch
}
