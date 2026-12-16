import assert from 'node:assert/strict'
import test from 'node:test'
import { createEvidenceTrimState } from './evidenceTrimState'
import * as trim from './evidenceTrimState'

const selected = { startMs: 6796, endMs: 12216 }

test(`source positions become clip offsets without losing nonzero boundaries`, () => {
  for (const [source, offset] of [[6796, 0], [7000, 204], [12216, 5420], [0, 0], [30000, 5420]]) {
    assert.equal(trim.evidenceClipPosition?.(selected, source), offset)
  }
})

test(`clip offsets seek within their original source range`, () => {
  for (const [offset, source] of [[0, 6796], [204, 7000], [5420, 12216], [-1000, 6796], [30000, 12216]]) {
    assert.equal(trim.evidenceSourcePosition?.(selected, offset), source)
  }
})

test(`invalid playback positions resolve to the selected start`, () => {
  for (const position of [NaN, Infinity, -Infinity]) {
    assert.equal(trim.evidenceClipPosition?.(selected, position), 0)
    assert.equal(trim.evidenceSourcePosition?.(selected, position), 6796)
  }
})

test(`a revised shorter duration offers an unconfirmed valid range`, () => {
  const state = createEvidenceTrimState({ durationMs: 40000, clip: { startMs: 30000, endMs: 50000 }, confirmed: true })
  assert.equal(state.confirmed, false)
  assert.deepEqual(state.range, { startMs: 20000, endMs: 40000 })
  assert.equal(state.setRange(30000, 39000), true)
  assert.equal(state.confirmed, true)
})

test(`short sources stay whole and long sources start with an unconfirmed context suggestion`, () => {
  for (const durationMs of [8000, 20000, 60000]) {
    const state = createEvidenceTrimState({ durationMs })
    assert.deepEqual(state.range, { startMs: 0, endMs: durationMs })
    assert.equal(state.confirmed, true)
  }
  const state = createEvidenceTrimState({ durationMs: 61000, timestampMs: 60000 })
  assert.deepEqual(state.range, { startMs: 41000, endMs: 61000 })
  assert.equal(state.confirmed, false)
  state.confirm()
  assert.equal(state.confirmed, true)
  state.reset({ durationMs: 120000, timestampMs: 2000 })
  assert.deepEqual(state.range, { startMs: 0, endMs: 20000 })
  assert.equal(state.confirmed, false)
})

test(`range edits keep valid boundaries without crossing or exceeding one minute`, () => {
  const state = createEvidenceTrimState({ durationMs: 120000 })
  state.setRange(30000, 90000)
  assert.deepEqual(state.range, { startMs: 30000, endMs: 90000 })
  state.setStart(100000)
  assert.deepEqual(state.range, { startMs: 30000, endMs: 90000 })
  state.setEnd(Infinity)
  assert.deepEqual(state.range, { startMs: 30000, endMs: 90000 })
  state.setEnd(100000)
  assert.deepEqual(state.range, { startMs: 40000, endMs: 100000 })
  state.setStart(0)
  assert.deepEqual(state.range, { startMs: 0, endMs: 60000 })
  assert.equal(state.confirmed, true)
})
