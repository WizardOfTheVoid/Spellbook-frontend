import assert from 'node:assert/strict'
import test from 'node:test'
import { contentLayers, displayContentVersion, reorderDraftIds } from './contentLibraryModel'

test(`comparison layers use authored captions with a readable empty-caption fallback`, () => {
  const layers = contentLayers({ blocks: [{ id: `caption`, type: `imageCompare`, data: { caption: `Changing the map` } }, { id: `empty`, type: `imageCompare`, data: {} }] })
  assert.equal(layers[0].label, `Changing the map`)
  assert.equal(layers[1].label, `Before / After`)
})

test(`reorder preserves every draft and supports moving before or after a target`, () => {
  assert.deepEqual(reorderDraftIds([`a`, `b`, `c`], `c`, `a`, false), [`c`, `a`, `b`])
  assert.deepEqual(reorderDraftIds([`a`, `b`, `c`], `a`, `c`, true), [`b`, `c`, `a`])
  assert.deepEqual(reorderDraftIds([`a`, `b`], `missing`, `b`, false), [`a`, `b`])
  assert.deepEqual(reorderDraftIds([`a`, `b`], `a`, `a`, true), [`a`, `b`])
})

test(`layers describe article blocks and retain their navigation IDs`, () => {
  assert.deepEqual(contentLayers({ blocks: [
    { id: `heading`, type: `header`, data: { text: `Features`, level: 2 } },
    { id: `copy`, type: `paragraph`, data: { text: [{ text: `Useful details`, marks: { bold: true } }] } },
    { id: `picture`, type: `image`, data: { caption: `Server overview` } }
  ] }).map(layer => [layer.id, layer.label]), [[`heading`, `Features`], [`copy`, `Useful details`], [`picture`, `Server overview`]])
  assert.equal(displayContentVersion(`3.11.0`), `V3.11.0`)
  assert.equal(displayContentVersion(`3.11.0v`), `V3.11.0`)
  assert.equal(displayContentVersion(` v3.11.0 `), `V3.11.0`)
  assert.equal(displayContentVersion(`1.0.0-dev`), `V1.0.0-dev`)
  assert.equal(displayContentVersion(``), ``)
})

test(`layers retain structural parents and depth so keyboard movement can select siblings`, () => {
  const layers = contentLayers({ blocks: [
    { id: `note`, type: `callout`, data: {}, content: [`copy`] },
    { id: `copy`, parent: `note`, type: `paragraph`, data: { text: `Inside the note` } },
    { id: `outside`, type: `paragraph`, data: { text: `Outside` } }
  ] })
  assert.deepEqual(layers.map(({ id, parentId, depth }) => ({ id, parentId, depth })), [
    { id: `note`, parentId: null, depth: 0 }, { id: `copy`, parentId: `note`, depth: 1 }, { id: `outside`, parentId: null, depth: 0 }
  ])
})
