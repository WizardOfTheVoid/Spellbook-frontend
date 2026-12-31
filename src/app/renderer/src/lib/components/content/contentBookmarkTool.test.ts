import assert from 'node:assert/strict'
import test from 'node:test'
import { Bookmark, type BookmarkConstructorOptions } from '@bloklabs/core/tools'
import type { PasteEvent } from '@bloklabs/core'
import { createContentBookmarkTool } from './contentBookmarkTool'

const BookmarkTool = createContentBookmarkTool(Bookmark)

function reopenBookmark(data: BookmarkConstructorOptions[`data`]) {
  return new BookmarkTool({ data, readOnly: false, config: { endpoint: `` },
    api: { i18n: { t: (value: string) => value } } as unknown as BookmarkConstructorOptions[`api`], block: { dispatchChange() {} } as unknown as BookmarkConstructorOptions[`block`] })
}

test(`an unfinished bookmark round-trips the literal input without turning it into a link`, () => {
  const data = { url: ``, inputUrl: `https://<unfinished>&` }
  const reopened = reopenBookmark(data)
  assert.deepEqual(reopened.save(), data)
  assert.equal(reopened.validate(reopened.save()), true)
  assert.equal(reopened.validate({ url: `` }), false)
})

test(`a failed bookmark restores a cleared input while retaining its last submitted link`, () => {
  const data = { url: `https://example.org/`, inputUrl: `` }
  const reopened = reopenBookmark(data)
  assert.deepEqual(reopened.save(), data)
})

test(`a completed bookmark saves standard card metadata even if draft text is present`, () => {
  const card = { url: `https://example.org/`, title: `Example`, domain: `example.org` }
  const reopened = reopenBookmark({ ...card, inputUrl: `stale draft` })
  assert.deepEqual(reopened.save(), card)
})

test(`editing an existing link keeps its current metadata until a replacement is submitted`, () => {
  const card = { url: `https://example.org/`, title: `Example`, domain: `example.org` }
  const reopened = reopenBookmark(card)
  const action = (reopened.renderSettings() as { name: string, onActivate: () => void }[]).find(item => item.name === `bookmark-edit-url`)!
  action.onActivate()
  assert.deepEqual(reopened.save(), card)
})

test(`a pending replacement address reopens without losing the existing link card`, () => {
  const data = { url: `https://example.org/`, title: `Example`, domain: `example.org`, editUrl: `https://unfinished-replacement` }
  const reopened = reopenBookmark(data)
  assert.deepEqual(reopened.save(), data)
})

test(`resubmitting an equivalent link preserves its completed metadata without another lookup`, async () => {
  const card = { url: `https://example.org/`, title: `Keep this title`, domain: `example.org` }
  const reopened = reopenBookmark(card)
  reopened.onPaste({ type: `pattern`, detail: { data: `https://EXAMPLE.org` } } as PasteEvent)
  await Promise.resolve()
  assert.deepEqual(reopened.save(), card)
})
