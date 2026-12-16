import assert from 'node:assert/strict'
import test from 'node:test'
import { getSharedContent } from './contentShareApi'

test(`opening a share awaits the authenticated response before validating the article`, async context => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, `window`)
  const payload = { article: { kind: `news`, title: `Recipient article`, summary: `Summary`, body: { blocks: [] }, coverAssetId: null, coverAlt: ``, coverPosition: 50,
    discordTeaser: { summaryOverride: null, coverMode: `none`, coverAssetId: null } }, assets: [] }
  Object.defineProperty(globalThis, `window`, { configurable: true, value: { chivServer: { content: { open: async () => ({ ok: true, data: { ok: true, data: payload } }) } } } })
  context.after(() => { if (previous) Object.defineProperty(globalThis, `window`, previous)
    else Reflect.deleteProperty(globalThis, `window`) })
  assert.deepEqual(await getSharedContent(`a`.repeat(64)), payload)
})
