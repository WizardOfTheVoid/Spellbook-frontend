import assert from 'node:assert/strict'
import test from 'node:test'
import { createRankAbuseWanted } from './rankAbuseWanted'

test(`a pending authorization failure is discarded when the overlay closes`, async () => {
  const pending = Promise.withResolvers<void>()
  const controller = createRankAbuseWanted(() => pending.promise)
  controller.sync(1, `rank`)
  controller.open({ playerId: 5, playfabId: `P5`, latestName: null, isWanted: false }, () => assert.fail())
  const result = controller.confirm()
  controller.dispose()
  pending.reject({ status: 403 })
  assert.equal(await result, undefined)
})

test(`only an authorized, confirmed selection is submitted once and old responses cannot change the next player`, async () => {
  const sent: number[] = []
  const changed: number[] = []
  const pending = Promise.withResolvers<void>()
  const controller = createRankAbuseWanted(async id => {
    sent.push(id)
    await pending.promise
  })
  const target = { playerId: 12, playfabId: `P1`, latestName: null, isWanted: false }
  const update = () => changed.push(12)
  controller.open(target, update)
  assert.equal(controller.current(), null)
  controller.sync(7, `review`)
  controller.open({ ...target, isWanted: true }, update)
  assert.equal(controller.current(), null)
  controller.open(target, update)
  controller.cancel()
  await controller.confirm()
  assert.deepEqual(sent, [])
  controller.open(target, update)
  const result = controller.confirm()
  await controller.confirm()
  controller.sync(8, `review`)
  pending.resolve()
  await result
  assert.equal(controller.current(), null)
  assert.deepEqual(sent, [12])
  assert.deepEqual(changed, [])
  controller.open(target, update)
  controller.sync(8, `another player`)
  assert.equal(controller.current(), null)
  controller.open(target, update)
  await controller.confirm()
  assert.deepEqual(changed, [12])
  controller.sync(null, `review`)
  controller.open(target, update)
  assert.equal(controller.current(), null)
})
