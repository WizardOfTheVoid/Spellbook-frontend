import assert from 'node:assert/strict'
import test from 'node:test'
import type { Blok } from '@bloklabs/core'
import { createContentBlockActions } from './contentBlockActions'

function fixture() {
  const calls: { focus: string[], moves: unknown[], deleted: number[], expanded: string[], menus: unknown[], selected: string[] } = { focus: [], moves: [], deleted: [], expanded: [], menus: [], selected: [] }
  const blocks = [
    { id: `note`, parentId: null, focusable: false },
    { id: `copy`, parentId: `note`, focusable: true },
    { id: `heading`, parentId: null, focusable: true }
  ].map(block => ({ ...block, name: block.id === `note` ? `toggle` : `paragraph`, holder: { scrollIntoView() {}, focus() {}, tabIndex: 0 }, call(method: string) { if (method === `expand`) calls.expanded.push(block.id) } }))
  const editor = {
    blocks: {
      getById: (id: string) => blocks.find(block => block.id === id) ?? null,
      scrollToBlock: (id: string) => calls.selected.push(id),
      getChildren: (id: string) => blocks.filter(block => block.parentId === id),
      getBlocksCount: () => blocks.length,
      getBlockByIndex: (index: number) => blocks[index],
      getBlockIndex: (id: string) => { const index = blocks.findIndex(block => block.id === id)
        return index < 0 ? undefined : index },
      moveTo(id: string, target: unknown) { calls.moves.push({ id, target }) },
      async delete(index: number) { calls.deleted.push(index) }
    },
    caret: { setToBlock(block: { id: string }) { calls.focus.push(block.id)
      return true } },
    toolbar: { toggleBlockSettings(open: boolean, target: unknown) { calls.menus.push({ open, target }) } }
  } as unknown as Pick<Blok, `blocks` | `caret` | `toolbar`>
  return { calls, editor, actions: createContentBlockActions(editor) }
}

test(`layer navigation puts the caret in the block or its first editable child`, async () => {
  const { actions, calls } = fixture()
  assert.equal(await actions.focus(`heading`), true)
  assert.equal(await actions.focus(`note`), true)
  assert.equal(await actions.focus(`missing`), false)
  assert.deepEqual(calls.focus, [`heading`, `copy`])
})

test(`layer navigation expands enclosing toggles before moving the caret into hidden content`, async () => {
  const { actions, calls } = fixture()
  assert.equal(await actions.focus(`copy`), true)
  assert.deepEqual(calls.expanded, [`note`])
  assert.deepEqual(calls.focus, [`copy`])
})

test(`comparison layer navigation focuses its control after revealing the enclosing section`, async () => {
  const { actions, editor, calls } = fixture()
  const block = editor.blocks.getById(`copy`)!
  let focused = false
  Object.assign(block, { name: `imageCompare`, call: (method: string) => { if (method === `focus`) focused = true } })
  assert.equal(await actions.focus(`copy`), true)
  assert.equal(focused, true)
  assert.deepEqual(calls.expanded, [`note`])
  assert.deepEqual(calls.focus, [])
})

test(`layer navigation focuses the editor containing the caret so keyboard commands reach it`, async () => {
  const { actions, editor } = fixture()
  let focused = false
  const input = { focus() { focused = true } }
  const holder = editor.blocks.getById(`heading`)!.holder
  Object.assign(holder, {
    ownerDocument: { activeElement: null, getSelection: () => ({ anchorNode: { nodeType: 3, parentElement: { closest: () => input } } }) },
    contains: (element: unknown) => element === input
  })
  await actions.focus(`heading`)
  assert.equal(focused, true)
})

test(`block menus target the requested container rather than its editable child`, async () => {
  const { actions, calls, editor } = fixture()
  assert.equal(await actions.menu(`note`), true)
  assert.equal(await actions.menu(`missing`), false)
  assert.deepEqual(calls.selected, [`note`])
  assert.deepEqual(calls.menus, [{ open: true, target: editor.blocks.getById(`note`)!.holder }])
})

test(`layer movement uses a sibling position and keeps the editor responsible for its subtree`, async () => {
  const { actions, calls } = fixture()
  assert.equal(await actions.move(`note`, `heading`, true), true)
  assert.deepEqual(calls.moves, [{ id: `note`, target: { parentId: null, position: { after: `heading` } } }])
  assert.deepEqual(calls.focus, [`copy`])
  assert.equal(await actions.move(`note`, `note`, false), false)
  assert.equal(await actions.move(`missing`, `heading`, false), false)
  assert.equal(calls.moves.length, 1)
})

test(`invalid block placement is rejected without issuing a replacement document`, async () => {
  const { editor, actions, calls } = fixture()
  editor.blocks.moveTo = () => { throw new Error(`Invalid placement`) }
  await assert.rejects(actions.move(`note`, `copy`, false), /Invalid placement/)
  assert.deepEqual(calls.focus, [])
})

test(`dropping a layer in Trash deletes its current block and ignores obsolete IDs`, async () => {
  const { actions, calls } = fixture()
  assert.equal(await actions.remove(`note`), true)
  assert.equal(await actions.remove(`missing`), false)
  assert.deepEqual(calls.deleted, [0, 1])
})
