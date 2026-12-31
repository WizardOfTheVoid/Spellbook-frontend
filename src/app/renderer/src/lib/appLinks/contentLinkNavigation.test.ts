import assert from 'node:assert/strict'
import test from 'node:test'
import { openPendingContentLink } from './contentLinkNavigation'
import type { ContentShareInput } from '@spellbook/shared/contentSharing'

test(`a content link opens its preview and acknowledges only for the current account and link`, async () => {
  let userId: number | null = 7
  let sequence = 1
  const opened: unknown[] = []
  const acknowledged: number[] = []
  const link = { sequence: 1, playfabId: ``, kind: `content` as const, token: `a`.repeat(64) }
  const payload = {} as ContentShareInput
  const ports = { userId: () => userId, current: async () => ({ ...link, sequence }), fetch: async () => payload,
    open: (value: ContentShareInput) => opened.push(value), acknowledge: async (id: number) => { acknowledged.push(id)
      return true } }
  assert.equal(await openPendingContentLink(link, ports), true)
  assert.deepEqual(opened, [payload])
  assert.deepEqual(acknowledged, [1])
  opened.length = 0
  acknowledged.length = 0
  ports.fetch = async () => { userId = 8
    return payload }
  assert.equal(await openPendingContentLink(link, ports), false)
  assert.deepEqual(opened, [])
  userId = 7
  ports.fetch = async () => { sequence = 2
    return payload }
  assert.equal(await openPendingContentLink(link, ports), false)
  assert.deepEqual(acknowledged, [])
})
