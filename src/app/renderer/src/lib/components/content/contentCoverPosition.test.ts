import assert from 'node:assert/strict'
import test from 'node:test'
import { coverPositionForDrag } from './contentCoverPosition'

test(`dragging a cover moves its visible crop and stays within the image`, () => {
  assert.equal(coverPositionForDrag(50, 30, 200), 35)
  assert.equal(coverPositionForDrag(50, -30, 200), 65)
  assert.equal(coverPositionForDrag(50, 500, 200), 0)
  assert.equal(coverPositionForDrag(50, -500, 200), 100)
  assert.equal(coverPositionForDrag(50, 30, 0), 50)
})
