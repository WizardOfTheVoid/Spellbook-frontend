import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePlayerRankQuery } from './playerRank.js'

test(`rank queries default to a month in UTC`, () => {
  assert.deepEqual(parsePlayerRankQuery({}), { period: `30Days`, timeZone: `UTC` })
})

test(`rank queries preserve each period and the viewer timezone`, () => {
  for (const period of [`7Days`, `30Days`, `90Days`, `allTime`]) {
    assert.deepEqual(parsePlayerRankQuery({ period, timeZone: `Europe/Oslo` }), { period, timeZone: `Europe/Oslo` })
  }
})

test(`rank queries reject malformed options before requesting data`, () => {
  for (const input of [null, [], `month`, { period: `day` }, { period: [`7Days`] },
    { timeZone: `Invalid/Zone` }, { timeZone: [] }, { timeZone: `` }]) {
    assert.throws(() => parsePlayerRankQuery(input), RangeError)
  }
})
