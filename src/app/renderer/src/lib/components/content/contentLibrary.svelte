<script lang="ts">
  import { tick } from 'svelte'
  import ContentPublicationDetails from './contentPublicationDetails.svelte'
  import type { ContentPublicationActions } from './contentPublicationActions'
  import Button from '../ui/Button.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import Tabs from '../ui/tabs.svelte'
  import Tag from '../ui/Tag.svelte'
  import SearchField from '../ui/SearchField.svelte'
  import Select from '../ui/Select.svelte'
  import type { ContentEditorState } from './contentEditorController'
  import { articleStatus, contentLayers, displayContentVersion, reorderDraftIds } from './contentLibraryModel'
  import { playContentDragSfx } from './contentDragSfx'
  export let state: ContentEditorState
  export let accountId: number
  export let serverMode = false
  export let publication: ContentPublicationActions | undefined = undefined
  let expandedDelivery: string | null = null
  let status = ``
  const statusOptions = [{ value: ``, label: `All` }, ...[`Draft`, `Published`, `Unpublished changes`].map(value => ({ value, label: value }))]
  export let onNew: () => void
  export let onOpen: (id: string) => void
  export let onSearch: (value: string) => void
  export let onTrashView: () => void
  export let onRestore: (id: string) => void
  export let onClose: () => void
  export let mode: `drafts` | `layers` = `drafts`
  export let onMode: (mode: `drafts` | `layers`) => void
  export let onJump: (id: string) => void
  export let onReorder: (ids: string[]) => void
  export let onTrash: (id: string) => void
  export let onLayerMove: (id: string, target: string, after: boolean) => Promise<boolean>
  export let onLayerTrash: (id: string) => Promise<boolean>
  export let onLayerMenu: (id: string) => void
  export let activeLayerId: string | null = null
  export let disabled = false
  type DraggedItem = { id: string, kind: `draft` | `layer`, documentId: string | null, accountId: number, contentKind: ContentEditorState[`kind`] }
  let dragged: DraggedItem | null = null
  let dropTarget: string | null = null
  let dropAfter = false
  let overTrash = false
  let layerSearch = ``
  let list: HTMLDivElement
  $: editingDisabled = disabled || state.loading
  $: items = state.items.filter(item => (!serverMode || state.libraryView === `trash` || !status || articleStatus(item) === status) && `${item.title} ${item.summary} ${item.releaseDetails?.version ?? ``}`.toLowerCase().includes(state.search.toLowerCase().trim()))
  $: layers = state.draft ? contentLayers(state.draft.body).filter(layer => layer.label.toLowerCase().includes(layerSearch.toLowerCase())) : []
  $: if (mode === `layers` && activeLayerId && layers.length) void revealLayer(activeLayerId)
  $: if (dragged && (editingDisabled || (dragged.kind === `layer`) !== (mode === `layers`) || dragged.accountId !== accountId || dragged.contentKind !== state.kind || dragged.kind === `layer` && dragged.documentId !== state.selectedId)) clearDrag()
  export async function revealLayer(id: string, clearFilter = false) {
    if (clearFilter && !layers.some(layer => layer.id === id)) layerSearch = ``
    await tick()
    if (mode !== `layers` || !list?.isConnected) return
    const row = list.querySelector<HTMLElement>(`[data-layer-id="${CSS.escape(id)}"]`)
    if (!row) return
    const bounds = list.getBoundingClientRect()
    const target = row.getBoundingClientRect()
    if (target.top < bounds.top + 12) list.scrollTop += target.top - bounds.top - 12
    else if (target.bottom > bounds.bottom - 12) list.scrollTop += target.bottom - bounds.bottom + 12
  }
  function menu(event: MouseEvent, id: string) {
    event.preventDefault()
    if (!editingDisabled) onLayerMenu(id)
  }
  function clearDrag() { dragged = null
    dropTarget = null
    overTrash = false }
  function startDrag(event: DragEvent, id: string) {
    if (editingDisabled || state.libraryView === `trash`) { event.preventDefault()
      return }
    const kind = mode === `layers` ? `layer` : `draft`
    dragged = { id, kind, documentId: state.selectedId, accountId, contentKind: state.kind }
    event.dataTransfer?.setData(`application/x-spellbook-${kind}`, id)
    if (event.dataTransfer) event.dataTransfer.effectAllowed = `move`
    playContentDragSfx(`drag-start`)
  }
  function canDrop() {
    return dragged && !editingDisabled && state.libraryView !== `trash` && (dragged.kind !== `layer` || dragged.documentId === state.selectedId)
  }
  function endDrag() {
    if (dragged) playContentDragSfx(`snap`)
    clearDrag()
  }
  function dragOver(event: DragEvent, id: string) {
    if (!canDrop()) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = `move`
    dropTarget = id
    const bounds = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null
    dropAfter = Boolean(bounds && event.clientY > bounds.top + bounds.height / 2)
  }
  async function drop(event: DragEvent, id: string) {
    if (!canDrop() || !dragged) return
    event.preventDefault()
    const source = dragged
    const after = dropAfter
    clearDrag()
    if (source.id === id) { playContentDragSfx(`snap`)
      return }
    if (source.kind === `layer`) playContentDragSfx(await onLayerMove(source.id, id, after) ? `reorder` : `invalid-drop`)
    else { onReorder(reorderDraftIds(state.items.map(item => item.id), source.id, id, after))
      playContentDragSfx(`reorder`) }
  }
  async function trashDrop(event: DragEvent) {
    if (!canDrop() || !dragged) return
    event.preventDefault()
    const source = dragged
    clearDrag()
    if (source.kind === `layer`) playContentDragSfx(await onLayerTrash(source.id) ? `drop` : `invalid-drop`)
    else { onTrash(source.id)
      playContentDragSfx(`drop`) }
  }
  async function moveWithKeyboard(event: KeyboardEvent, id: string) {
    if (editingDisabled) return
    if (mode === `layers` && [`Delete`, `Backspace`].includes(event.key)) {
      event.preventDefault()
      playContentDragSfx(await onLayerTrash(id) ? `drop` : `invalid-drop`)
      return
    }
    if (!event.altKey || ![`ArrowUp`, `ArrowDown`].includes(event.key)) return
    event.preventDefault()
    const allLayers = state.draft ? contentLayers(state.draft.body) : []
    const parent = allLayers.find(layer => layer.id === id)?.parentId
    const ids = mode === `layers` ? allLayers.filter(layer => layer.parentId === parent).map(layer => layer.id) : state.items.map(item => item.id)
    const down = event.key === `ArrowDown`
    const target = ids[ids.indexOf(id) + (down ? 1 : -1)]
    if (!target) return
    if (mode === `layers`) playContentDragSfx(await onLayerMove(id, target, down) ? `reorder` : `invalid-drop`)
    else { onReorder(reorderDraftIds(ids, id, target, down))
      playContentDragSfx(`reorder`) }
  }
</script>

<aside class="content-library" aria-label="Content library">
  <span id="content-reorder-help" class="content-visually-hidden">Drag to arrange, or hold Alt and press Up or Down.</span>
  <div class="content-library-heading">
    <Tabs items={[{ value: `drafts`, label: serverMode ? `Articles` : `Drafts` }, { value: `layers`, label: `Layers` }]} value={mode} label="Library view" compact panel={false} disabled={editingDisabled} onChange={value => onMode(value as typeof mode)} />
    <div class="content-drawer-close"><IconButton icon="fa-xmark" ariaLabel="Close library" size="sm" disabled={editingDisabled} onClick={onClose} /></div>
  </div>
  <div class="content-new-draft"><Button label={state.kind === `release` ? `New Release` : `New Article`} icon="fa-plus" variant="primary" disabled={editingDisabled} onClick={onNew} /></div>
  <div class="content-library-search"><SearchField compact ariaLabel={mode === `layers` ? `Search layers` : serverMode ? `Search articles` : `Search drafts`} placeholder={mode === `layers` ? `Search layers…` : serverMode ? `Search articles…` : `Search drafts…`} value={mode === `layers` ? layerSearch : state.search} onInput={event => { const value = (event.currentTarget as HTMLInputElement).value
    if (mode === `layers`) layerSearch = value
    else onSearch(value) }} /></div>
  <div class="content-library-label">{mode === `layers` ? `ARTICLE LAYERS` : state.libraryView === `trash` ? `TRASH` : serverMode ? `ARTICLES` : `DRAFTS`} <span>{mode === `layers` ? layers.length : items.length}</span>{#if serverMode && mode === `drafts` && state.libraryView !== `trash`}<div class="content-library-filter"><Select ariaLabel="Article status" value={status} options={statusOptions} disabled={editingDisabled} onChange={value => status = value} /></div>{/if}</div>
  <div class="content-library-items" bind:this={list}>
    {#if mode === `layers`}
      {#each layers as layer (layer.id)}<button type="button" class="content-layer" class:selected={activeLayerId === layer.id} class:dragging={dragged?.id === layer.id} class:drop-before={dropTarget === layer.id && !dropAfter} class:drop-after={dropTarget === layer.id && dropAfter} data-layer-id={layer.id} style:padding-left={`${12 + Math.min(layer.depth, 4) * 12}px`} draggable={!editingDisabled} disabled={editingDisabled} aria-describedby="content-reorder-help" aria-current={activeLayerId === layer.id ? `true` : undefined} on:dragstart={event => startDrag(event, layer.id)} on:dragend={endDrag} on:dragover={event => dragOver(event, layer.id)} on:drop={event => void drop(event, layer.id)} on:keydown={event => void moveWithKeyboard(event, layer.id)} on:contextmenu={event => menu(event, layer.id)} on:click={() => onJump(layer.id)}><Icon name={layer.type === `header` ? `fa-heading` : (layer.type === `image` || layer.type === `imageCompare`) ? `fa-image` : `fa-align-left`} /><span class="content-layer-label">{layer.label}</span><span class="content-layer-grip" aria-hidden="true"><Icon name="fa-grip-dots-vertical" size="sm" /></span></button>{:else}<p class="content-library-empty">{state.draft ? `No matching layers.` : `Open a draft to see its layers.`}</p>{/each}
    {:else}
    {#each items as item (item.id)}
      <div class="content-library-entry" class:selected={item.id === state.selectedId} class:dragging={dragged?.id === item.id} class:drop-before={dropTarget === item.id && !dropAfter} class:drop-after={dropTarget === item.id && dropAfter}>
        <button type="button" class="content-library-item" draggable={state.libraryView !== `trash` && !editingDisabled} disabled={editingDisabled || state.libraryView === `trash`} aria-describedby="content-reorder-help" aria-current={item.id === state.selectedId ? `true` : undefined} on:dragstart={event => startDrag(event, item.id)} on:dragend={endDrag} on:dragover={event => dragOver(event, item.id)} on:drop={event => void drop(event, item.id)} on:keydown={event => void moveWithKeyboard(event, item.id)} on:click={() => onOpen(item.id)}>
          <span class="content-item-icon"><Icon name={item.kind === `release` ? `fa-box-open` : `fa-newspaper`} /></span>
          <span class="content-item-copy">
            <strong>{item.title || (item.kind === `release` ? `Untitled release` : `Untitled article`)}</strong>
            <span class="content-item-meta"><small>{new Date(item.updatedAt).toLocaleDateString(undefined, { month: `short`, day: `numeric` })}{item.releaseDetails?.version ? ` · ${displayContentVersion(item.releaseDetails.version)}` : ``}</small><Tag label={articleStatus(item)} compact /></span>
          </span>
        </button>
        {#if state.libraryView === `trash` && item.publicationVersion && publication}
          <Button label="Announcement" size="sm" expanded={expandedDelivery === item.id} disabled={editingDisabled} onClick={() => expandedDelivery = expandedDelivery === item.id ? null : item.id} />
        {/if}
        {#if state.libraryView === `trash`}<Button label="Restore" icon="fa-arrow-rotate-left" size="sm" onClick={() => onRestore(item.id)} />{/if}
      </div>
      {#if state.libraryView === `trash` && expandedDelivery === item.id && publication}
        <ContentPublicationDetails draft={item} actions={publication} busy={editingDisabled} />
      {/if}
    {:else}<p class="content-library-empty">{state.search ? `No matching drafts.` : state.libraryView === `trash` ? `No deleted drafts.` : `Your drafts will appear here.`}</p>{/each}
    {/if}
  </div>
  <footer><button type="button" class="content-trash-target" class:drop-active={overTrash} class:drag-ready={dragged !== null} disabled={editingDisabled} aria-label={state.libraryView === `trash` ? `Back to drafts` : `Trash`} on:dragover={event => { if (canDrop()) { event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = `move`
    overTrash = true } }} on:dragleave={() => overTrash = false} on:drop={event => void trashDrop(event)} on:click={onTrashView}><Icon name={state.libraryView === `trash` ? `fa-arrow-left` : `fa-trash`} size="lg" />{#if state.libraryView === `trash`}<strong>Back to drafts</strong>{:else}<small>{mode === `layers` ? `Drag a layer here to delete` : `Drag a draft here to delete`}</small>{/if}</button></footer>
</aside>
