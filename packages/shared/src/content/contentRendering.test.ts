import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectRenderedContentBody } from './contentBlockVisibility.js'
import { renderContentArticleBody } from './contentRendering.js'

test(`public rendering uses the displayed file, nested comparison sides and sanitized authored content`, () => {
  const html = renderContentArticleBody({ body: { blocks: [
    { type: `image`, data: { url: `spellbook-asset:unused`, file: { url: `spellbook-asset:primary` }, width: 74 } },
    { type: `toggle`, id: `details`, content: [`compare`], data: { text: `Details` } },
    { type: `imageCompare`, parent: `details`, id: `compare`, data: { before: { url: `spellbook-asset:left`, label: `Original` }, caption: `Unfinished` } },
    { type: `code`, data: { code: `<script>sample</script>` } },
    { type: `bookmark`, data: { url: `https://example.org/`, title: `Learn more` } },
    { type: `paragraph`, data: { text: `<a href="javascript:bad()">Keep text</a>` } },
    { type: `table`, data: { content: [[`Earlier`, `Today`]] } }
  ] } }, id => `/content-media/${id}`)
  for (const value of [`/content-media/primary`, `/content-media/left`, `Original`, `Unfinished`, `Learn more`, `Keep text`, `Earlier`, `Today`, `74%`]) assert.ok(html.includes(value), value)
  for (const value of [`unused`, `spellbook-asset:`, `javascript:`, `<script>`]) assert.equal(html.includes(value), false)
})

test(`legacy callouts, columns, embeds and nested table cells retain the same media grants as publication`, () => {
  const body = { blocks: [
    { type: `callout`, data: { body: { blocks: [{ type: `image`, data: { file: { url: `spellbook-asset:legacy` } } }] } } },
    { type: `column_list`, id: `columns`, content: [`column`], data: {} },
    { type: `column`, parent: `columns`, id: `column`, content: [`video`], data: { widthRatio: 1 } },
    { type: `embed`, parent: `column`, id: `video`, data: { service: `youtube`, source: `https://youtu.be/aqz-KE-bpKQ`, embed: `https://www.youtube.com/embed/aqz-KE-bpKQ` } },
    { type: `table`, id: `table`, content: [`photo`], data: { content: [[{ blocks: [`photo`] }]] } },
    { type: `image`, parent: `table`, id: `photo`, data: { url: `spellbook-asset:cell` } }
  ] }
  const html = renderContentArticleBody({ body }, id => `/content-media/${id}`)
  for (const value of [`/content-media/legacy`, `/content-media/cell`, `https://www.youtube.com/embed/aqz-KE-bpKQ`]) assert.ok(html.includes(value), value)
  assert.deepEqual(inspectRenderedContentBody(body).imageUrls, [`spellbook-asset:legacy`, `spellbook-asset:cell`])
})
