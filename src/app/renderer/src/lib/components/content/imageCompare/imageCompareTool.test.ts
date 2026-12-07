import assert from 'node:assert/strict'
import test from 'node:test'
import type { BlockToolConstructorOptions } from '@bloklabs/core'
import { ImageCompareTool } from './imageCompareTool'

function fixture(data: unknown = {}, readOnly = false) {
  const requests: ReturnType<typeof Promise.withResolvers<{ url: string }>>[] = []
  let changes = 0
  const tool = new ImageCompareTool({ data, readOnly, api: { uploader: { uploadByFile: async () => {
    const request = Promise.withResolvers<{ url: string }>()
    requests.push(request)
    return await request.promise
  } } }, block: { dispatchChange: () => changes++ } } as unknown as BlockToolConstructorOptions)
  return { tool, requests, changes: () => changes }
}
const file = new File([`fixture`], `comparison.png`, { type: `image/png` })

test(`a save during upload waits for both sides and returns only settled image data`, async () => {
  const { tool, requests, changes } = fixture()
  const before = tool.uploadImage(`before`, file)
  const after = tool.uploadImage(`after`, file)
  let saved = false
  const saving = tool.save().then(data => { saved = true
    return data })
  await Promise.resolve()
  assert.equal(saved, false)
  requests[1].resolve({ url: `blob:after` })
  requests[0].resolve({ url: `blob:before` })
  await Promise.all([before, after])
  const data = await saving
  assert.equal(data.before.url, `blob:before`)
  assert.equal(data.after.url, `blob:after`)
  assert.equal(changes(), 2)
})

test(`a failed replacement keeps the previously saved image and remains saveable`, async () => {
  const { tool, requests, changes } = fixture({ before: { url: `original` } })
  const replacing = tool.uploadImage(`before`, file)
  requests[0].reject(new Error(`Upload failed`))
  await replacing
  assert.equal((await tool.save()).before.url, `original`)
  assert.equal(changes(), 0)
})

test(`an older upload cannot replace the newer choice`, async () => {
  const { tool, requests } = fixture()
  const old = tool.uploadImage(`before`, file)
  const latest = tool.uploadImage(`before`, file)
  requests[1].resolve({ url: `latest` })
  await latest
  requests[0].resolve({ url: `old` })
  await old
  assert.equal((await tool.save()).before.url, `latest`)
})

for (const action of [`remove`, `removed`, `destroy`, `swap`] as const) test(`late uploads are ignored after ${action}`, async () => {
  const { tool, requests } = fixture({ after: { url: `existing` } })
  const pending = tool.uploadImage(`before`, file)
  if (action === `remove`) tool.removeImage(`before`)
  else if (action === `swap`) tool.swapSides()
  else tool[action]()
  const expected = await tool.save()
  requests[0].resolve({ url: `late` })
  await pending
  assert.deepEqual(await tool.save(), expected)
})

test(`saving keeps the current divider while committing sends one native change`, async () => {
  const { tool, changes } = fixture()
  for (const position of [10, 20, 0]) tool.setPosition(position)
  assert.equal((await tool.save()).position, 0)
  assert.equal(changes(), 0)
  tool.setPosition(0, true)
  assert.equal(changes(), 1)
})

test(`swap is one change and a returned save cannot mutate the tool`, async () => {
  const { tool, changes } = fixture({ before: { url: `a`, label: `A`, alt: `Original` }, after: { url: `b`, label: `B`, alt: `Updated` }, position: 17 })
  tool.swapSides()
  const data = await tool.save()
  assert.equal(data.before.url, `b`)
  assert.equal(data.after.alt, `Original`)
  assert.equal(data.position, 17)
  assert.equal(changes(), 1)
  data.before.url = `mutated`
  assert.equal((await tool.save()).before.url, `b`)
})

test(`validation retains partial authored blocks but omits the untouched placeholder`, async () => {
  const { tool } = fixture()
  assert.equal(tool.validate(await tool.save()), false)
  for (const data of [{ before: { label: `` } }, { after: { alt: `Keep this` } }, { caption: `Saved caption` }, { position: 0 }]) {
    const partial = fixture(data).tool
    assert.equal(partial.validate(await partial.save()), true)
  }
})

test(`read-only tools ignore authoring actions and make no uploads`, async () => {
  const { tool, requests, changes } = fixture({ position: 25, before: { url: `old` } }, true)
  const original = await tool.save()
  await tool.uploadImage(`before`, file)
  tool.removeImage(`before`)
  tool.swapSides()
  tool.setPosition(90, true)
  assert.deepEqual(await tool.save(), original)
  assert.equal(requests.length, 0)
  assert.equal(changes(), 0)
})
