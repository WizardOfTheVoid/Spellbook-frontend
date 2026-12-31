import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as waitForTasks } from 'node:timers/promises'
import { get } from 'svelte/store'
import type { EvidenceDraft, EvidenceDraftInput, EvidenceDraftPatch } from '@spellbook/shared/evidenceSubmission'
import type { EvidenceDuplicateCheck } from '$lib/core'
import { createEvidenceImportClient } from './evidenceImportClient'

function setupDuplicates() {
  const first = { id: `first`, name: `A.mp4`, size: 10, kind: `video` as const, originalSha256: `a`.repeat(64) }
  const second = { ...first, id: `second`, name: `B.mp4`, originalSha256: `b`.repeat(64) }
  let selected = first
  let saved: EvidenceDraft
  const checks: Array<{ hash: string } & ReturnType<typeof Promise.withResolvers<EvidenceDuplicateCheck>>> = []
  const client = createEvidenceImportClient({
    select: async () => [selected], release: async () => {},
    create: async (input: EvidenceDraftInput) => saved = { ...input, id: 1, revision: 1, sourceRevision: 1,
      clipConfirmed: false, confirmedSourceFingerprint: null, sourceFingerprint: null, sourceState: `unresolved`,
      metadata: null, previewReady: false, handoffUrl: `https://example.com/draft`, expiresAt: `2099-01-01T00:00:00Z`, submitJobId: null },
    update: async (_id: number, revision: number, patch: EvidenceDraftPatch) => saved = { ...saved, ...patch,
      revision: revision + 1, sourceRevision: saved.sourceRevision + (patch.source ? 1 : 0) },
    checkDuplicates: async (_size: number, hash: string) => {
      const pending = Promise.withResolvers<EvidenceDuplicateCheck>()
      checks.push({ hash, ...pending })
      return await pending.promise
    }
  } as never)
  client.syncUser(4)
  client.choosePlayer({ id: 12, playfabId: `ABCDEF12345678` } as never)
  return { client, checks, first, second, selectSecond: () => selected = second }
}

test(`replacing a local file checks the replacement's duplicate signature`, async t => {
  const { client, checks, second, selectSecond } = setupDuplicates()
  t.after(() => client.syncUser(null))
  await client.chooseFiles()
  selectSecond()
  await client.chooseFile(`draft-1`)
  assert.equal(get(client).rows[0].file?.name, `B.mp4`)
  assert.ok(checks.some(check => check.hash === second.originalSha256))
})

test(`delayed duplicate matches from the old file cannot appear on its replacement`, async t => {
  const { client, checks, first, selectSecond } = setupDuplicates()
  t.after(() => client.syncUser(null))
  await client.chooseFiles()
  selectSecond()
  await client.chooseFile(`draft-1`)
  for (const check of checks.filter(check => check.hash === first.originalSha256)) check.resolve({ count: 1, matches: [] })
  await waitForTasks()
  assert.equal(get(client).rows[0].file?.name, `B.mp4`)
  assert.equal(get(client).rows[0].duplicates, null)
})

test(`a delayed duplicate failure from the old file cannot erase the replacement's results`, async t => {
  const { client, checks, first, second, selectSecond } = setupDuplicates()
  t.after(() => client.syncUser(null))
  await client.chooseFiles()
  selectSecond()
  await client.chooseFile(`draft-1`)
  await client.chooseFile(`draft-1`)
  for (const check of checks.filter(check => check.hash === second.originalSha256)) check.resolve({ count: 0, matches: [] })
  await waitForTasks()
  assert.deepEqual(get(client).rows[0].duplicates, { count: 0, matches: [] })
  for (const check of checks.filter(check => check.hash === first.originalSha256)) check.reject(new Error(`Old lookup failed`))
  await waitForTasks()
  assert.deepEqual(get(client).rows[0].duplicates, { count: 0, matches: [] })
})
