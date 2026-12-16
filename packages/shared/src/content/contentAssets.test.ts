import assert from 'node:assert/strict'
import test from 'node:test'
import { contentAssetIds, remapContentAssets } from './contentAssets.js'
import type { ContentArticleContent } from './contentArticles.js'

test(`remaps all nested references once without touching the import source or plain text`, () => {
  const article: ContentArticleContent = { kind: `news`, title: ``, summary: ``, slug: ``, coverAssetId: `one`, coverAlt: ``, coverPosition: 50,
    body: { blocks: [{ type: `imageCompare`, data: { before: { url: `spellbook-asset:one` }, after: { url: `spellbook-asset:two` }, caption: `spellbook-asset:one` } }] },
    releaseDetails: null, discordTeaser: { coverMode: `custom`, coverAssetId: `three`, summaryOverride: null } }
  assert.deepEqual(contentAssetIds(article).sort(), [`one`, `three`, `two`])
  const copy = remapContentAssets(article, new Map([[`one`, `first`], [`two`, `second`], [`three`, `third`]]))
  assert.deepEqual(contentAssetIds(copy).sort(), [`first`, `second`, `third`])
  assert.equal(copy.body.blocks[0].data.caption, `spellbook-asset:one`)
  assert.equal(article.coverAssetId, `one`)
  assert.throws(() => remapContentAssets(article, new Map()))
})

