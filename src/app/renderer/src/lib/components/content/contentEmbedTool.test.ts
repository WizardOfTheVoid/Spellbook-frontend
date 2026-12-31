import assert from 'node:assert/strict'
import test from 'node:test'
import type { Embed, EmbedConstructorOptions } from '@bloklabs/core/tools'
import { createContentEmbedTool } from './contentEmbedTool'

function fixture() {
  const caption = Object.assign(new EventTarget(), { textContent: `Original caption` })
  let hasCaption = true
  const root = Object.assign(new EventTarget(), { querySelector: () => hasCaption ? caption : null })
  let changes = 0
  class EmbedFixture {
    static sanitize = {}
    constructor(private readonly options: EmbedConstructorOptions) {}
    render() {
      caption.addEventListener(`blur`, () => {
        this.options.data.caption = caption.textContent
        this.options.block.dispatchChange()
      })
      return root as unknown as HTMLElement
    }
    save() { return { ...this.options.data } }
  }
  const Tool = createContentEmbedTool(EmbedFixture as unknown as typeof Embed)
  const tool = new Tool({ data: { service: `youtube`, source: `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, embed: `https://www.youtube.com/embed/aqz-KE-bpKQ`, caption: `Original caption` },
    api: {} as EmbedConstructorOptions[`api`], block: { dispatchChange: () => changes++ } as unknown as EmbedConstructorOptions[`block`], readOnly: false, config: {} })
  tool.render()
  return { tool, caption, root, changes: () => changes, hideCaption: () => hasCaption = false }
}

test(`saving a focused video caption captures the latest text before blur`, () => {
  const { tool, caption } = fixture()
  caption.textContent = `New caption while still typing`
  assert.equal(tool.save().caption, caption.textContent)
  caption.textContent = ``
  assert.equal(tool.save().caption, ``)
})

test(`editing video text updates the native block history while preserving its source`, () => {
  const { tool, caption, root, changes } = fixture()
  caption.textContent = `Updated caption`
  root.dispatchEvent(new Event(`input`))
  assert.equal(changes(), 1)
  assert.equal(tool.save().source, `https://www.youtube.com/watch?v=aqz-KE-bpKQ`)
})

test(`caption edits remain in the tool model when resize or alignment replaces the field`, () => {
  const { tool, caption, root, hideCaption } = fixture()
  caption.textContent = `Keep this caption after a resize`
  root.dispatchEvent(new Event(`input`))
  hideCaption()
  assert.equal(tool.save().caption, `Keep this caption after a resize`)
})
