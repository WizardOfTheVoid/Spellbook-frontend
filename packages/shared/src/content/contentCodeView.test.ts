import assert from 'node:assert/strict'
import test from 'node:test'
import { htmlTextContent } from '@bloklabs/core/view'
import { contentCodeLanguage, highlightContentCode } from './contentCodeView.js'

test(`authored code language names and aliases are normalized before highlighting`, () => {
  for (const [input, expected] of [[` JavaScript `, `javascript`], [`JS`, `js`], [`typescript`, `typescript`], [`json`, `json`], [`PowerShell`, `powershell`]]) {
    assert.equal(contentCodeLanguage(input), expected)
  }
  for (const input of [undefined, {}, `plain text`, `none`, `not-a-language`, `<script>`]) assert.equal(contentCodeLanguage(input), null)
})

test(`syntax coloring preserves literal code and escapes markup even with unknown languages`, () => {
  const code = `// Åsa and Zoë\nconst message = '<script>alert("x")</script> & $&'\n  console.log(message)\n`
  for (const language of [`javascript`, `typescript`, `json`, `plain text`, `not-a-language`]) {
    const html = highlightContentCode(code, language)
    assert.equal(htmlTextContent(html), code)
    assert.equal(html.includes(`<script>`), false)
  }
})
