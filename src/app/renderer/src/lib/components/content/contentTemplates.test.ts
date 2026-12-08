import assert from 'node:assert/strict'
import test from 'node:test'
import { createContentDraft } from './contentTemplates'

test(`drafts retain their account and content kind without sharing mutable bodies`, () => {
  const a = createContentDraft(`release`, 7, { id: `a`, now: `2026-11-22T10:00:00.000Z` })
  const b = createContentDraft(`release`, 8, { id: `b` })
  assert.equal(a.accountId, 7)
  assert.equal(a.kind, `release`)
  assert.equal(a.revision, 0)
  a.body.blocks.push({ type: `paragraph`, data: { text: `My private draft` } })
  assert.equal(b.body.blocks.some(block => block.data.text === `My private draft`), false)
  const news = createContentDraft(`news`, 7)
  assert.equal(news.releaseDetails, null)
  assert.equal(news.deletedAt, null)
})
