import assert from 'node:assert/strict'
import test from 'node:test'
import { openPendingEvidenceDraftLink } from './evidenceDraftLinkNavigation'

test(`draft handoffs preserve a cancelled composer and reject account changes during confirmation`, async () => {
  let userId: number | null = 4
  const link = { kind: `evidenceAdd` as const, sequence: 1, playfabId: ``, token: `a`.repeat(64) }
  let accepted = false
  let opened = 0
  let acknowledged = 0
  const ports = {
    userId: () => userId, current: async () => link,
    fetch: async () => ({ id: 1 }) as never,
    canReplace: async () => accepted,
    open: async () => { opened += 1
      return true
    },
    acknowledge: async () => { acknowledged += 1
      return true
    }
  }
  assert.equal(await openPendingEvidenceDraftLink(link, ports), false)
  assert.equal(opened, 0)
  assert.equal(acknowledged, 0)
  accepted = true
  ports.canReplace = async () => { userId = 5
    return true
  }
  assert.equal(await openPendingEvidenceDraftLink(link, ports), false)
  assert.equal(opened, 0)
  ports.canReplace = async () => true
  assert.equal(await openPendingEvidenceDraftLink(link, ports), true)
  assert.equal(acknowledged, 1)
})
