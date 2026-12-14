import assert from 'node:assert/strict'
import test from 'node:test'
import { hasImageCompareContent, normalizeImageCompareData, swapImageCompareSides } from './imageCompareModel'

test(`comparison defaults and malformed input normalize to a stable saved shape`, () => {
  const expected = { before: { url: ``, alt: ``, label: `Before` }, after: { url: ``, alt: ``, label: `After` }, caption: ``, position: 50 }
  for (const value of [undefined, null, [], `bad`, { before: 1, after: [], position: NaN }]) assert.deepEqual(normalizeImageCompareData(value), expected)
  assert.equal(hasImageCompareContent(expected), false)
})

test(`comparison positions retain endpoints and normalize invalid numbers`, () => {
  for (const [input, expected] of [[0, 0], [50, 50], [100, 100], [-10, 0], [200, 100], [NaN, 50], [Infinity, 50], [`30`, 50]]) {
    assert.equal(normalizeImageCompareData({ position: input }).position, expected)
  }
})

test(`partial authored comparisons and deliberately blank labels are meaningful content`, () => {
  const cases = [{ before: { url: `spellbook-asset:a` } }, { after: { url: `spellbook-asset:b` } }, { before: { alt: `Original view` } }, { after: { label: `` } }, { caption: `A useful comparison` }, { position: 0 }]
  for (const data of cases) assert.equal(hasImageCompareContent(normalizeImageCompareData(data)), true)
  assert.equal(normalizeImageCompareData({ before: { label: `` } }).before.label, ``)
})

test(`swapping sides moves image, label and alternative text without changing the divider or input`, () => {
  const data = normalizeImageCompareData({ before: { url: `a`, alt: `Alt A`, label: `Old` }, after: { url: `b`, alt: `Alt B`, label: `New` }, caption: `Same view`, position: 23 })
  const original = structuredClone(data)
  const swapped = swapImageCompareSides(data)
  assert.deepEqual(swapped, { ...original, before: original.after, after: original.before })
  swapped.before.alt = `Changed`
  assert.deepEqual(data, original)
})
