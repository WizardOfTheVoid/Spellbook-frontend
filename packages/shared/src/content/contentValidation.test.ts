import assert from 'node:assert/strict'
import test from 'node:test'
import { parseContentDraft, parseContentPublication } from './contentValidation.js'
import { publishedContentAssetIds } from './contentAssets.js'
import { blocksToHtml } from '@bloklabs/core/view'

const draft = {
  kind: `release`, title: ``, summary: ``, slug: ``, coverAssetId: null, coverAlt: ``, coverPosition: 66,
  releaseDetails: { version: `2.7.1`, estimateType: `quarter`, estimate: `Q2`, releasedOn: `2026-01-01` },
  discordTeaser: { summaryOverride: null, coverMode: `article`, coverAssetId: null }, body: { blocks: [] }
}
const approved = { ...draft, title: `Release`, slug: `release`, summary: `Preview`,
  body: { blocks: [{ type: `paragraph`, data: { text: `New <b>tools</b>` } }] } }

test(`incomplete drafts preserve release fields and ignore caller identity`, () => {
  assert.deepEqual(parseContentDraft({ ...draft, createdBy: 77 }), draft)
  assert.throws(() => parseContentPublication(draft))
  assert.deepEqual(parseContentPublication(approved), approved)
})
test(`publication accepts each configured block and both images, rejects partial comparisons`, () => {
  const blocks = [`header`, `list`, `quote`, `table`, `callout`, `divider`, `column_list`, `column`, `toggle`, `code`]
    .map(type => ({ type, data: {} }))
  const compare = { type: `imageCompare`, data: { before: { url: `spellbook-asset:first` }, after: { url: `spellbook-asset:last` } } }
  const body = { blocks: [...approved.body.blocks, ...blocks, compare, {type: `image`, data: { url: `spellbook-asset:first` }},
    {type: `bookmark`, data: { url: `https://example.org` }}, {type: `embed`, data: { service: `youtube`, source: `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, embed: `https://www.youtube.com/embed/aqz-KE-bpKQ` }}] }
  assert.deepEqual(parseContentPublication({ ...approved, body }).body, body)
  compare.data.after.url = ``
  assert.doesNotThrow(() => parseContentDraft({ ...approved, body }))
  assert.throws(() => parseContentPublication({ ...approved, body }))
})
test(`validates structures, hierarchy, media schemes and safe inline markup before approval`, () => {
  for (const blocks of [null, [{ type: `foreign`, data: {} }], [{ type: `paragraph`, data: 2 }],
    [{ id: `p`, type: `toggle`, parent: `p`, content: [`p`], data: {} }]]) {
    assert.throws(() => parseContentDraft({ ...approved, body: { blocks } }))
  }
  for (const block of [{ type: `paragraph`, data: { text: `<a href="javascript:1">open</a>` } },
    { type: `paragraph`, data: { text: `<em onclick="bad()">here</em>` } },
    { type: `image`, data: { url: `blob:image` } }, { type: `bookmark`, data: { url: `data:text/html,bad` } }]) {
    assert.throws(() => parseContentPublication({ ...approved, body: { blocks: [block] } }))
  }
  assert.doesNotThrow(() => parseContentPublication({ ...approved, body: { blocks: [{ type: `code`, data: { code: `const tag = "<hello>"` } }] } }))
  assert.throws(() => parseContentPublication({ ...approved, slug: `../test` }))
  assert.throws(() => parseContentPublication({ ...approved, body: { blocks: [{ type: `paragraph`, data: { text: `<b> &nbsp;</b>` } }] } }))
})

test(`preserves editor formatting, marker colors and literal comparison labels and captions`, () => {
  const body = { blocks: [
    { type: `paragraph`, data: { text: `<strong>Bold</strong> <em>italic</em> <u>underlined</u> <code>code</code>
      <mark style="color: rgb(120, 119, 116); background-color: transparent;">marker</mark>
      <mark style="background-color: var(--blok-color-yellow-bg)">yellow</mark>
      <a rel="nofollow" target="_blank" href="https://example.org/a?x=1&amp;y=2">website</a>` } },
    { type: `imageCompare`, data: { before: { url: `spellbook-asset:first`, label: `<b>Earlier & original</b>` },
      after: { url: `spellbook-asset:last` }, caption: `Type <page> here` } }
  ] }
  assert.deepEqual(parseContentPublication({ ...approved, body }).body, body)
})

test(`legacy table text is validated and nested cell references belong to their table`, () => {
  const table = (content: unknown) => ({ ...approved, body: { blocks: [{ type: `table`, data: { content } }] } })
  assert.doesNotThrow(() => parseContentPublication(table([[`<strong>Only cell</strong>`]])))
  assert.throws(() => parseContentPublication(table([[`<em onclick="bad()">bad</em>`]])))
  for (const content of [{}, [3], [[{ blocks: [`missing`] }]]]) assert.throws(() => parseContentDraft(table(content)))
})

test(`reads old optional cover and release settings while malformed settings still fail`, () => {
  assert.equal(parseContentDraft({ ...draft, coverPosition: undefined, releaseDetails: undefined }).coverPosition, 50)
  assert.equal(parseContentDraft({ ...draft, releaseDetails: null }).releaseDetails, null)
  assert.throws(() => parseContentDraft({ ...draft, releaseDetails: `invalid` }))
})

test(`approves embedded media only when the saved frame matches Blok's provider`, () => {
  const body = { blocks: [{ type: `embed`, data: { service: `youtube`, source: `https://youtu.be/aqz-KE-bpKQ`, embed: `https://example.org/frame` } }] }
  assert.doesNotThrow(() => parseContentDraft({ ...draft, body }))
  assert.throws(() => parseContentPublication({ ...approved, body }))
})

test(`a table grants media visibility only to its actual cell blocks`, () => {
  const body = { blocks: [
    { id: `table`, type: `table`, data: { content: [[{ blocks: [`cell`] }]] }, content: [`cell`, `unused`] },
    { id: `cell`, type: `image`, parent: `table`, data: { url: `spellbook-asset:shown` } },
    { id: `unused`, type: `image`, parent: `table`, data: { url: `spellbook-asset:hidden` } }
  ] }
  const saved = parseContentDraft({ ...approved, body })
  const rendered = blocksToHtml(saved.body, { transformUrl: url => url.replace(`spellbook-asset:`, `https://assets.example/`) })
  assert.ok(rendered.includes(`https://assets.example/shown`))
  assert.ok(!rendered.includes(`https://assets.example/hidden`))
  assert.deepEqual([...publishedContentAssetIds(saved)], [`shown`])
  assert.throws(() => parseContentPublication(saved))
})

test(`ignored block metadata and children of a bookmark cannot supply the published body`, () => {
  for (const type of [`divider`, `table`, `column`, `column_list`, `callout`, `code`]) {
    const body = { blocks: [{ type, data: { text: `Ignored words`, metadata: { text: `More ignored words` } } }] }
    assert.throws(() => parseContentPublication({ ...approved, body }))
  }
  const body = { blocks: [
    { id: `link`, type: `bookmark`, data: { url: `https://example.org` }, content: [`hidden`] },
    { id: `hidden`, parent: `link`, type: `image`, data: { url: `spellbook-asset:hidden` } }
  ] }
  assert.deepEqual([...publishedContentAssetIds(parseContentDraft({ ...approved, body }))], [])
  assert.throws(() => parseContentPublication({ ...approved, body }))
})

test(`approval and media use the same source as the Blok image renderer`, () => {
  const image = (data: Record<string, unknown>) => ({ ...approved, body: { blocks: [{ type: `image`, data }] } })
  const conflicting = image({ url: `spellbook-asset:fallback`, file: { url: `spellbook-asset:actual` } })
  assert.ok(blocksToHtml(image({ url: `https://example.org/fallback`, file: { url: `https://example.org/actual` } }).body).includes(`https://example.org/actual`))
  assert.deepEqual([...publishedContentAssetIds(parseContentDraft(conflicting))], [`actual`])
  assert.throws(() => parseContentPublication(conflicting))
  assert.throws(() => parseContentPublication(image({ url: `spellbook-asset:fallback`, file: { url: `https://example.org/photo.png` } })))
  assert.doesNotThrow(() => parseContentPublication(image({ file: { url: `spellbook-asset:actual` } })))
})

test(`accepts Blok navigation links and rich text segments without accepting executable links`, () => {
  for (const href of [`/guide/`, `#guide`, `mailto:help@example.org`, `https://example.org:8443/page`]) {
    const html = { blocks: [{ type: `paragraph`, data: { text: `<a href="${href}">Open</a>` } }] }
    const rich = { blocks: [{ type: `paragraph`, data: { text: [{ text: `Open`, marks: { bold: true, link: { href } } }] } }] }
    assert.deepEqual(parseContentPublication({ ...approved, body: html }).body, html)
    assert.deepEqual(parseContentPublication({ ...approved, body: rich }).body, rich)
  }
  for (const value of [[{ text: `Open`, marks: { link: { href: `javascript:1` } } }],
    [{ embed: { html: `<img src='https://example.org/x'>` } }], [{ unrelated: `ignored` }]]) {
    assert.throws(() => parseContentPublication({ ...approved, body: { blocks: [{ type: `paragraph`, data: { text: value } }] } }))
  }
})

test(`media grants follow Blok's repaired table spans and legacy bookmark children`, () => {
  const image = { id: `hidden`, type: `image`, data: { url: `spellbook-asset:hidden` } }
  const table = { id: `table`, type: `table`, content: [`cell`, `hidden`], data: { content: [[
    { blocks: [`cell`], colspan: 2 }, { blocks: [`hidden`], mergedInto: [0, 0] }
  ]] } }
  const cases = [
    { blocks: [table, { id: `cell`, type: `paragraph`, parent: `table`, data: { text: `Visible` } }, { ...image, parent: `table` }] },
    { blocks: [{ id: `bookmark`, type: `bookmark`, data: { url: `https://example.org` } }, { ...image, parentId: `bookmark` }] }
  ]
  for (const body of cases) {
    const rendered = blocksToHtml(body, { renderers: { bookmark: () => `Bookmark` }, transformUrl: url => url.replace(`spellbook-asset:`, `https://assets.example/`) })
    const imageRendered = rendered.includes(`https://assets.example/hidden`)
    assert.equal(imageRendered, body.blocks[0].type === `table`)
    const saved = parseContentDraft({ ...approved, body })
    assert.deepEqual([...publishedContentAssetIds(saved)], imageRendered ? [`hidden`] : [])
    if (imageRendered) assert.doesNotThrow(() => parseContentPublication(saved))
    else assert.throws(() => parseContentPublication(saved))
  }
  const visible = { blocks: [{ id: `toggle`, type: `toggle`, data: { text: `Open` } }, { ...image, parentId: `toggle` }] }
  const saved = parseContentPublication({ ...approved, body: visible })
  assert.deepEqual([...publishedContentAssetIds(saved)], [`hidden`])
  assert.throws(() => parseContentDraft({ ...approved, body: { blocks: [...visible.blocks.slice(0, 1), { ...image, parentId: `toggle`, parent: `elsewhere` }] } }))
})

test(`legacy list items contribute visible text and validate nested inline content`, () => {
  const list = (items: unknown[]) => ({ type: `list`, data: { style: `unordered`, items } })
  const valid = list([{ content: ``, items: [{ text: `<b>Nested</b>`, items: [`Last`] }] }])
  assert.ok(blocksToHtml({ blocks: [valid] }).includes(`Nested`))
  assert.doesNotThrow(() => parseContentPublication({ ...approved, body: { blocks: [valid] } }))
  const unsafe = list([{ content: `First`, items: [{ content: `<i onclick="bad()">Child</i>` }] }])
  assert.throws(() => parseContentPublication({ ...approved, body: { blocks: [...approved.body.blocks, unsafe] } }))
})

test(`an empty rendered legacy list cannot approve its invisible child as article content`, () => {
  for (const child of [{ type: `image`, data: { url: `spellbook-asset:hidden` } }, { type: `paragraph`, data: { text: `Hidden text` } }]) {
    const body = { blocks: [{ id: `list`, type: `list`, data: { items: [] } }, { id: `child`, parentId: `list`, ...child }] }
    const draft = parseContentDraft({ ...approved, body })
    assert.equal(blocksToHtml(draft.body), ``)
    assert.deepEqual([...publishedContentAssetIds(draft)], [])
    assert.throws(() => parseContentPublication(draft))
  }
})

test(`approval counts standalone reader media, literal code and no decorative labels`, () => {
  for (const block of [
    { type: `image`, data: { url: `spellbook-asset:only` } },
    { type: `imageCompare`, data: { before: { url: `spellbook-asset:before` }, after: { url: `spellbook-asset:after` } } },
    { type: `embed`, data: { service: `youtube`, source: `https://youtu.be/aqz-KE-bpKQ`, embed: `https://www.youtube.com/embed/aqz-KE-bpKQ` } },
    { type: `bookmark`, data: { url: `https://example.org` } },
    { type: `code`, data: { code: `<html>` } }
  ]) assert.doesNotThrow(() => parseContentPublication({ ...approved, body: { blocks: [block] } }))
  const decorations = [{ type: `callout`, data: { emoji: `☀️` } }, { type: `code`, data: { code: ``, filename: `file.ts` } }]
  assert.throws(() => parseContentPublication({ ...approved, body: { blocks: decorations } }))
})

test(`legacy callout children follow the same publication rules as top-level blocks`, () => {
  const callout = (type: string, data: Record<string, unknown>) => ({
    ...approved, body: { blocks: [{ type: `callout`, data: { body: { blocks: [{ type, data }] } } }] }
  })
  const saved = callout(`image`, { file: { url: `spellbook-asset:legacy` }, alt: `<alt>`, caption: `<caption>` })
  assert.deepEqual([...publishedContentAssetIds(parseContentPublication(saved))], [`legacy`])
  for (const [type, data] of [
    [`image`, { url: `https://example.test/a.png` }],
    [`image`, { url: `spellbook-asset:fallback`, file: { url: `spellbook-asset:actual` } }],
    [`imageCompare`, { before: { url: `spellbook-asset:left` }, after: { url: `https://example.test/right` } }],
    [`embed`, { service: `youtube`, source: `https://youtu.be/aqz-KE-bpKQ`, embed: `https://example.test/frame` }],
    [`paragraph`, { text: `<abbr>Nested text</abbr>` }],
    [`video`, { url: `https://example.test/movie` }]
  ] as const) assert.throws(() => parseContentPublication(callout(type, data)), type)
})

test(`legacy table cell mirrors follow the paragraph inline policy, including merged text`, () => {
  const cells = (row: unknown[]) => ({ ...approved, body: { blocks: [{ type: `table`, data: { content: [row] } }] } })
  assert.doesNotThrow(() => parseContentPublication(cells([{ blocks: [], text: `<a href="#part"><b>Unit</b></a>` }])))
  for (const row of [
    [{ blocks: [], text: `<abbr>Unit</abbr>` }],
    [{ blocks: [], colspan: 2, text: `Left` }, { blocks: [], text: `<abbr>Right</abbr>` }]
  ]) assert.throws(() => parseContentPublication(cells(row)))
})

test(`approval checks rich fields Blok reads from callout titles and quote attributions`, () => {
  for (const [type, field] of [[`callout`, `title`], [`quote`, `caption`]]) {
    const article = (value: unknown) => ({ ...approved, body: { blocks: [{ type, data: { [field]: value } }] } })
    assert.doesNotThrow(() => parseContentPublication(article([{ text: `More`, marks: { link: { href: `/guide/` } } }])))
    assert.throws(() => parseContentPublication(article(`<abbr>Attribution</abbr>`)))
  }
})

test(`image variants cannot add another source to a published saved image`, () => {
  const url = `spellbook-asset:original`
  const article = (urls: string[]) => ({ ...approved, body: { blocks: [{ type: `image`,
    data: { url, variants: urls.map(url => ({ url, mimeType: `image/png` })) } }] } })
  assert.doesNotThrow(() => parseContentPublication(article([url])))
  assert.throws(() => parseContentPublication(article([url, `https://example.test/alternate.png`])))
})

test(`legacy lists preserve direct rich text items and enforce their marks`, () => {
  const list = (href: string) => ({ ...approved, body: { blocks: [{ type: `list`, data: {
    style: `unordered`, items: [[{ text: `Read`, marks: { link: { href } } }]]
  } }] } })
  const article = list(`mailto:help@example.org`)
  assert.deepEqual(parseContentPublication(article).body, article.body)
  assert.throws(() => parseContentPublication(list(`javascript:1`)))
})

