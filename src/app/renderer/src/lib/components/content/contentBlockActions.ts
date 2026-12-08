import type { Blok, BlockAPI } from '@bloklabs/core'

export function createContentBlockActions(editor: Pick<Blok, `blocks` | `caret` | `toolbar`>) {
  function reveal(block: BlockAPI) {
    const parents: BlockAPI[] = []
    const seen = new Set([block.id])
    let parent = block.parentId && editor.blocks.getById(block.parentId)
    while (parent && !seen.has(parent.id)) {
      parents.unshift(parent)
      seen.add(parent.id)
      parent = parent.parentId && editor.blocks.getById(parent.parentId)
    }
    for (const ancestor of parents) if (ancestor.name === `toggle` || ancestor.name === `header`) ancestor.call(`expand`)
  }
  function editable(block: BlockAPI): BlockAPI | undefined {
    if (block.focusable) return block
    for (const child of editor.blocks.getChildren(block.id)) {
      const target = editable(child)
      if (target) return target
    }
  }
  async function focus(id: string): Promise<boolean> {
    const block = editor.blocks.getById(id)
    if (!block) return false
    if (block.name === `imageCompare`) {
      reveal(block)
      editor.blocks.scrollToBlock?.(id)
      block.call(`focus`)
      block.holder.scrollIntoView({ behavior: `smooth`, block: `center` })
      return true
    }
    const target = editable(block)
    reveal(target ?? block)
    if (!target || !editor.caret.setToBlock(target, `start`)) {
      editor.blocks.scrollToBlock?.(id)
      block.holder.tabIndex = -1
      block.holder.focus({ preventScroll: true })
    } else {
      const document = target.holder.ownerDocument
      const anchor = document?.getSelection()?.anchorNode
      const element = anchor?.nodeType === 1 ? anchor as Element : anchor?.parentElement
      const input = element?.closest<HTMLElement>(`[contenteditable="true"], [contenteditable="plaintext-only"], textarea, input`)
      if (input && target.holder.contains(input) && document.activeElement !== input) input.focus({ preventScroll: true })
    }
    block.holder.scrollIntoView({ behavior: `smooth`, block: `center` })
    return true
  }
  return {
    focus,
    async menu(id: string): Promise<boolean> {
      const block = editor.blocks.getById(id)
      if (!block) return false
      reveal(block)
      editor.blocks.scrollToBlock?.(id)
      block.holder.scrollIntoView({ block: `nearest` })
      editor.toolbar.toggleBlockSettings(true, block.holder, { placeLeftOfAnchor: false })
      return true
    },
    async move(id: string, targetId: string, after: boolean): Promise<boolean> {
      if (id === targetId || !editor.blocks.getById(id)) return false
      const target = editor.blocks.getById(targetId)
      if (!target) return false
      editor.blocks.moveTo(id, { parentId: target.parentId, position: after ? { after: targetId } : { before: targetId } })
      await focus(id)
      return true
    },
    async remove(id: string): Promise<boolean> {
      const index = editor.blocks.getBlockIndex(id)
      if (index === undefined) return false
      const ids: string[] = []
      function collect(blockId: string) {
        ids.push(blockId)
        for (const child of editor.blocks.getChildren(blockId)) collect(child.id)
      }
      collect(id)
      editor.blocks.beginTransaction?.()
      try {
        for (const blockId of ids) {
          const currentIndex = editor.blocks.getBlockIndex(blockId)
          if (currentIndex !== undefined) await editor.blocks.delete(currentIndex, false)
        }
      } finally { editor.blocks.endTransaction?.() }
      const next = editor.blocks.getBlockByIndex(Math.min(index, editor.blocks.getBlocksCount() - 1))
      if (next) await focus(next.id)
      return true
    }
  }
}

export type ContentBlockActions = ReturnType<typeof createContentBlockActions>
