import assert from 'node:assert/strict'
import test from 'node:test'
import { createContentDraft } from './contentTemplates'
import { createContentPreview } from './contentPreviewModel'
import { spellbookDownloadUrl } from '@spellbook/shared/appLinks'

const assets = { hydrate: async (body: ReturnType<typeof createContentDraft>[`body`]) => body, resolve: async (id: string) => `blob:${id}`, ownsUrl: (url: string) => url === `blob:owned-image` }

test(`comparison previews retain both safe images, authored text, endpoint and child content`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [
    { id: `compare`, type: `imageCompare`, data: { before: { url: `blob:owned-image`, alt: `Old view`, label: `Then` }, after: { url: `https://example.com/after.png`, alt: `New view`, label: `Now` }, caption: `Same place`, position: 0 }, content: [`child`] },
    { id: `child`, type: `paragraph`, parent: `compare`, data: { text: `Preserve this imported child` } }
  ] }
  const original = structuredClone(draft)
  const preview = await createContentPreview(draft, assets)
  for (const value of [`blob:owned-image`, `https://example.com/after.png`, `Old view`, `New view`, `Then`, `Now`, `Same place`, `Preserve this imported child`]) assert.ok(preview.website.bodyHtml.includes(value), value)
  assert.ok(preview.website.bodyHtml.includes(`data-position="0"`))
  assert.deepEqual(draft, original)
})

test(`comparison output escapes author text and rejects executable or unowned image URLs`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [{ type: `imageCompare`, data: { before: { url: `javascript:alert(1)`, alt: `<svg onload=alert(1)>`, label: `<script>alert(2)</script>` }, after: { url: `blob:unknown-image`, alt: `Alt`, label: `` }, caption: `<img src=x onerror=alert(3)>`, position: 100 } }] }
  const preview = await createContentPreview(draft, assets)
  for (const rejected of [`javascript:`, `blob:unknown-image`, `<script>`, `<svg`, `<img src=x`]) assert.equal(preview.website.bodyHtml.includes(rejected), false)
  assert.ok(preview.website.bodyHtml.includes(`&lt;img src=x`))
  assert.ok(preview.website.bodyHtml.includes(`data-position="100"`))
})

test(`a partial comparison preview retains the available image and caption`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [{ type: `imageCompare`, data: { after: { url: `https://example.com/one.png`, alt: `Only image` }, caption: `Still writing` } }] }
  const preview = await createContentPreview(draft, assets)
  for (const value of [`https://example.com/one.png`, `Only image`, `Still writing`]) assert.ok(preview.website.bodyHtml.includes(value))
})
test(`website retains the article while Discord inherits only the short summary and cover`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.title = `My title`
  draft.summary = `A short sample`
  draft.coverAssetId = `cover`
  draft.body = { blocks: [{ type: `paragraph`, data: { text: `Full article content chosen by the author` } }] }
  const preview = await createContentPreview(draft, assets)
  assert.ok(preview.website.bodyHtml.includes(`Full article content chosen by the author`))
  assert.equal(preview.discord.summary, `A short sample`)
  assert.equal(preview.discord.imageUrl, `blob:cover`)
  assert.equal(preview.discord.linkEnabled, false)
})

test(`teaser overrides, no-cover and reset derive from the same document`, async () => {
  const draft = createContentDraft(`release`, 7)
  draft.summary = `Article summary`
  draft.discordTeaser = { summaryOverride: `Custom **Markdown**`, coverMode: `none`, coverAssetId: null }
  let preview = await createContentPreview(draft, assets)
  assert.equal(preview.discord.summary, `Custom **Markdown**`)
  assert.equal(preview.discord.imageUrl, null)
  draft.discordTeaser = { summaryOverride: null, coverMode: `custom`, coverAssetId: `special` }
  preview = await createContentPreview(draft, assets)
  assert.equal(preview.discord.summary, `Article summary`)
  assert.equal(preview.discord.imageUrl, `blob:special`)
})

test(`article rendering removes executable link protocols and retains ordinary text`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [{ type: `paragraph`, data: { text: `<a href="javascript:alert(1)">Author text</a><script>alert(2)</script>` } }] }
  const preview = await createContentPreview(draft, assets)
  assert.ok(preview.website.bodyHtml.includes(`Author text`))
  assert.equal(preview.website.bodyHtml.includes(`javascript:`), false)
  assert.equal(preview.website.bodyHtml.includes(`<script`), false)
})

test(`website preview preserves only session-owned inline image sources`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [
    { type: `image`, data: { url: `blob:owned-image`, caption: `Author's image` } },
    { type: `image`, data: { url: `blob:unknown-image` } }
  ] }
  const preview = await createContentPreview(draft, assets)
  assert.ok(preview.website.bodyHtml.includes(`src="blob:owned-image"`))
  assert.equal(preview.website.bodyHtml.includes(`blob:unknown-image`), false)
})

test(`release previews use the latest download independently of the article version or release date`, async () => {
  const draft = createContentDraft(`release`, 7)
  const originalBody = structuredClone(draft.body)
  for (const details of [
    { version: `1.0.0`, estimateType: `tba` as const, estimate: ``, releasedOn: `2025-01-01` },
    { version: `9.0.0`, estimateType: `month` as const, estimate: `2027-01`, releasedOn: `` },
    null
  ]) {
    draft.releaseDetails = details
    const preview = await createContentPreview(draft, assets)
    assert.equal(preview.website.downloadUrl, spellbookDownloadUrl)
    assert.deepEqual(draft.body, originalBody)
  }
})

test(`news previews have no automatic download action`, async () => {
  const preview = await createContentPreview(createContentDraft(`news`, 7), assets)
  assert.equal(preview.website.downloadUrl, null)
})

test(`new content tools retain author data in previews without executing code or embedding unrecognized sources`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [
    { id: `details`, type: `toggle`, data: { text: `More details` }, content: [`nested`] },
    { id: `nested`, type: `paragraph`, parent: `details`, data: { text: `Details inside the section` } },
    { type: `code`, data: { code: `<script>window.example=true</script>`, language: `javascript`, filename: `example.js` } },
    { type: `bookmark`, data: { url: `https://chivalry2.dev/`, title: `<img onerror=alert(1)>`, description: `The complete announcement`, domain: `chivalry2.dev`, image: `http://127.0.0.1/private-image` } },
    { type: `embed`, data: { service: `youtube`, source: `https://malicious.example/`, embed: `https://malicious.example/frame` } }
  ] }
  const before = structuredClone(draft.body)
  const preview = await createContentPreview(draft, assets)
  for (const text of [`More details`, `Details inside the section`, `example.js`, `The complete announcement`, `https://chivalry2.dev/`]) assert.ok(preview.website.bodyHtml.includes(text))
  assert.equal(preview.website.bodyHtml.includes(`<script>`), false)
  assert.equal(preview.website.bodyHtml.includes(`<img onerror`), false)
  assert.equal(preview.website.bodyHtml.includes(`malicious.example`), false)
  assert.equal(preview.website.bodyHtml.includes(`127.0.0.1/private-image`), false)
  assert.deepEqual(draft.body, before)
})

test(`hidden video captions stay hidden in the article preview`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [{ type: `embed`, data: { service: `youtube`, source: `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, embed: `https://www.youtube.com/embed/aqz-KE-bpKQ`, caption: `Saved but hidden caption`, captionVisible: false } }] }
  const preview = await createContentPreview(draft, assets)
  assert.equal(preview.website.bodyHtml.includes(`Saved but hidden caption`), false)
})

test(`media previews retain authored child blocks beneath images and videos`, async () => {
  const draft = createContentDraft(`news`, 7)
  draft.body = { blocks: [
    { id: `video`, type: `embed`, data: { service: `youtube`, source: `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, embed: `https://www.youtube.com/embed/aqz-KE-bpKQ` }, content: [`video-note`] },
    { id: `video-note`, parent: `video`, type: `paragraph`, data: { text: `A note beneath the video` } },
    { id: `image`, type: `image`, data: { url: `https://example.org/image.png` }, content: [`image-note`] },
    { id: `image-note`, parent: `image`, type: `paragraph`, data: { text: `A note beneath the image` } }
  ] }
  const preview = await createContentPreview(draft, assets)
  for (const text of [`A note beneath the video`, `A note beneath the image`]) assert.ok(preview.website.bodyHtml.includes(text))
})
