import assert from 'node:assert/strict'
import test from 'node:test'
import { isTrustedRendererUrl } from './rendererTrust'

test(`renderer identity permits its routes and exact development origin`, () => {
  for (const url of [`spellbook://renderer/`, `spellbook://renderer/#/toast`, `spellbook://renderer/preview`]) {
    assert.equal(isTrustedRendererUrl(url, `spellbook://renderer/#/`), true)
  }
  assert.equal(isTrustedRendererUrl(`http://127.0.0.1:5173/#/debug`, `http://127.0.0.1:5173/#/`), true)
})

test(`remote pages, credentials and opaque or malformed identities are untrusted`, () => {
  for (const url of [`https://renderer/`, `spellbook://renderer.evil/`, `spellbook://user@renderer/`,
    `spellbook://user:password@renderer/`, `spellbook://evidence-preview/token`, `about:blank`, `file:///index.html`, `not a URL`]) {
    assert.equal(isTrustedRendererUrl(url, `spellbook://renderer/`), false, url)
  }
  for (const expected of [``, `not a URL`, `file:///index.html`, `spellbook://user@renderer/`]) {
    assert.equal(isTrustedRendererUrl(expected, expected), false)
  }
  for (const url of [`http://127.0.0.1:5174/`, `http://localhost:5173/`, `https://127.0.0.1:5173/`, `http://user@127.0.0.1:5173/`]) {
    assert.equal(isTrustedRendererUrl(url, `http://127.0.0.1:5173/`), false)
  }
})
