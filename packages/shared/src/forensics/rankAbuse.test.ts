import assert from 'node:assert/strict'
import test from 'node:test'
import { parseRankAbuseSettings } from './rankAbuse'

test(`rank abuse settings require a whole rank limit and positive month count`, () => {
  const valid = { rankThreshold: 0, activeMonths: 3 }
  assert.deepEqual(parseRankAbuseSettings(valid), valid)
  for (const invalid of [null, {}, { ...valid, activeMonths: 0 }, { ...valid, activeMonths: 1.5 },
    { ...valid, rankThreshold: -1 }, { ...valid, rankThreshold: `30` }, { ...valid, rankThreshold: Infinity }]) {
    assert.throws(() => parseRankAbuseSettings(invalid), RangeError)
  }
})
