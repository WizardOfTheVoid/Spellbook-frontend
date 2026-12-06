import assert from 'node:assert/strict'
import test from 'node:test'
import { isEmptyContentDraft } from './contentDraftEmptiness'
import { createContentDraft } from './contentTemplates'
import { normalizeImageCompareData } from './imageCompare/imageCompareModel'

test(`unfinished comparisons with any authored content keep their draft`, () => {
  for (const partial of [{ before: { url: `spellbook-asset:a` } }, { after: { alt: `Updated view` } }, { caption: `Comparison` }, { before: { label: `` } }, { position: 0 }]) {
    const draft = createContentDraft(`news`, 7)
    draft.body = { blocks: [{ type: `imageCompare`, data: normalizeImageCompareData(partial) }] }
    assert.equal(isEmptyContentDraft(draft), false)
  }
})
