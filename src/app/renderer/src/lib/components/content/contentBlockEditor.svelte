<script lang="ts">
  import { PublicError, publicErrorMessage } from '@spellbook/shared/publicErrors'
  import { onMount } from 'svelte'
  import type { Blok, OutputData, PendingBlok } from '@bloklabs/core'
  import type { ContentAssetSession } from './contentAssets'
  import { createContentBlockActions, type ContentBlockActions } from './contentBlockActions'
  import { observeContentDragSfx } from './contentDragSfx'
  import { createContentBookmarkTool } from './contentBookmarkTool'
  import { createContentEmbedTool } from './contentEmbedTool'
  import { createContentImageTool } from './contentImageTool'
  import { ImageCompareTool } from './imageCompare/imageCompareTool'
  import './imageCompare/imageCompare.scss'

  export let accountId: number
  export let documentId: string
  export let body: OutputData
  export let assetSession: ContentAssetSession
  export let onDirty: () => void
  export let onReady: (read: () => Promise<OutputData>) => void
  export let onFocusLayer: (id: string) => void = () => {}
  let holder: HTMLDivElement
  let editor: Blok | null = null
  let pending: PendingBlok | null = null
  let readiness: Promise<void> | undefined
  let error = ``
  let closed = false
  async function perform(action: (actions: ContentBlockActions) => Promise<boolean>) {
    await readiness
    return !closed && editor && !error ? await action(createContentBlockActions(editor)) : false
  }
  export async function focusLayer(id: string) { return await perform(actions => actions.focus(id)) }
  export async function moveLayer(id: string, target: string, after: boolean) { return await perform(actions => actions.move(id, target, after)) }
  export async function removeLayer(id: string) { return await perform(actions => actions.remove(id)) }
  export async function menuLayer(id: string) { return await perform(actions => actions.menu(id)) }
  function eventBlock(event: Event) {
    let target = event.target instanceof Element ? event.target : null
    while (target && !(target instanceof HTMLElement)) target = target.parentElement
    return target ? editor?.blocks.getBlockByElement(target as HTMLElement) : null
  }
  function focusIn(event: Event) {
    const block = eventBlock(event)
    if (block) onFocusLayer(block.id)
  }
  function contextMenu(event: Event) {
    const block = eventBlock(event)
    if (!block) return
    event.preventDefault()
    event.stopPropagation()
    onFocusLayer(block.id)
    void menuLayer(block.id)
  }
  function menuKey(event: KeyboardEvent) {
    if (event.key === `ContextMenu` || event.shiftKey && event.key === `F10`) contextMenu(event)
  }

  let activeReads = 0
  let bodyVersion = 0
  let savedVersion = 0
  let retiredRead: Promise<OutputData> | null = null
  function changed() { bodyVersion++
    onDirty() }
  async function flush(): Promise<OutputData> {
    if (retiredRead) return retiredRead
    const version = bodyVersion
    activeReads++
    try {
      if (!editor) await readiness
      if (!editor || error) throw new Error(error || `The editor is still loading. Please try again.`)
      const body = assetSession.normalize(await editor.save())
      savedVersion = Math.max(savedVersion, version)
      return body }
    finally { if (--activeReads === 0 && closed) pending?.destroy() }
  }

  onMount(() => {
    let stopDragSfx = () => {}
    holder.addEventListener(`click`, focusIn, true)
    holder.addEventListener(`contextmenu`, contextMenu, true)
    holder.addEventListener(`keydown`, menuKey, true)
    readiness = (async () => {
      try {
        const [{ Blok }, tools] = await Promise.all([import('@bloklabs/core'), import('@bloklabs/core/tools')])
        const data = await assetSession.hydrate(body)
        if (closed) return
        pending = new Blok({
          holder, data, theme: `dark`, tabSync: false, documentId: `content:${accountId}:${documentId}`, minHeight: 280,
          placeholder: `Start writing, or type / to add a block…`,
          tools: {
            paragraph: tools.Paragraph, header: tools.Header, list: tools.List, quote: tools.Quote,
            image: { class: createContentImageTool(tools.Image), config: { compress: false } }, table: tools.Table,
            imageCompare: { class: ImageCompareTool },
            callout: tools.Callout, divider: tools.Divider, column_list: tools.ColumnList, column: tools.Column,
            embed: { class: createContentEmbedTool(tools.Embed) }, toggle: tools.Toggle, code: tools.Code, bookmark: { class: createContentBookmarkTool(tools.Bookmark) },
            bold: tools.Bold, italic: tools.Italic, link: tools.Link, underline: tools.Underline, inlineCode: tools.InlineCode, marker: tools.Marker, clearFormat: tools.ClearFormat
          },
          inlineToolbar: [`bold`, `italic`, `link`, `underline`, `inlineCode`, `marker`, `clearFormat`],
          onChange: () => { if (!closed) changed() },
          uploader: {
            uploadByFile: async file => assetSession.upload(file),
            uploadByUrl: async () => { throw new PublicError(`Choose an image from this device.`) }
          },
          style: { fontFamily: `Rubik, Segoe UI, sans-serif`, fontSize: { paragraph: `16px`, heading: { 1: `30px`, 2: `24px`, 3: `20px` } }, tokens: {
            '--blok-bg-primary': `#0a111d`, '--blok-bg-secondary': `#111b2a`, '--blok-bg-tertiary': `#182439`,
            '--blok-accent': `#9c5fff`, '--blok-selection': `rgba(156,95,255,.3)`
          } }
        })
        editor = await pending.isReady
        if (closed) { if (!activeReads) pending.destroy()
          return }
        stopDragSfx = observeContentDragSfx(holder)
      } catch (failure) { if (!closed) error = publicErrorMessage(failure, `Could not open the article editor.`) }
    })()
    onReady(flush)
    return () => {
      if (pending && savedVersion !== bodyVersion) {
        retiredRead = flush()
        void retiredRead.catch(() => {})
      }
      closed = true
      holder.removeEventListener(`click`, focusIn, true)
      holder.removeEventListener(`contextmenu`, contextMenu, true)
      holder.removeEventListener(`keydown`, menuKey, true)
      stopDragSfx()
      if (!activeReads) { pending?.destroy()
        editor = null } }
  })
</script>

{#if error}<p role="alert" class="content-inline-error">{error}</p>{/if}
<div class="content-block-editor" bind:this={holder} on:input|capture={changed} on:focusin={focusIn}></div>
