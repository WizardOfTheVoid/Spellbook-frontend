<script lang="ts">
  import { PublicError, publicErrorMessage } from '@spellbook/shared/publicErrors'
  import type { ContentPublicUrlMode } from '@spellbook/shared/content/contentPublic'
  import { publishedContentUrl } from '@spellbook/shared/content/contentUrls'
  import { onMount, tick } from 'svelte'
  import { dev } from '$app/environment'
  import Icon from '../ui/Icon.svelte'
  import Button from '../ui/Button.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import Tabs from '../ui/tabs.svelte'
  import ConfirmModal from '../ui/ConfirmModal.svelte'
  import { ApiResultError } from '$lib/utils/apiResult'
  import { createContentRecovery } from './contentRecovery'
  import { createContentServerRepository, contentProtocol, ContentSlugError, UnsupportedContentProtocol, type ContentServerRepository } from './contentServerRepository'
  import ContentLibrary from './contentLibrary.svelte'
  import ContentEditor from './contentEditor.svelte'
  import ContentInspector from './contentInspector.svelte'
  import ContentPublicationDetails from './contentPublicationDetails.svelte'
  import { ContentDestinationError, type PreparedPublication } from './contentPublicationActions'
  import ContentPreview from './contentPreview.svelte'
  import { createContentDraftRepository } from './contentDraftRepository'
  import { createContentEditorController, type ContentEditorState } from './contentEditorController'
  import { createContentAssetSession, type ContentAssetSession } from './contentAssets'
  import { createContentPreview, type ContentPreviewModel } from './contentPreviewModel'
  import { navigation, rememberNavigation } from '$lib/navigation/navigation'
  import { unsavedChanges } from '$lib/utils/unsavedChanges'
  import { containModalTab } from '$lib/utils/quickActionUi'
  import type { ContentDraft, ContentDraftRepository, ContentKind } from './contentTypes'
  import { createContentShareInput } from './contentSharing'
  import { shareContent } from './contentShareApi'
  import { notifySuccess } from '$lib/notifications/notificationEvents'
  import './contentEditor.scss'

  export let accountId: number | null = null
  export let examplesEnabled = dev
  export let onOpenTeams: (() => void) | undefined = undefined
  type Controller = ReturnType<typeof createContentEditorController>
  let controller: Controller | null = null
  let repository: ContentDraftRepository | null = null
  let state: ContentEditorState | null = null
  let shared: ContentServerRepository | null = null
  let sessionVersion = 0
  let activation: Promise<void> | null = null
  let publicUrlMode: ContentPublicUrlMode = `id`
  let siteOrigin: string | undefined
  let publicationBusy = false
  let capturing = false
  let failedPublication: PreparedPublication | null = null
  let publicationError = ``
  let slugTaken = false
  let needsDestination = false
  let publicationConflict = false
  let protocolIssue = false
  let accessError = ``
  let assetSession: ContentAssetSession | null = null
  let assetDocument: string | null | undefined
  let ownedAccount: number | null = null
  let unsubscribe = () => {}
  let mounted = false
  let workspace: HTMLElement
  let editorView: ContentEditor
  let libraryView: ContentLibrary
  let width = 1600
  let libraryOpen = false
  let inspectorOpen = false
  let inspectorTab: `details` | `discord` = `details`
  let libraryMode: `drafts` | `layers` = `drafts`
  let activeLayerId: string | null = null
  let layerBusy = false
  let preview: ContentPreviewModel | null = null
  let confirmDelete: { draft: ContentDraft, owner: Controller } | null = null
  let previewError = ``
  let previousFocus: HTMLElement | null = null
  $: narrowLibrary = width < 920
  $: narrowInspector = width < 1320
  $: if (mounted && accountId !== ownedAccount) activate(accountId)

  function stop() {
    layerBusy = false
    activeLayerId = null
    unsubscribe()
    const current = controller
    const store = repository
    sessionVersion++
    shared?.invalidate()
    const disposing = current?.dispose()
    assetSession?.dispose()
    shared = null
    siteOrigin = undefined
    accessError = ``
    protocolIssue = false
    publicationBusy = false
    capturing = false
    failedPublication = null
    publicationError = ``
    slugTaken = false
    needsDestination = false
    publicationConflict = false
    previewError = ``
    controller = null
    repository = null
    assetSession = null
    assetDocument = undefined
    state = null
    preview = null
    confirmDelete = null
    if (store) void disposing?.finally(async () => { await store.close() }).catch(() => {})
  }
  function activate(id: number | null) {
    stop()
    ownedAccount = id
    if (id) activation = openDesk(id, sessionVersion)
  }
  async function openDesk(id: number, version: number) {
    const bridge = window.chivServer?.content?.desk
    let serverMode = Boolean(bridge)
    let connectionError = ``
    const active = () => mounted && version === sessionVersion && ownedAccount === id
    function deny() {
      if (!active()) return
      stop()
      accessError = `Sign in with an account that can manage Content, then try again.`
    }
    try {
      const capabilities = await contentProtocol(bridge, id)
      if (!active()) return
      serverMode = Boolean(capabilities)
      publicUrlMode = capabilities?.publicUrlMode ?? `id`
      siteOrigin = capabilities?.siteOrigin
    }
    catch (error) {
      if (!active()) return
      if (error instanceof ApiResultError && [401, 403].includes(error.status)) { deny()
        return }
      if (error instanceof UnsupportedContentProtocol) {
        accessError = error.message
        return
      }
      protocolIssue = true
      connectionError = `Could not open the article library. Try again.`
    }
    if (!active()) return
    if (serverMode && bridge) {
      shared = createContentServerRepository(bridge, id, createContentRecovery(id), deny)
      repository = shared
    } else repository = createContentDraftRepository()
    const current = createContentEditorController({ accountId: id, repository, canLeave: () => unsavedChanges.canLeave() })
    controller = current
    unsubscribe = current.subscribe(next => {
      if (current !== controller) return
      const documentKey = `${next.selectedId}:${next.editorGeneration}`
      if (assetDocument !== documentKey) {
        failedPublication = null
        publicationError = ``
        slugTaken = false
        needsDestination = false
        publicationConflict = false
        assetSession?.dispose()
        assetSession = createContentAssetSession(repository!, id)
        assetDocument = documentKey
      }
      state = next
    })
    await current.refresh()
    if (!active()) return
    if (connectionError) previewError = connectionError
    if (!serverMode && dev && examplesEnabled) void loadExamples(repository, id, current)
  }
  async function loadExamples(store: ContentDraftRepository, id: number, current: Controller) {
    try {
      const [{ ensureContentExamples }, { loadContentExampleImage }] = await Promise.all([import('./examples/contentExamples'), import('./examples/contentExampleImages')])
      const isCurrent = () => controller === current && ownedAccount === id
      await ensureContentExamples(store, id, loadContentExampleImage, isCurrent)
      if (isCurrent()) await current.refresh()
    } catch (error) { if (controller === current) console.warn(`Example articles could not be loaded`, error) }
  }
  onMount(() => {
    mounted = true
    activate(accountId)
    const observer = new ResizeObserver(entries => width = entries[0].contentRect.width)
    observer.observe(workspace)
    const stopGuard = unsavedChanges.register(() => controller?.hasUnsavedChanges ?? false)
    return () => { mounted = false
      observer.disconnect()
      stopGuard()
      stop() }
  })
  rememberNavigation(`content`, () => ({ accountId, kind: state?.kind, selectedId: state?.selectedId, search: state?.search, libraryView: state?.libraryView, inspectorTab, libraryMode }), async (saved, isCurrent) => {
    await activation
    const current = controller
    if (!current || saved.accountId !== accountId) return
    const restored = await current.restoreLocation({ accountId: accountId!, kind: saved.kind === `news` ? `news` : `release`, selectedId: saved.selectedId ?? null, search: saved.search ?? ``, libraryView: saved.libraryView === `trash` ? `trash` : `drafts` }, () => isCurrent() && current === controller)
    if (!restored) return
    inspectorTab = saved.inspectorTab === `discord` ? `discord` : `details`
    libraryMode = saved.libraryMode === `layers` ? `layers` : `drafts`
  }, value => [value.accountId, value.kind, value.selectedId, value.libraryView])

  function visit(action: (current: Controller) => Promise<unknown>) {
    const current = controller
    if (current) void navigation.visit(async () => { if (controller === current) await action(current) })
  }
  function create() { visit(current => current.create(state?.kind ?? `release`))
    libraryMode = `drafts`
    closeDrawers() }
  function open(id: string) { visit(current => current.open(id))
    closeDrawers() }
  async function jumpToBlock(id: string) {
    const current = editorView
    activeLayerId = id
    closeDrawers(false)
    await tick()
    if (current === editorView) await current?.focusLayer(id)
  }
  function followLayer(id: string) {
    activeLayerId = id
    void libraryView?.revealLayer(id, true)
  }
  async function menuLayer(id: string) {
    if (capturing || layerBusy) return
    const current = editorView
    followLayer(id)
    closeDrawers(false)
    await tick()
    if (!capturing && current === editorView) await current?.menuLayer(id)
  }
  async function editLayer(id: string, target?: string, after = false): Promise<boolean> {
    const current = controller
    const view = editorView
    const documentId = state?.selectedId
    if (!current || !view || !documentId || state?.loading || layerBusy || capturing) return false
    layerBusy = true
    previewError = ``
    const isCurrent = () => !capturing && current === controller && view === editorView && documentId === state?.selectedId
    try {
      if (!await current.flush() || !isCurrent()) return false
      const changed = target ? await view.moveLayer(id, target, after) : await view.removeLayer(id)
      if (!changed || !isCurrent()) return false
      activeLayerId = target ? id : null
      current.markBodyDirty()
      return Boolean(await current.flush())
    } catch {
      if (isCurrent()) previewError = target ? `That layer cannot be moved there.` : `Could not delete the layer. Try again.`
      return false
    } finally { if (current === controller) layerBusy = false }
  }
  async function publish(withdraw = false, retryCommand?: PreparedPublication) {
    const current = controller
    const store = shared
    const before = state?.draft
    const assets = assetSession
    const removing = retryCommand ? retryCommand.operation === `unpublish` : withdraw
    if (!current || !store || !before || !assets || protocolIssue || publicationBusy || layerBusy || retryCommand && retryCommand.id !== before.id) return
    const active = () => controller === current && state?.selectedId === before.id
    publicationBusy = true
    capturing = !withdraw && !retryCommand
    slugTaken = false
    needsDestination = false
    publicationConflict = false
    failedPublication = null
    publicationError = ``
    previewError = ``
    let command = retryCommand
    try {
      const operation = command?.operation ?? (withdraw ? `unpublish` : before.liveRevisionId ? `update` : `publish`)
      if (!command) {
        if (!withdraw) {
          await assets.settleUploads()
          await tick()
        }
        if (!active()) return
        const saved = withdraw ? before : await current.flushPublication()
        if (!active()) return
        if (!saved) throw new PublicError(`Save the article and try again.`)
        if (!saved.revision) throw new PublicError(`Add a title and article before publishing.`)
        if (saved.publicationVersion !== (before.publicationVersion ?? 0)) {
          publicationConflict = true
          throw new PublicError(`This article changed. Open the latest version and review it.`)
        }
        command = store.publication.prepare(saved, operation)
      }
      capturing = false
      const acknowledged = await command.send()
      const latest = retryCommand ? await store.getLatest(before.accountId, before.id) : acknowledged
      if (controller !== current) return
      if (latest) current.acknowledgePublication(latest)
      if (active()) notifySuccess(retryCommand ? `Publication status refreshed.` : withdraw ? `Article unpublished.` : operation === `publish` ? `Article published.` : `Published article updated.`)
    } catch (error) { if (active()) {
      slugTaken = error instanceof ContentSlugError
      needsDestination = error instanceof ContentDestinationError
      publicationConflict ||= error instanceof Error && error.name === `ContentConflictError`
      if (command && error instanceof ApiResultError && (error.status === 0 || error.status >= 500)) failedPublication = command
      publicationError = publicErrorMessage(error, `Review the article and try publishing again.`)
    } } finally { if (controller === current) {
      publicationBusy = false
      capturing = false
    } }
  }
  async function requestDelete(id: string | null) {
    const current = controller
    if (!id || !current || publicationBusy) return
    const draft = id === state?.selectedId ? await current.flush() : state?.items.find(item => item.id === id)
    if (draft && current === controller) {
      if (draft.liveRevisionId && (!shared || protocolIssue)) previewError = `Reconnect to the article library before moving this article to Trash.`
      else confirmDelete = { draft, owner: current }
    }
  }
  function deleteConfirmed() {
    const target = confirmDelete
    confirmDelete = null
    if (!target || target.owner !== controller) return
    const store = shared
    if (target.draft.liveRevisionId) {
      if (store && !protocolIssue) visit(current => current.trashPublished(target.draft, () => store.publication.apply(target.draft, `trash`)))
    } else visit(current => current.trash(target.draft.id))
  }
  async function retry() {
    const current = controller
    if (shared && accountId && protocolIssue) {
      try {
        const capabilities = await contentProtocol(window.chivServer?.content?.desk, accountId)
        if (current !== controller) return
        if (!capabilities) { if (current?.isDirty) { previewError = `Save your edits in a shared library before switching.`
          return }
          activate(accountId)
          return }
        publicUrlMode = capabilities.publicUrlMode
        siteOrigin = capabilities.siteOrigin
        protocolIssue = false
      } catch (failure) {
        if (current === controller && failure instanceof ApiResultError && [401, 403].includes(failure.status)) {
          stop()
          accessError = `Sign in with an account that can manage Content, then try again.`
        }
        return
      }
    }
    previewError = ``
    if (state?.saveState === `conflict`) void controller?.reloadSaved()
    else if (controller?.isDirty) void controller.flush()
    else void controller?.refresh()
  }
  function toggleTrash() { libraryMode = `drafts`
    visit(current => current.setLibraryView(state?.libraryView === `trash` ? `drafts` : `trash`)) }
  async function openPreview() {
    const current = controller
    const id = state?.selectedId
    const assets = assetSession
    if (!current || !assets) return
    previewError = ``
    const draft = await current.flush()
    if (!draft || current !== controller || id !== state?.selectedId) return
    try { const next = await createContentPreview(draft, assets)
      if (current === controller && id === state?.selectedId) preview = next
    } catch (error) { if (current === controller) previewError = publicErrorMessage(error, `Could not preview this draft.`) }
  }
  async function sharePreview() {
    const current = controller
    const store = repository
    const id = state?.selectedId
    if (!current || !store || !id) return
    const draft = await current.flush()
    if (!draft) throw new PublicError(`Save the article before sharing it.`)
    const input = await createContentShareInput(draft, store)
    if (current !== controller || state?.selectedId !== id) return
    const result = await shareContent(input)
    if (current !== controller || state?.selectedId !== id) return
    await navigator.clipboard.writeText(result.url)
    notifySuccess(`Article link copied.`)
  }
  function closeDrawers(restoreFocus = true) {
    libraryOpen = false
    inspectorOpen = false
    if (restoreFocus) previousFocus?.focus()
    previousFocus = null
  }
  async function openDrawer(kind: `library` | `inspector`) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    libraryOpen = kind === `library`
    inspectorOpen = kind === `inspector`
    await tick()
    workspace.querySelector<HTMLElement>(kind === `library` ? `.content-library input` : `.content-inspector button`)?.focus()
  }
  function keydown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === `s` && workspace.contains(event.target as Node)) {
      event.preventDefault()
      void controller?.flush()
    }
    const drawer = libraryOpen && narrowLibrary ? workspace.querySelector<HTMLElement>(`.content-library`) : inspectorOpen && narrowInspector ? workspace.querySelector<HTMLElement>(`.content-inspector`) : null
    if (drawer) {
      if (event.key === `Escape`) { if (event.defaultPrevented) return
        event.preventDefault()
        closeDrawers() }
      else containModalTab(event, drawer, document.activeElement)
    }
  }
</script>

<svelte:window on:keydown={keydown} />
<section bind:this={workspace} class="content-workspace" class:narrow-library={narrowLibrary} class:narrow-inspector={narrowInspector} class:library-open={libraryOpen} class:inspector-open={inspectorOpen} aria-label="Content">
  <header class="content-topbar">
    <div class="content-page-heading"><span class="content-eyebrow">SPELLBOOK</span><h1>Content</h1></div>
    <div class="content-kind-tabs"><Tabs label="Content type" items={[{ value: `release`, label: `Releases`, icon: width < 420 ? undefined : `fa-box-open` }, { value: `news`, label: `News`, icon: width < 420 ? undefined : `fa-newspaper` }]} value={state?.kind ?? `release`} compact panel={false} disabled={layerBusy} onChange={value => visit(current => current.setKind(value as ContentKind))} /></div>
    <div class="content-top-library">{#if width < 420}<IconButton icon="fa-bars" ariaLabel="Browse articles" size="sm" onClick={() => void openDrawer(`library`)} />{:else}<Button label="Browse articles" icon="fa-bars" size="sm" onClick={() => void openDrawer(`library`)} />{/if}</div>
  </header>
  {#if state && controller && assetSession && ownedAccount === accountId}
    {#if publicationError}
      <div class="content-error-banner" role="alert"><span>{publicationError}</span>
        {#if needsDestination && onOpenTeams}<Button label="Open Teams" size="sm" onClick={onOpenTeams} />
        {:else if slugTaken}<Button label="Change URL name" size="sm" onClick={async () => { inspectorTab = `details`
          await openDrawer(`inspector`)
          workspace.querySelector<HTMLInputElement>(`#content-article-slug`)?.focus() }} />
        {:else if publicationConflict}<Button label="Open latest" size="sm" onClick={() => controller?.reloadSaved()} />
        {:else if failedPublication}<Button label="Retry publication" size="sm" disabled={publicationBusy} onClick={() => { if (failedPublication) void publish(false, failedPublication) }} />
        {:else}<Button label="Dismiss" size="sm" onClick={() => publicationError = ``} />{/if}
      </div>
    {/if}
    {#if state.error || previewError}<div class="content-error-banner" role="alert"><span>{state.error || previewError}</span><Button label={state.saveState === `conflict` ? `Open latest` : `Try again`} size="sm" onClick={() => void retry()} />{#if state.saveState === `conflict` && shared}<Button label="Save as new draft" size="sm" onClick={() => void controller?.saveAsNew()} />{/if}</div>{/if}
    <div class="content-workspace-grid">
      {#if libraryOpen && narrowLibrary || inspectorOpen && narrowInspector}<button type="button" class="content-drawer-backdrop" aria-label="Close panel" on:click={() => closeDrawers()}></button>{/if}
      <ContentLibrary serverMode={Boolean(shared)} bind:this={libraryView} {state} accountId={accountId!} mode={libraryMode} {activeLayerId} disabled={layerBusy || capturing} publication={protocolIssue ? undefined : shared?.publication} onMode={mode => libraryMode = mode} onNew={create} onOpen={open} onSearch={text => controller?.setSearch(text)} onTrashView={toggleTrash} onRestore={id => visit(current => current.restore(id))} onReorder={ids => void controller?.reorder(ids)} onTrash={requestDelete} onLayerMove={(id, target, after) => editLayer(id, target, after)} onLayerTrash={id => editLayer(id)} onLayerMenu={id => void menuLayer(id)} onJump={id => void jumpToBlock(id)} onClose={closeDrawers} />
      {#if state.draft}
        {#key `${state.draft.id}:${state.editorGeneration}`}
          <ContentEditor bind:this={editorView} draft={state.draft} publicUrl={publishedContentUrl(state.draft, publicUrlMode, siteOrigin)} saveState={state.saveState} {assetSession} disabled={state.loading || capturing} publishEnabled={Boolean(shared) && !protocolIssue && !publicationBusy && !layerBusy && state.saveState !== `conflict` && (!state.draft.liveRevisionId || controller.isDirty || state.draft.revision !== state.draft.liveWorkingRevision)} onPublish={() => void publish()} onPatch={patch => controller?.patch(patch)} onDirty={() => controller?.markBodyDirty()} onFocusLayer={followLayer} onRegisterReader={read => controller!.registerBodyReader(read)} onPreview={() => void openPreview()} onDelete={() => requestDelete(state?.selectedId ?? null)} onLibrary={() => void openDrawer(`library`)} onInspector={() => void openDrawer(`inspector`)} />
          <ContentInspector {publicUrlMode} draft={state.draft} {assetSession} disabled={state.loading || capturing} tab={inspectorTab} onTab={tab => inspectorTab = tab} onPatch={patch => controller?.patch(patch)} onClose={closeDrawers}>
            {#if shared && !protocolIssue && state.draft.publicationVersion}
              <ContentPublicationDetails draft={state.draft} actions={shared.publication} busy={publicationBusy || state.loading} onWithdraw={() => void publish(true)} onRestore={async id => await controller!.restoreApproved(draft => shared!.publication.restore(draft, id))} />
            {/if}
          </ContentInspector>
        {/key}
      {:else}
        <div class="content-empty-workspace"><div class="content-empty-icon"><Icon name={state.kind === `release` ? `fa-box-open` : `fa-newspaper`} size="xxl" /></div><span class="content-eyebrow">A PLACE FOR YOUR NEXT STORY</span><h2>{state.libraryView === `trash` ? `Deleted drafts, kept safe` : state.kind === `release` ? `Tell people what’s new` : `Something worth sharing?`}</h2><p>{state.libraryView === `trash` ? `Restore a draft from the library to keep working on it.` : `Write an article, bring it to life with images, and shape its Discord teaser.`}</p><Button label={state.kind === `release` ? `Create release` : `Create article`} icon="fa-plus" variant="primary" onClick={create} /></div>
      {/if}
    </div>
    {#if preview}<ContentPreview {preview} onShare={sharePreview} onClose={() => preview = null} />{/if}
    {#if confirmDelete}<ConfirmModal title={confirmDelete.draft.liveRevisionId ? `Unpublish and move to Trash?` : `Delete this draft?`} message={confirmDelete.draft.liveRevisionId ? `This will take the article off the website and remove its Discord announcement.` : `Are you sure? You can restore it from Trash whenever you need it.`} icon="fa-trash" iconType="light" confirmLabel={confirmDelete.draft.liveRevisionId ? `Unpublish and move to Trash` : `Move to Trash`} cancelLabel="Keep editing" onConfirm={deleteConfirmed} onCancel={() => confirmDelete = null} />{/if}
  {:else}<div class="content-empty-workspace"><h2>{accessError || (accountId ? `Opening the article library…` : `Sign in to edit content`)}</h2>{#if accessError}<Button label="Try again" onClick={() => activate(accountId)} />{/if}</div>{/if}
</section>
