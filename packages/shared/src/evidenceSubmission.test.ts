import assert from 'node:assert/strict'
import test from 'node:test'
import { parseEvidenceDraftInput, parseEvidenceDraftPatch } from './evidenceSubmission'

const input = () => ({
  player: { playfabId: `ABCDEF12345678` }, source: { kind: `url`, url: `https://medal.tv/games/chivalry-2/clips/example` },
  type: `cheating`, subtypes: [], nicknameId: null, clip: null
})

test(`drafts preserve source links and permit unclassified cheating while editing`, () => {
  assert.deepEqual(parseEvidenceDraftInput(input()), input())
  assert.deepEqual(parseEvidenceDraftInput({ ...input(), player: { playfabId: ` abcdef12345678 ` } }).player, { playfabId: `ABCDEF12345678` })
})

test(`new categories and inconsistent identities cannot bypass the cheating scope`, () => {
  for (const patch of [
    { type: `griefing` }, { player: { playerId: 1, playfabId: `ABCDEF12345678` } },
    { subtypes: [`flying`, `flying`] }, { subtypes: [`unrecognized`] }, { nicknameId: -1 },
    { source: { kind: `url`, url: `file:///private` } },
    { source: { kind: `url`, url: `https://name:password@example.com/video` } }
  ]) assert.throws(() => parseEvidenceDraftInput({ ...input(), ...patch }))
})

test(`file drafts retain provisional trim details without claiming authoritative duration`, () => {
  const source = { kind: `file`, name: `recording.mp4`, byteSize: 1024, mediaKind: `video`, clientDurationMs: 120000, clientOriginalSha256: `a`.repeat(64) }
  const clip = { startMs: 5000, endMs: 25000 }
  assert.deepEqual(parseEvidenceDraftInput({ ...input(), source, clip }).source, source)
  assert.deepEqual(parseEvidenceDraftPatch({ clip, clipConfirmed: true, confirmedSourceFingerprint: null }), { clip, clipConfirmed: true, confirmedSourceFingerprint: null })
  assert.throws(() => parseEvidenceDraftPatch({ player: { playerId: 2 } }))
  assert.throws(() => parseEvidenceDraftPatch({ source: { ...source, byteSize: 250 * 1024 * 1024 + 1 } }))
})
