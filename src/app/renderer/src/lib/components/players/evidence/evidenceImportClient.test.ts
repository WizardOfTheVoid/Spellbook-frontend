import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from 'svelte/store'
import { createEvidenceImportClient, type EvidenceImportPorts } from './evidenceImportClient'
import type { EvidenceDraft, EvidenceDraftPatch, EvidenceJob } from '@spellbook/shared/evidenceSubmission'

const draft = (): EvidenceDraft => ({ id: 1, revision: 1, sourceRevision: 1, player: { playfabId: `ABCDEF12345678` },
  source: { kind: `url`, url: `https://example.com/clip` }, type: `cheating`, subtypes: [`flying`], nicknameId: null, clip: null,
  clipConfirmed: false, confirmedSourceFingerprint: null, sourceFingerprint: `fp`, sourceState: `ready`,
  metadata: { mediaKind: `video`, durationMs: 8000, provider: null, mediaId: null, width: null, height: null, thumbnailUrl: null, suggestedStartMs: null },
  previewReady: false, handoffUrl: `https://example.com/handoff`, expiresAt: `2099-01-01T00:00:00Z`, submitJobId: null })

test(`opening a handoff flushes pending edits and parks local file handles for the same account`, async () => {
  let saved = { ...draft(), source: { kind: `file`, name: `local.mp4`, byteSize: 10, mediaKind: `video` } } as EvidenceDraft
  const released: string[] = []
  const client = createEvidenceImportClient({
    select: async () => [{ id: `local`, name: `local.mp4`, kind: `video`, size: 10 }], release: async (ids: string[]) => released.push(...ids),
    create: async () => saved,
    update: async (_id: number, revision: number, patch: EvidenceDraftPatch) => saved = { ...saved, ...patch, revision: revision + 1 }
  } as never)
  client.syncUser(4)
  client.choosePlayer({ id: 12, playfabId: `ABCDEF12345678` } as never)
  await client.chooseFiles()
  client.edit(`draft-1`, { subtypes: [`not-listed`], clip: { startMs: 1000, endMs: 3000 } })
  assert.equal(await client.openDraft({ ...draft(), id: 2 }), true)
  assert.equal(get(client).rows[0].draft.id, 2)
  assert.deepEqual(saved.subtypes, [`not-listed`])
  assert.deepEqual(saved.clip, { startMs: 1000, endMs: 3000 })
  assert.deepEqual(released, [])
  assert.equal(await client.openDraft(saved), true)
  assert.equal(get(client).rows[0].file?.id, `local`)
  client.syncUser(null)
  assert.deepEqual(released, [`local`])
})

test(`reopening a parked draft honors a newer server source and drops the old selected file`, async () => {
  const released: string[] = []
  const local = { ...draft(), source: { kind: `file`, name: `local.mp4`, byteSize: 10, mediaKind: `video` } } as EvidenceDraft
  const client = createEvidenceImportClient({ create: async () => local,
    select: async () => [{ id: `old`, name: `local.mp4`, size: 10, kind: `video` }], release: async (ids: string[]) => released.push(...ids)
  } as never)
  client.syncUser(4)
  client.choosePlayer({ id: 12, playfabId: `ABCDEF12345678` } as never)
  await client.chooseFiles()
  await client.openDraft({ ...draft(), id: 2 })
  await client.openDraft({ ...draft(), revision: 2, sourceRevision: 2, source: { kind: `url`, url: `https://example.com/new-source` } })
  assert.equal(get(client).rows[0].draft.revision, 2)
  assert.equal(get(client).rows[0].file, null)
  assert.deepEqual(released, [`old`])
  client.syncUser(null)
})

test(`a busy upload leaves the incoming handoff pending`, async () => {
  let finish!: (value: EvidenceDraft) => void
  const staged = new Promise<EvidenceDraft>(resolve => finish = resolve)
  const client = createEvidenceImportClient({ submit: async () => staged } as never)
  client.syncUser(4)
  client.resume(draft())
  const submitting = client.submit()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(await client.openDraft({ ...draft(), id: 2 }), false)
  assert.equal(get(client).rows[0].draft.id, 1)
  finish({ id: 9 } as never)
  await submitting
  client.syncUser(null)
})

test(`preparing a local preview keeps its file handle until the upload settles`, async () => {
  let finish!: (value: EvidenceDraft) => void
  let started!: () => void
  const staging = new Promise<EvidenceDraft>(resolve => finish = resolve)
  const entered = new Promise<void>(resolve => started = resolve)
  const saved = { ...draft(), source: { kind: `file`, name: `local.mp4`, byteSize: 10, mediaKind: `video` } } as EvidenceDraft
  const client = createEvidenceImportClient({ create: async () => saved, release: async () => {},
    select: async () => [{ id: `local`, name: `local.mp4`, size: 10, kind: `video` }],
    stage: async () => { started()
      return staging
    }, prepare: async () => ({})
  } as never)
  client.syncUser(4)
  client.choosePlayer({ id: 12, playfabId: `ABCDEF12345678` } as never)
  await client.chooseFiles()
  const preparing = client.prepare(`draft-1`)
  await entered
  assert.equal(await client.openDraft({ ...draft(), id: 2 }), false)
  finish(saved)
  await preparing
  assert.equal(get(client).rows[0].file?.id, `local`)
  client.syncUser(null)
})

test(`authoritative shorter media keeps the composer editable and saves a fresh unconfirmed selection`, async () => {
  const original = { ...draft(), clip: { startMs: 30000, endMs: 50000 }, clipConfirmed: true,
    metadata: { ...draft().metadata!, durationMs: 90000 } }
  const client = createEvidenceImportClient({ drafts: async () => ({ items: [], nextCursor: null }), jobs: async () => ({ items: [], nextCursor: null }),
    get: async () => ({ ...original, metadata: { ...original.metadata, durationMs: 40000 }, sourceFingerprint: `changed` }),
    prepare: async () => ({ id: 10, kind: `prepare`, state: `queued` })
  } as never)
  client.syncUser(4)
  client.resume(original)
  await client.refresh()
  const item = get(client).rows[0]
  assert.deepEqual(item.edit.clip, { startMs: 20000, endMs: 40000 })
  assert.equal(item.edit.clipConfirmed, false)
  assert.ok(item.version > item.savedVersion)
  client.syncUser(null)
})

test(`a replaced source clears the previously displayed compatible preview`, async () => {
  let saved = { ...draft(), previewReady: true }
  const client = createEvidenceImportClient({ drafts: async () => ({ items: [], nextCursor: null }), jobs: async () => ({ items: [], nextCursor: null }),
    get: async () => saved, preview: async () => `spellbook://evidence-preview/old`,
    prepare: async () => ({ id: 10, kind: `prepare`, state: `queued` })
  } as never)
  client.syncUser(4)
  client.resume(saved)
  await client.refresh()
  assert.equal(get(client).rows[0].previewUrl, `spellbook://evidence-preview/old`)
  saved = { ...saved, previewReady: false, sourceFingerprint: `changed` }
  await client.refresh()
  assert.equal(get(client).rows[0].previewUrl, null)
  client.syncUser(null)
})

test(`row source replacement preserves details and requires a fresh confirmation`, async () => {
  let saved = { ...draft(), subtypes: [`flying`], nicknameId: 12, clip: { startMs: 1000, endMs: 5000 }, clipConfirmed: true } as EvidenceDraft
  const client = createEvidenceImportClient({
    update: async (_id: number, revision: number, patch: EvidenceDraftPatch) => saved = { ...saved, ...patch, revision: revision + 1, sourceRevision: saved.sourceRevision + 1 },
    inspect: async () => ({}), select: async () => [{ id: `new`, name: `new.mp4`, size: 20, kind: `video`, originalSha256: `b`.repeat(64) }], release: async () => {}
  } as never)
  client.syncUser(4)
  client.resume(saved)
  await client.replaceLink(`draft-1`, `https://example.com/corrected`)
  assert.equal(get(client).rows.length, 1)
  assert.equal(saved.source.kind === `url` && saved.source.url, `https://example.com/corrected`)
  assert.deepEqual(saved.subtypes, [`flying`])
  assert.equal(saved.nicknameId, 12)
  assert.equal(get(client).rows[0].edit.clipConfirmed, false)
  await client.chooseFile(`draft-1`)
  assert.equal(saved.source.kind === `file` && saved.source.name, `new.mp4`)
  assert.equal(get(client).rows[0].file?.id, `new`)
  assert.deepEqual(saved.clip, { startMs: 1000, endMs: 5000 })
  client.syncUser(null)
})

test(`recovery loads older pages and discovers active submissions independently of history`, async () => {
  const job = { id: 1, draftId: 1, state: `running` }
  const client = createEvidenceImportClient({
    drafts: async (cursor: number | null) => cursor ? { items: [draft()], nextCursor: null } : { items: [{ ...draft(), id: 30 }], nextCursor: 30 },
    jobs: async (cursor: number | null, active: boolean) => active ? { items: [job], nextCursor: null }
      : cursor ? { items: [{ id: 2, state: `completed` }], nextCursor: null } : { items: [{ id: 30, state: `completed` }], nextCursor: 30 }
  } as never)
  client.syncUser(4)
  await client.refresh()
  assert.equal(get(client).jobs.some(item => item.id === 1), true)
  await client.loadMore(`drafts`)
  await client.loadMore(`jobs`)
  assert.equal(get(client).savedDrafts.some(item => item.id === 1), true)
  assert.equal(get(client).jobs.some(item => item.id === 2), true)
  client.syncUser(null)
})

test(`uncertain submit retries keep one intent key and editing rotates it`, async () => {
  const keys: string[] = []
  const client = createEvidenceImportClient({
    update: async (_id: number, revision: number, patch: EvidenceDraftPatch) => ({ ...draft(), ...patch, revision: revision + 1 }),
    submit: async (_id: number, _revision: number, key: string) => { keys.push(key)
      throw new Error(`Connection lost`)
    }
  } as never)
  client.syncUser(4)
  client.resume(draft())
  await client.submit()
  await client.submit()
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  client.edit(`draft-1`, { subtypes: [`not-listed`] })
  await client.submit()
  assert.notEqual(keys[2], keys[1])
  client.syncUser(null)
})

test(`an account change discards an in-flight draft response`, async () => {
  let resolveDraft!: (value: EvidenceDraft) => void
  const pending = new Promise<EvidenceDraft>(resolve => resolveDraft = resolve)
  const client = createEvidenceImportClient({ create: async () => pending, inspect: async () => ({ id: 2 }) } as never)
  client.syncUser(4)
  client.choosePlayer({ id: null, playfabId: `ABCDEF12345678`, latestName: null } as never)
  const adding = client.addLink(`https://example.com/clip`)
  client.syncUser(5)
  resolveDraft(draft())
  await adding
  assert.equal(get(client).rows.length, 0)
  client.syncUser(null)
})

test(`a delayed metadata response preserves newer tags and recovers an uncertain accepted job`, async () => {
  let resolveDraft!: (value: EvidenceDraft) => void
  let enter!: () => void
  const entered = new Promise<void>(resolve => enter = resolve)
  const pending = new Promise<EvidenceDraft>(resolve => resolveDraft = resolve)
  const job = { id: 9, draftId: 1, state: `queued` }
  const client = createEvidenceImportClient({
    drafts: async () => ({ items: [], nextCursor: null }), jobs: async () => ({ items: [job], nextCursor: null }),
    get: async () => { enter()
      return pending
    }
  } as never)
  client.syncUser(4)
  client.resume(draft())
  const refreshing = client.refresh()
  await entered
  client.edit(`draft-1`, { subtypes: [`not-listed`] })
  resolveDraft({ ...draft(), submitJobId: 9 })
  await refreshing
  assert.deepEqual(get(client).rows[0].edit.subtypes, [`not-listed`])
  assert.equal(get(client).rows[0].job?.id, 9)
  client.syncUser(null)
})

test(`batch selection accepts twenty items and releases excess handles`, async () => {
  const released: string[][] = []
  let nextId = 0
  const client = createEvidenceImportClient({
    select: async () => Array.from({ length: 25 }, (_, index) => ({ id: `file-${index}`, name: `${index}.mp4`, kind: `video`, size: 10, originalSha256: `a`.repeat(64) })),
    release: async (ids: string[]) => released.push(ids),
    create: async (input: object) => ({ ...draft(), ...input, id: ++nextId })
  } as never)
  client.syncUser(4)
  client.choosePlayer({ id: 12, playfabId: `ABCDEF12345678`, latestName: null } as never)
  await client.chooseFiles()
  assert.equal(get(client).rows.length, 20)
  assert.equal(released[0].length, 5)
  client.syncUser(null)
})

test(`a recovered permanent failure can reopen an editable draft with a new revision`, async () => {
  const client = createEvidenceImportClient({ job: async () => ({ id: 9, draftId: 1, state: `failed` }),
    get: async () => ({ ...draft(), revision: 3, submitJobId: 9 }),
    update: async (_id: number, revision: number) => ({ ...draft(), revision: revision + 1, submitJobId: null })
  } as never)
  client.syncUser(4)
  await client.editJob(9)
  assert.equal(get(client).rows[0].draft.revision, 4)
  assert.equal(get(client).rows[0].draft.submitJobId, null)
  client.syncUser(null)
})

function previewSetup(overrides: Partial<EvidenceImportPorts> = {}) {
  const state = { draft: draft(), job: { id: 12, draftId: 1, kind: `prepare`, state: `queued`, error: null } as EvidenceJob }
  const prepared: number[] = []
  const staged: number[] = []
  const client = createEvidenceImportClient({
    drafts: async () => ({ items: [], nextCursor: null }), jobs: async () => ({ items: [], nextCursor: null }),
    get: async () => ({ ...state.draft }), job: async () => ({ ...state.job }),
    prepare: async id => { prepared.push(id)
      return { ...state.job }
    },
    preview: async () => `spellbook://evidence-preview/${state.draft.sourceRevision}`,
    stage: async id => { staged.push(id)
      return { ...state.draft }
    },
    update: async (_id, revision, patch) => {
      state.draft = { ...state.draft, ...patch, revision: revision + 1, ...(patch.source ? {
        sourceRevision: state.draft.sourceRevision + 1, metadata: null, previewReady: false, sourceFingerprint: null, sourceState: `unresolved` as const
      } : {}) }
      return { ...state.draft }
    },
    inspect: async () => ({ ...state.job, kind: `inspect` }),
    select: async () => [{ id: `local`, name: `clip.mp4`, kind: `video`, size: 10, originalSha256: null }], release: async () => {},
    ...overrides
  } as EvidenceImportPorts)
  client.syncUser(4)
  client.resume(state.draft)
  return { state, prepared, staged, client }
}

test(`a ready URL prepares once and its job remains separate from a submission`, async () => {
  const { client, state, prepared } = previewSetup()
  await client.refresh()
  assert.deepEqual(prepared, [1])
  assert.equal(get(client).rows[0].sourceJob?.id, 12)
  assert.equal(get(client).rows[0].job, null)
  await client.refresh()
  assert.deepEqual(prepared, [1])
  state.job = { ...state.job, state: `completed` }
  state.draft = { ...state.draft, previewReady: true }
  await client.refresh()
  assert.equal(get(client).rows[0].previewUrl, `spellbook://evidence-preview/1`)
  assert.equal(get(client).rows[0].sourceJob?.state, `completed`)
  client.syncUser(null)
})

test(`a failed preview stays recoverable without repeatedly scheduling more jobs`, async () => {
  const { client, state, prepared } = previewSetup()
  await client.refresh()
  state.job = { ...state.job, state: `failed`, error: { code: `TEST_FAILURE`, message: `Fixture unavailable` } }
  state.draft = { ...state.draft, sourceState: `failed` }
  await client.refresh()
  assert.equal(get(client).rows[0].error, `Fixture unavailable`)
  await client.refresh()
  assert.deepEqual(prepared, [1])
  state.job = { ...state.job, id: 13, state: `queued`, error: null }
  await client.prepare(`draft-1`)
  assert.deepEqual(prepared, [1, 1])
  assert.equal(get(client).rows[0].error, null)
  assert.equal(get(client).rows[0].sourceJob?.id, 13)
  client.syncUser(null)
})

test(`a failed preview request does not become an automatic retry loop`, async () => {
  let requests = 0
  const { client } = previewSetup({ prepare: async () => { requests += 1
    throw new Error(`Fixture offline`)
  } })
  await client.refresh()
  await client.refresh()
  assert.equal(requests, 1)
  assert.ok(get(client).rows[0].error)
  client.syncUser(null)
})

test(`native local previews never stage automatically and explicit compatible preparation still works`, async () => {
  const { client, prepared, staged } = previewSetup()
  await client.chooseFile(`draft-1`)
  client.localDuration(`draft-1`, 8000)
  await client.refresh()
  assert.deepEqual(staged, [])
  assert.deepEqual(prepared, [])
  assert.equal(get(client).rows[0].previewUrl, `spellbook://evidence-source/local`)
  await client.prepare(`draft-1`)
  assert.deepEqual(staged, [1])
  assert.deepEqual(prepared, [1])
  assert.equal(get(client).rows[0].file?.id, `local`)
  client.syncUser(null)
})

test(`a source change discards a delayed preview job failure and allows the new source to prepare`, { timeout: 1500 }, async () => {
  const pending = Promise.withResolvers<EvidenceJob>()
  const entered = Promise.withResolvers<void>()
  const { client, state, prepared } = previewSetup({
    inspect: async () => ({ id: 13, draftId: 1, kind: `inspect`, state: `queued`, error: null } as EvidenceJob),
    job: async id => {
      if (id !== 12) return { id, draftId: 1, kind: `inspect`, state: `completed`, error: null } as EvidenceJob
      entered.resolve()
      return pending.promise
    }
  })
  await client.refresh()
  assert.equal(prepared.length, 1)
  const refreshing = client.refresh()
  await entered.promise
  await client.replaceLink(`draft-1`, `https://example.com/replacement`)
  pending.resolve({ ...state.job, state: `failed`, error: { code: `OLD_SOURCE`, message: `Old source failed` } })
  await refreshing
  assert.equal(get(client).rows[0].sourceJob?.kind, `inspect`)
  assert.equal(get(client).rows[0].sourceJob?.id, 13)
  assert.equal(get(client).rows[0].error, null)
  state.draft = { ...state.draft, sourceState: `ready`, metadata: draft().metadata, sourceFingerprint: `new` }
  state.job = { ...state.job, id: 14 }
  await client.refresh()
  assert.deepEqual(prepared, [1, 1])
  client.syncUser(null)
})

test(`an account change rejects a delayed preparation receipt`, { timeout: 1500 }, async () => {
  const pending = Promise.withResolvers<EvidenceJob>()
  const entered = Promise.withResolvers<void>()
  const { client, state } = previewSetup({ prepare: async () => { entered.resolve()
    return pending.promise
  } })
  const refreshing = client.refresh()
  await entered.promise
  client.syncUser(5)
  client.resume({ ...state.draft, id: 2 })
  pending.resolve(state.job)
  await refreshing
  assert.equal(get(client).rows[0].draft.id, 2)
  assert.equal(get(client).rows[0].sourceJob, null)
  assert.equal(get(client).rows[0].error, null)
  client.syncUser(null)
})

test(`a newer server source replaces stale local media while preserving pending details`, async () => {
  const released: string[] = []
  const { client, state } = previewSetup({ release: async ids => { released.push(...ids) } })
  await client.chooseFile(`draft-1`)
  client.localDuration(`draft-1`, 8000)
  client.edit(`draft-1`, { subtypes: [`not-listed`] })
  const sourceRevision = state.draft.sourceRevision + 1
  state.draft = { ...state.draft, revision: state.draft.revision + 1, sourceRevision,
    source: { kind: `url`, url: `https://example.com/another-client` }, sourceState: `ready`, sourceFingerprint: `new`,
    metadata: { ...draft().metadata!, durationMs: 40000 }, previewReady: false }
  await client.refresh()
  const row = get(client).rows[0]
  assert.equal(row.draft.sourceRevision, sourceRevision)
  assert.equal(row.file, null)
  assert.equal(row.durationMs, 40000)
  assert.equal(row.edit.clipConfirmed, false)
  assert.deepEqual(row.edit.subtypes, [`not-listed`])
  assert.equal(row.previewUrl, null)
  assert.deepEqual(released, [`local`])
  client.syncUser(null)
})

test(`staging a trimmed file publishes its bound confirmation before accepting the submission`, async () => {
  const bound = `b`.repeat(64)
  const fixture = previewSetup({ stage: async () => ({ ...fixture.state.draft, revision: fixture.state.draft.revision + 1,
    sourceState: `ready`, sourceFingerprint: bound, confirmedSourceFingerprint: bound, metadata: draft().metadata }),
    submit: async () => ({ id: 30, kind: `submit`, state: `queued` } as EvidenceJob) })
  await fixture.client.chooseFile(`draft-1`)
  fixture.client.localDuration(`draft-1`, 8000)
  fixture.client.edit(`draft-1`, { clip: { startMs: 1000, endMs: 3000 }, clipConfirmed: true, confirmedSourceFingerprint: null })
  const confirmations: boolean[] = []
  const stop = fixture.client.subscribe(state => { const row = state.rows[0]
    if (row?.staged && !row.job) confirmations.push(row.edit.clipConfirmed && row.edit.confirmedSourceFingerprint === bound)
  })
  await fixture.client.submit()
  assert.equal(get(fixture.client).rows[0].job?.id, 30)
  assert.equal(confirmations.length > 0, true)
  assert.equal(confirmations.every(Boolean), true)
  stop()
  fixture.client.syncUser(null)
})

test(`a shorter staged video keeps an unconfirmed valid range without creating a submission`, async () => {
  let submissions = 0
  const fixture = previewSetup({ stage: async () => ({ ...fixture.state.draft, revision: fixture.state.draft.revision + 1,
    sourceState: `ready`, sourceFingerprint: `b`.repeat(64), clipConfirmed: false, confirmedSourceFingerprint: null,
    metadata: { ...draft().metadata!, durationMs: 40000 } }),
    submit: async () => { submissions += 1
      return { id: 30, kind: `submit`, state: `queued` } as EvidenceJob
    } })
  await fixture.client.chooseFile(`draft-1`)
  fixture.client.localDuration(`draft-1`, 90000)
  fixture.client.edit(`draft-1`, { clip: { startMs: 50000, endMs: 70000 }, clipConfirmed: true, confirmedSourceFingerprint: null })
  await fixture.client.submit()
  const row = get(fixture.client).rows[0]
  assert.equal(submissions, 0)
  assert.equal(row.job, null)
  assert.equal(row.durationMs, 40000)
  assert.equal(row.edit.clipConfirmed, false)
  assert.deepEqual(row.edit.clip, { startMs: 20000, endMs: 40000 })
  fixture.client.syncUser(null)
})

test(`explicit preparation renews a failed media URL after the same source is prepared again`, async () => {
  let registrations = 0
  const { client, state } = previewSetup({ preview: async () => `spellbook://evidence-preview/registered-${++registrations}` })
  state.draft = { ...state.draft, previewReady: true }
  await client.refresh()
  assert.equal(get(client).rows[0].previewUrl, `spellbook://evidence-preview/registered-1`)
  await client.prepare(`draft-1`)
  assert.equal(get(client).rows[0].previewUrl, null)
  await client.refresh()
  assert.equal(registrations, 1)
  assert.equal(get(client).rows[0].previewUrl, null)
  state.job = { ...state.job, state: `completed` }
  await client.refresh()
  assert.equal(registrations, 2)
  assert.equal(get(client).rows[0].previewUrl, `spellbook://evidence-preview/registered-2`)
  client.syncUser(null)
})

test(`browser metadata cannot replace a known server duration`, () => {
  const { client } = previewSetup()
  client.localDuration(`draft-1`, 90000)
  assert.equal(get(client).rows[0].durationMs, 8000)
  client.syncUser(null)
})

test(`a delayed preview registration cannot restore media from before an explicit retry`, { timeout: 1500 }, async () => {
  const pending = Promise.withResolvers<string>()
  const entered = Promise.withResolvers<void>()
  let registrations = 0
  const { client, state } = previewSetup({ preview: async () => {
    registrations += 1
    if (registrations === 2) { entered.resolve()
      return pending.promise
    }
    return `spellbook://evidence-preview/registered-${registrations}`
  } })
  state.draft = { ...state.draft, previewReady: true }
  await client.refresh()
  state.job = { ...state.job, state: `completed` }
  await client.prepare(`draft-1`)
  const refreshing = client.refresh()
  await entered.promise
  state.job = { ...state.job, id: 13, state: `queued` }
  await client.prepare(`draft-1`)
  pending.resolve(`spellbook://evidence-preview/registered-2`)
  await refreshing
  assert.equal(get(client).rows[0].sourceJob?.id, 13)
  assert.equal(get(client).rows[0].previewUrl, null)
  state.job = { ...state.job, state: `completed` }
  await client.refresh()
  assert.equal(get(client).rows[0].previewUrl, `spellbook://evidence-preview/registered-3`)
  client.syncUser(null)
})

for (const action of [`retry`, `cancel`] as const) {
  test(`a delayed ${action} error cannot reach another signed-in account`, async () => {
    const pending = Promise.withResolvers<EvidenceJob>()
    const { client } = previewSetup({ [action]: async () => pending.promise })
    const acting = client.jobAction(12, action)
    client.syncUser(5)
    pending.reject(new Error(`First account request failed`))
    await acting
    assert.equal(get(client).userId, 5)
    assert.equal(get(client).error, null)
    assert.deepEqual(get(client).rows, [])
    client.syncUser(null)
  })
}

test(`a job action failure still reports to the account that requested it`, async () => {
  const { client } = previewSetup({ retry: async () => { throw new Error(`Current account request failed`) } })
  await client.jobAction(12, `retry`)
  assert.ok(get(client).error)
  client.syncUser(null)
})

test(`opening an unfinished saved URL rejoins inspection and then prepares its preview`, async () => {
  let saved = { ...draft(), sourceState: `inspecting`, metadata: null, sourceFingerprint: null } as EvidenceDraft
  let inspection = { id: 10, draftId: 1, kind: `inspect`, state: `queued`, error: null } as EvidenceJob
  const preparation = { id: 11, draftId: 1, kind: `prepare`, state: `queued`, error: null } as EvidenceJob
  let inspections = 0
  let preparations = 0
  const client = createEvidenceImportClient({
    drafts: async () => ({ items: [], nextCursor: null }), jobs: async () => ({ items: [], nextCursor: null }),
    get: async () => saved, job: async (id: number) => id === inspection.id ? { ...inspection } : preparation,
    inspect: async () => { inspections += 1
      return { ...inspection }
    },
    prepare: async () => { preparations += 1
      return preparation
    }
  } as never)
  client.syncUser(4)
  assert.equal(await client.openDraft(saved), true)
  assert.equal(inspections, 1)
  assert.equal(get(client).rows[0].sourceJob?.kind, `inspect`)
  inspection = { ...inspection, state: `completed` }
  saved = { ...saved, sourceState: `ready`, metadata: draft().metadata, sourceFingerprint: `fp` }
  await client.refresh()
  assert.equal(preparations, 1)
  assert.equal(get(client).rows[0].sourceJob?.kind, `prepare`)
  client.syncUser(null)
})

test(`an inspection failure can retry the saved URL without replacing its link`, async () => {
  const saved = { ...draft(), sourceState: `inspecting`, metadata: null } as EvidenceDraft
  let inspection = { id: 10, draftId: 1, kind: `inspect`, state: `queued`, error: null } as EvidenceJob
  let inspections = 0
  const client = createEvidenceImportClient({
    drafts: async () => ({ items: [], nextCursor: null }), jobs: async () => ({ items: [], nextCursor: null }), get: async () => saved,
    job: async () => ({ ...inspection }), inspect: async () => { inspections += 1
      return { ...inspection }
    }
  } as never)
  client.syncUser(4)
  await client.openDraft(saved)
  inspection = { ...inspection, state: `failed`, error: { code: `TEST_INSPECTION`, message: `Fixture inspection failed` } }
  await client.refresh()
  assert.equal(get(client).rows[0].error, `Fixture inspection failed`)
  inspection = { ...inspection, id: 11, state: `queued`, error: null }
  await client.retrySource(`draft-1`)
  assert.equal(inspections, 2)
  assert.equal(get(client).rows[0].draft.sourceRevision, 1)
  assert.deepEqual(get(client).rows[0].draft.source, { kind: `url`, url: `https://example.com/clip` })
  assert.equal(get(client).rows[0].sourceJob?.id, 11)
  assert.equal(get(client).rows[0].error, null)
  client.syncUser(null)
})

test(`an account change discards a delayed saved-source inspection`, { timeout: 1500 }, async () => {
  const pending = Promise.withResolvers<EvidenceJob>()
  const entered = Promise.withResolvers<void>()
  const client = createEvidenceImportClient({ inspect: async () => { entered.resolve()
    return pending.promise
  } } as never)
  client.syncUser(4)
  const opening = client.openDraft({ ...draft(), sourceState: `inspecting`, metadata: null })
  await entered.promise
  client.syncUser(5)
  pending.resolve({ id: 10, kind: `inspect`, state: `queued` } as EvidenceJob)
  await opening
  assert.deepEqual(get(client).rows, [])
  assert.equal(get(client).error, null)
  client.syncUser(null)
})

test(`reopening a known permanent source failure does not repeat its download`, async () => {
  let inspections = 0
  const { client, state } = previewSetup({ inspect: async () => { inspections += 1
    return { id: 20, kind: `inspect`, state: `queued` } as EvidenceJob
  } })
  state.draft = { ...state.draft, sourceState: `failed` }
  state.job = { ...state.job, state: `failed`, canRetry: false,
    error: { code: `EVIDENCE_TOO_LARGE`, message: `Fixture exceeds the source limit` } }
  await client.prepare(`draft-1`)
  await client.refresh()
  await client.openDraft(state.draft)
  assert.equal(inspections, 0)
  assert.equal(get(client).rows[0].error, `Fixture exceeds the source limit`)
  assert.equal(get(client).rows[0].sourceJob?.error?.code, `EVIDENCE_TOO_LARGE`)
  client.syncUser(null)
})

test(`a persisted permanent failure is restored without inspecting or downloading again`, async () => {
  let inspections = 0
  let preparations = 0
  const saved = { ...draft(), sourceState: `failed`, sourceJobId: 31 } as EvidenceDraft
  const failed = { id: 31, draftId: 1, kind: `prepare`, state: `failed`, canRetry: false,
    error: { code: `EVIDENCE_TOO_LARGE`, message: `Fixture exceeds the source limit` } } as EvidenceJob
  const client = createEvidenceImportClient({ get: async () => saved, job: async () => failed,
    inspect: async () => { inspections += 1
      return { id: 32, kind: `inspect`, state: `queued` } as EvidenceJob
    }, prepare: async () => { preparations += 1
      return failed
    }
  } as never)
  client.syncUser(4)
  await client.openDraft(saved)
  assert.equal(inspections, 0)
  assert.equal(preparations, 0)
  assert.equal(get(client).rows[0].sourceJob?.id, 31)
  assert.equal(get(client).rows[0].error, `Fixture exceeds the source limit`)
  client.syncUser(null)
})

test(`a preparation started by the worker replaces its completed inspection result`, async () => {
  const inspection = { id: 10, draftId: 1, kind: `inspect`, state: `completed`, canRetry: false, error: null } as EvidenceJob
  const failed = { id: 11, draftId: 1, kind: `prepare`, state: `failed`, canRetry: false,
    error: { code: `EVIDENCE_TOO_LARGE`, message: `Worker source exceeds the limit` } } as EvidenceJob
  let saved = { ...draft(), metadata: { ...draft().metadata!, durationMs: null }, sourceJobId: 10 } as EvidenceDraft
  let preparations = 0
  const client = createEvidenceImportClient({
    drafts: async () => ({ items: [], nextCursor: null }), jobs: async () => ({ items: [], nextCursor: null }), get: async () => saved,
    job: async (id: number) => id === 10 ? inspection : failed,
    prepare: async () => { preparations += 1
      return failed
    }
  } as never)
  client.syncUser(4)
  await client.openDraft(saved)
  saved = { ...saved, sourceState: `failed`, sourceJobId: 11 }
  await client.refresh()
  assert.equal(get(client).rows[0].sourceJob?.id, 11)
  assert.equal(get(client).rows[0].error, `Worker source exceeds the limit`)
  assert.equal(preparations, 0)
  client.syncUser(null)
})

test(`adopting a newer source attempt clears the previous attempt's error`, async () => {
  const newer = { id: 13, draftId: 1, kind: `prepare`, state: `queued`, error: null } as EvidenceJob
  const fixture = previewSetup({ job: async (id: number) => id === 13 ? newer : { ...fixture.state.job } })
  await fixture.client.refresh()
  fixture.state.job = { ...fixture.state.job, state: `failed`, error: { code: `TEST_OLD`, message: `Old attempt failed` } }
  await fixture.client.refresh()
  assert.equal(get(fixture.client).rows[0].error, `Old attempt failed`)
  fixture.state.draft = { ...fixture.state.draft, sourceJobId: 13 }
  await fixture.client.refresh()
  assert.equal(get(fixture.client).rows[0].sourceJob?.id, 13)
  assert.equal(get(fixture.client).rows[0].error, null)
  fixture.client.syncUser(null)
})
