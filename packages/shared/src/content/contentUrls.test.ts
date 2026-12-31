import assert from 'node:assert/strict'
import test from 'node:test'
import { canonicalContentPath, contentArticlePath, parseContentPath, contentAuthoringAddress, publishedContentUrl } from './contentUrls'

test(`published links use the configured website and approved address through private edits`, () => {
  const article = { kind: `release` as const, publicId: `42`, publicSlug: `approved`, liveRevisionId: `revision`, slug: `private-change` }
  assert.equal(publishedContentUrl(article, `id`, `http://127.0.0.1:43191`), `http://127.0.0.1:43191/releases/approved-42`)
  assert.equal(publishedContentUrl(article, `id`, `https://chivalry2.dev`), `https://chivalry2.dev/releases/approved-42`)
  assert.equal(publishedContentUrl(article, `legacy`, `https://chivalry2.dev`), `https://chivalry2.dev/news/approved`)
})

test(`private or withdrawn articles and unavailable or unsafe website origins have no live link`, () => {
  const article = { kind: `news` as const, publicId: `42`, publicSlug: `approved`, liveRevisionId: `revision` }
  assert.equal(publishedContentUrl({ ...article, liveRevisionId: null }, `id`, `https://chivalry2.dev`), null)
  assert.equal(publishedContentUrl({ ...article, publicSlug: null }, `id`, `https://chivalry2.dev`), null)
  for (const origin of [undefined, ``, `bad`, `javascript:alert(1)`, `https://user:password@example.com`, `http://remote.example`]) {
    assert.equal(publishedContentUrl(article, `id`, origin), null)
  }
  assert.equal(publishedContentUrl({ ...article, publicId: `bad` }, `id`, `https://chivalry2.dev`), null)
})

test(`authoring uses the server URL mode and keeps working slugs out of published links`, () => {
  const article = { kind: `release` as const, publicId: `42`, publicSlug: `approved`, liveRevisionId: `live`, slug: `unsaved` }
  assert.deepEqual(contentAuthoringAddress(article, `legacy`), { canonicalPath: `/news/approved`, slugEditable: false })
  assert.deepEqual(contentAuthoringAddress(article, `id`), { canonicalPath: `/releases/approved-42`, slugEditable: true })
  assert.equal(contentAuthoringAddress({ ...article, publicSlug: null, liveRevisionId: null }, `legacy`).slugEditable, true)
})

test(`public identities stay fixed while approved slugs and sections determine canonical paths`, () => {
  assert.equal(contentArticlePath({ kind: `news`, slug: `one-evening`, publicId: `42` }), `/news/one-evening-42`)
  assert.equal(contentArticlePath({ kind: `release`, slug: `new-tools`, publicId: `42` }), `/releases/new-tools-42`)
  assert.equal(canonicalContentPath({ kind: `release`, slug: `new-tools`, publicId: `42` }, `legacy`), `/news/new-tools`)
  assert.deepEqual(parseContentPath(`/news/old-title-42`), { path: `/news/old-title-42`, section: `news`, segment: `old-title-42`, publicId: `42` })
  assert.equal(parseContentPath(`/news/old-title`)?.publicId, null)
})

test(`public URL parsing rejects foreign paths, unsafe encoding, invalid IDs and malformed slugs`, () => {
  for (const path of [`https://example.org/news/a-1`, `//example.org/news/a-1`, `/news/a/1`, `/news/%2f-1`, `/news/a-1?x=1`, `/news/A-1`, `/other/a-1`]) {
    assert.equal(parseContentPath(path), null, path)
  }
  assert.throws(() => contentArticlePath({ kind: `news`, slug: `bad/title`, publicId: `1` }))
  for (const id of [`0`, `01`, `4294967296`]) {
    assert.equal(parseContentPath(`/news/a-${id}`)?.publicId, null)
    assert.throws(() => contentArticlePath({ kind: `news`, slug: `a`, publicId: id }))
  }
})
