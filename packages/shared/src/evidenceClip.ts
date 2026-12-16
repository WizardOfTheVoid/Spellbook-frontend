export type EvidenceMediaKind = `image` | `video`
export type EvidenceClipRange = { startMs: number, endMs: number }

export const maxEvidenceDurationMs = 60000
export const maxEvidenceSourceBytes = 250 * 1024 * 1024
export const evidenceConversionVersion = `evidence-v1`

export function validateEvidenceClipDraft(clip: EvidenceClipRange | null, kind: EvidenceMediaKind): EvidenceClipRange | null {
  if (clip === null) return null
  if (kind !== `video` || !clip || !Number.isSafeInteger(clip.startMs) || !Number.isSafeInteger(clip.endMs)
    || clip.startMs < 0 || clip.endMs <= clip.startMs || clip.endMs - clip.startMs > maxEvidenceDurationMs) {
    throw new RangeError(`Choose a video segment up to one minute long.`)
  }
  return { startMs: clip.startMs, endMs: clip.endMs }
}

export function validateEvidenceClip(clip: EvidenceClipRange | null, kind: EvidenceMediaKind, durationMs: number | null): EvidenceClipRange | null {
  const range = validateEvidenceClipDraft(clip, kind)
  if (kind === `image`) return null
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs <= 0) throw new RangeError(`The video is not ready yet.`)
  if (!range) {
    if (durationMs > maxEvidenceDurationMs) throw new RangeError(`Choose a video segment up to one minute long.`)
    return null
  }
  if (range.endMs > durationMs) throw new RangeError(`Choose a segment within this video.`)
  return range.startMs === 0 && range.endMs === durationMs ? null : range
}

export function suggestEvidenceClip(durationMs: number, timestampMs: number | null): EvidenceClipRange {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) throw new RangeError(`The video duration is invalid.`)
  const length = Math.min(20000, durationMs)
  const moment = timestampMs !== null && Number.isFinite(timestampMs) ? Math.round(timestampMs) : 0
  const startMs = Math.max(0, Math.min(moment > 0 ? moment - 5000 : 0, durationMs - length))
  return { startMs, endMs: startMs + length }
}

export function evidenceVariantKey(originalByteSize: number, originalSha256: string, clip: EvidenceClipRange | null, conversionVersion: string): string {
  return `${conversionVersion}:${originalByteSize}:${originalSha256}:${clip ? `${clip.startMs}-${clip.endMs}` : `whole`}`
}
