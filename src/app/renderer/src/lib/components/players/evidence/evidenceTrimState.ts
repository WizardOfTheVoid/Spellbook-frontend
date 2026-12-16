import { suggestEvidenceClip, validateEvidenceClip } from '@spellbook/shared/evidenceClip'
import type { EvidenceClipRange } from '@spellbook/shared/evidenceClip'

type TrimInput = { durationMs: number, clip?: EvidenceClipRange | null, timestampMs?: number | null, confirmed?: boolean }

export function evidenceClipPosition(range: EvidenceClipRange, sourceMs: number): number {
  return Number.isFinite(sourceMs) ? Math.max(0, Math.min(range.endMs - range.startMs, sourceMs - range.startMs)) : 0
}

export function evidenceSourcePosition(range: EvidenceClipRange, clipMs: number): number {
  return range.startMs + evidenceClipPosition({ startMs: 0, endMs: range.endMs - range.startMs }, clipMs)
}

export function formatEvidenceTime(value: number): string {
  const seconds = value / 1000
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(3).padStart(6, `0`).replace(/\.?0+$/u, ``).padStart(2, `0`)}`
}

export function createEvidenceTrimState(input: TrimInput) {
  let durationMs = 0
  let range: EvidenceClipRange = { startMs: 0, endMs: 1 }
  let confirmed = false
  const reset = (next: TrimInput) => {
    durationMs = next.durationMs
    if (!Number.isSafeInteger(durationMs) || durationMs < 1) throw new Error(`The video length is unavailable.`)
    range = next.clip ?? (durationMs <= 60000 ? { startMs: 0, endMs: durationMs } : suggestEvidenceClip(durationMs, next.timestampMs ?? null))
    confirmed = next.confirmed ?? (durationMs <= 60000 && !next.clip)
    try { validateEvidenceClip(range, `video`, durationMs) }
    catch { range = suggestEvidenceClip(durationMs, next.clip ? next.clip.startMs + 5000 : next.timestampMs ?? null)
      confirmed = false
    }
  }
  const setRange = (startMs: number, endMs: number) => {
    try { validateEvidenceClip({ startMs, endMs }, `video`, durationMs) }
    catch { return false }
    range = { startMs, endMs }
    confirmed = true
    return true
  }
  reset(input)
  return {
    get range() { return { ...range } }, get confirmed() { return confirmed }, reset, setRange,
    setStart: (startMs: number) => setRange(startMs, Math.min(range.endMs, startMs + 60000)),
    setEnd: (endMs: number) => setRange(Math.max(range.startMs, endMs - 60000), endMs),
    confirm: () => { confirmed = true }
  }
}
