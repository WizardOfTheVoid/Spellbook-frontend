import assert from 'node:assert/strict'
import test from 'node:test'
import { evidenceVariantKey, suggestEvidenceClip, validateEvidenceClip, validateEvidenceClipDraft } from './evidenceClip'

test(`whole short videos and an exact minute remain valid`, () => {
  assert.equal(validateEvidenceClip(null, `video`, 8000), null)
  assert.equal(validateEvidenceClip({ startMs: 0, endMs: 8000 }, `video`, 8000), null)
  assert.equal(validateEvidenceClip({ startMs: 0, endMs: 60000 }, `video`, 60000), null)
  assert.deepEqual(validateEvidenceClip({ startMs: 10000, endMs: 70000 }, `video`, 120000), { startMs: 10000, endMs: 70000 })
  assert.equal(validateEvidenceClip(null, `image`, null), null)
})

test(`a full long source is rejected before whole-source normalization`, () => {
  assert.throws(() => validateEvidenceClip({ startMs: 0, endMs: 60001 }, `video`, 60001))
  assert.throws(() => validateEvidenceClip(null, `video`, 60001))
  assert.throws(() => validateEvidenceClip(null, `video`, null))
})

test(`invalid ranges cannot become video evidence`, () => {
  for (const clip of [
    { startMs: -1, endMs: 10 }, { startMs: 1, endMs: 1 },
    { startMs: 0.5, endMs: 10 }, { startMs: 0, endMs: Infinity },
    { startMs: NaN, endMs: 10 }, { startMs: 0, endMs: 8001 }
  ]) assert.throws(() => validateEvidenceClip(clip, `video`, 8000))
  assert.throws(() => validateEvidenceClip({ startMs: 0, endMs: 1000 }, `image`, null))
})

test(`local ranges can be drafted before the file has been probed`, () => {
  const clip = { startMs: 30000, endMs: 50000 }
  assert.deepEqual(validateEvidenceClipDraft(clip, `video`), clip)
  assert.throws(() => validateEvidenceClip(clip, `video`, null))
  assert.throws(() => validateEvidenceClipDraft({ startMs: 0, endMs: 60001 }, `video`))
})

test(`suggestions preserve context and clamp at both ends without padding`, () => {
  assert.deepEqual(suggestEvidenceClip(120000, 30000), { startMs: 25000, endMs: 45000 })
  assert.deepEqual(suggestEvidenceClip(120000, 2000), { startMs: 0, endMs: 20000 })
  assert.deepEqual(suggestEvidenceClip(120000, 119000), { startMs: 100000, endMs: 120000 })
  assert.deepEqual(suggestEvidenceClip(8000, 7000), { startMs: 0, endMs: 8000 })
  assert.deepEqual(suggestEvidenceClip(120000, null), { startMs: 0, endMs: 20000 })
})

test(`reusable media identity includes source bytes, range and conversion version`, () => {
  const digest = `a`.repeat(64)
  const first = evidenceVariantKey(100, digest, { startMs: 0, endMs: 1000 }, `evidence-v1`)
  assert.equal(first, evidenceVariantKey(100, digest, { startMs: 0, endMs: 1000 }, `evidence-v1`))
  assert.notEqual(first, evidenceVariantKey(100, digest, { startMs: 1000, endMs: 2000 }, `evidence-v1`))
  assert.notEqual(first, evidenceVariantKey(100, digest, { startMs: 0, endMs: 1000 }, `evidence-v2`))
  assert.notEqual(first, evidenceVariantKey(100, digest, null, `evidence-v1`))
})
