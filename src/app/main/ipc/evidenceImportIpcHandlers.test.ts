import assert from 'node:assert/strict'
import test from 'node:test'
import { registerEvidenceImportIpcHandlers } from './evidenceImportIpcHandlers'

test(`staging resolves only selected IDs and ignores caller paths`, async () => {
  const handlers = new Map<string, (...args: any[]) => Promise<unknown>>()
  const calls: unknown[][] = []
  registerEvidenceImportIpcHandlers({ handle: (name: string, handler: (...args: any[]) => Promise<unknown>) => handlers.set(name, handler) } as never, {
    stageEvidenceSource: async (...args: unknown[]) => { calls.push(args.slice(0, 3))
      return { ok: true }
    }
  } as never, { get: (id: string) => id === `chosen` ? { path: `selected.mp4` } : undefined } as never,
  { registerPreview: (id: number) => `spellbook://evidence-preview/${id}` } as never)
  const stage = handlers.get(`server:evidence:stage-source`)!
  const event = { sender: { isDestroyed: () => false, send: () => {} } }
  await assert.rejects(stage(event, { draftId: 1, revision: 2, fileId: `missing`, path: `secret.txt` }))
  await stage(event, { draftId: 1, revision: 2, fileId: `chosen`, path: `secret.txt` })
  assert.deepEqual(calls, [[1, 2, `selected.mp4`]])
})
