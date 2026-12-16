import assert from 'node:assert/strict'
import test from 'node:test'
import { parseContentShareInput } from './contentSharing'

const article = { kind: `news`, title: `Hello`, summary: `Sample`, body: { blocks: [{ id: `paragraph`, type: `paragraph`, data: { text: `Article` } }] }, coverAssetId: null, coverAlt: ``, coverPosition: 25, discordTeaser: { summaryOverride: null, coverMode: `none`, coverAssetId: null } }
test(`shared snapshots preserve the document and crop while excluding editor ownership`, () => {
  const payload = parseContentShareInput({ article: { ...article, accountId: 7, revision: 99 }, assets: [] })
  assert.equal(payload.article.coverPosition, 25)
  assert.deepEqual(payload.article.body, article.body)
  assert.equal(`accountId` in payload.article, false)
})

test(`snapshot validation rejects missing assets, unsupported images and oversized documents`, () => {
  assert.throws(() => parseContentShareInput({ article: { ...article, coverAssetId: `missing` }, assets: [] }))
  assert.throws(() => parseContentShareInput({ article, assets: [{ id: `x`, mimeType: `image/svg+xml`, base64: `PHN2Zz4=` }] }))
  assert.throws(() => parseContentShareInput({ article: { ...article, body: { blocks: [], extra: `a`.repeat(2 * 1024 * 1024) } }, assets: [] }))
})

test(`sharing excludes unsubmitted link fields without changing the author's draft or current card`, () => {
  const body = { blocks: [
    { id: `card`, type: `bookmark`, data: { url: `https://example.com/article`, title: `Current article`, editUrl: `https://private.example/unsubmitted`, inputUrl: `https://private.example/rejected` } },
    { id: `unfinished`, type: `bookmark`, data: { url: ``, inputUrl: `private notes for later` } }
  ] }
  const original = structuredClone(body)
  const snapshot = parseContentShareInput({ article: { ...article, body }, assets: [] })
  assert.deepEqual(snapshot.article.body.blocks.map(block => block.data), [
    { url: `https://example.com/article`, title: `Current article` }, { url: `` }
  ])
  assert.deepEqual(body, original)
})
