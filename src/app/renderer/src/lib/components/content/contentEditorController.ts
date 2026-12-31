import { PublicError, publicErrorMessage } from '@spellbook/shared/publicErrors'
import { writable } from 'svelte/store'
import type { OutputData } from '@bloklabs/core'
import type { ContentDraft, ContentDraftPatch, ContentDraftRepository, ContentKind } from './contentTypes'
import { createContentDraft } from './contentTemplates'
import { isEmptyContentDraft } from './contentDraftEmptiness'

export type ContentLocation = { accountId: number, kind: ContentKind, selectedId: string | null, search: string, libraryView: `drafts` | `trash` }
export type ContentEditorState = {
  kind: ContentKind, items: ContentDraft[], selectedId: string | null, draft: ContentDraft | null,
  search: string, libraryView: `drafts` | `trash`, loading: boolean, editorGeneration: number,
  saveState: `idle` | `dirty` | `saving` | `saved` | `error` | `conflict`, error: string | null
}
type DraftLease = () => Promise<void>

export function createContentEditorController({ accountId, repository, canLeave = async () => false, clock = () => new Date().toISOString(), autosaveMs = 500 }: {
  accountId: number, repository: ContentDraftRepository, canLeave?: () => Promise<boolean>, clock?: () => string, autosaveMs?: number
}) {
  let state: ContentEditorState = { kind: `release`, items: [], selectedId: null, draft: null, search: ``, libraryView: `drafts`, loading: false, editorGeneration: 0, saveState: `idle`, error: null }
  const store = writable(state)
  const locations = new Map<ContentKind, ContentLocation>()
  const cleanedKinds = new Set<ContentKind>()
  let disposed = false
  let epoch = 0
  let listRequest = 0
  let openRequest = 0
  let edits = 0
  let dirty = false
  let bodyDirty = false
  let detachedRead: Promise<OutputData | null> | null = null
  let reader: (() => Promise<OutputData>) | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let writing: Promise<ContentDraft | null> | null = null
  let mutation: Promise<boolean> | null = null
  let releaseDraft: DraftLease | null = null
  let journal = Promise.resolve()
  let recoveryTimer: ReturnType<typeof setTimeout> | undefined
  let closing: Promise<void> | null = null
  const emit = (patch: Partial<ContentEditorState>) => { if (!disposed) { state = { ...state, ...patch }
    store.set(state) } }
  const location = (): ContentLocation => ({ accountId, kind: state.kind, selectedId: state.selectedId, search: state.search, libraryView: state.libraryView })
  const clearTimer = () => { clearTimeout(timer)
    timer = undefined }
  function checkpoint(draft: ContentDraft) {
    if (!repository.checkpoint || !draft.recoveryId) return journal
    const snapshot = structuredClone(draft)
    journal = journal.catch(() => {}).then(() => repository.checkpoint!(snapshot))
    return journal
  }

  async function captureRecovery() {
    clearTimeout(recoveryTimer)
    if (!repository.checkpoint || !dirty || !state.draft) return
    const draft = state.draft
    const version = edits
    const current = epoch
    if (bodyDirty && reader) {
      const body = await reader()
      if (!dirty || epoch !== current || version !== edits || !state.draft?.recoveryId) return
      await checkpoint({ ...state.draft!, body })
    } else if (!bodyDirty) await checkpoint(draft)
  }

  const recoveryFailed = () => emit({ error: `Could not keep a recovery copy. Save your article before leaving.` })
  const markDirty = () => {
    if (disposed || !state.draft || state.loading) return
    dirty = true
    edits++
    const conflict = state.saveState === `conflict`
    const draft = state.draft
    emit({ draft: repository.shared && !draft.recoveryId ? { ...draft, recoveryId: crypto.randomUUID() } : draft,
      saveState: conflict ? `conflict` : `dirty`, error: conflict ? state.error : null })
    if (repository.checkpoint) {
      clearTimeout(recoveryTimer)
      if (bodyDirty) recoveryTimer = setTimeout(() => { void captureRecovery().catch(recoveryFailed) }, 100)
      else void checkpoint(state.draft!).catch(recoveryFailed)
    }
    clearTimer()
    timer = setTimeout(() => { void flush() }, autosaveMs)
  }

  async function discardEmpty(draft: ContentDraft) {
    try { return await repository.discardEmpty(accountId, draft.id, draft.revision, clock()) }
    catch { return false }
  }

  async function readLibrary(kind: ContentKind, deleted: boolean) {
    const items = await repository.list(accountId, kind, deleted)
    if (repository.shared || disposed || deleted || cleanedKinds.has(kind)) return items
    const empty = items.filter(isEmptyContentDraft)
    await Promise.all(empty.map(discardEmpty))
    cleanedKinds.add(kind)
    return empty.length ? await repository.list(accountId, kind) : items
  }

  async function refresh() {
    const token = ++listRequest
    try {
      const items = await readLibrary(state.kind, state.libraryView === `trash`)
      if (!disposed && token === listRequest) {
        const draft = state.draft
        if (draft && !draft.deletedAt && state.libraryView === `drafts` && !items.some(item => item.id === draft.id)) items.unshift(draft)
        emit({ items, error: dirty ? state.error : null })
      }
    } catch (error) {
      const items = repository.recoveryList && state.libraryView === `drafts` ? await repository.recoveryList(state.kind).catch(() => []) : state.items
      if (token === listRequest) emit({ items, error: message(error) })
    }
  }

  async function writeLatest(): Promise<ContentDraft | null> {
    const session = epoch
    try {
      if (state.saveState === `conflict`) return null
      while (dirty && state.draft && !disposed && session === epoch) {
        if (bodyDirty) {
          if (!reader) throw new Error(`The article editor is still loading. Please try saving again.`)
          const bodyVersion = edits
          const body = await reader()
          if (disposed || session !== epoch) return null
          emit({ draft: { ...state.draft!, body } })
          bodyDirty = edits !== bodyVersion
        }
        const version = edits
        const snapshot = structuredClone({ ...state.draft!, updatedAt: clock() })
        emit({ saveState: `saving` })
        if (repository.shared && !snapshot.revision && isEmptyContentDraft(snapshot)) {
          await journal
          await repository.clearCheckpoint?.(snapshot)
          if (disposed || session !== epoch) return null
          if (edits !== version || bodyDirty) continue
          dirty = false
          emit({ draft: { ...state.draft!, recoveryId: undefined }, saveState: `idle`, error: null })
          return state.draft
        }
        await checkpoint(snapshot)
        const saved = await repository.save(snapshot, snapshot.revision)
        if (disposed) return saved
        if (session !== epoch) return null
        dirty = edits !== version || bodyDirty
        const working = dirty ? { ...saved, ...workingFields(state.draft!), recoveryId: state.draft!.recoveryId } : saved
        const next = withPublication(working, state.draft!)
        emit({ draft: next, saveState: dirty ? `dirty` : `saved`, error: null,
          items: state.items.some(item => item.id === saved.id) ? state.items.map(item => item.id === saved.id ? withPublication(saved, next) : item) : [withPublication(saved, next), ...state.items] })
        if (repository.clearCheckpoint && !dirty) { await journal
          if (edits === version) await repository.clearCheckpoint(snapshot) }
        else if (dirty) await checkpoint(next)
      }
      return disposed ? null : state.draft
    } catch (error) {
      if (!disposed && session === epoch) { dirty = true
        emit({ saveState: error instanceof Error && error.name === `ContentConflictError` ? `conflict` : `error`, error: message(error) }) }
      return null
    }
  }

  async function flush(): Promise<ContentDraft | null> {
    clearTimer()
    if (disposed) return null
    if (writing) return await writing
    const operation = writeLatest()
    writing = operation
    try { return await operation }
    finally { if (writing === operation) writing = null }
  }

  async function settle() { return !dirty || Boolean(await flush()) || await canLeave() }
  async function retireDraft(draft: ContentDraft | null, release: DraftLease | null) {
    try { await release?.() } catch { return false }
    if (repository.shared || !draft?.revision || !isEmptyContentDraft(draft) || !await discardEmpty(draft)) return false
    emit({ items: state.items.filter(item => item.id !== draft.id) })
    return true
  }

  function replaceDraft(draft: ContentDraft | null, release: DraftLease | null = null) {
    const previous = state.draft
    const retiring = retireDraft(!dirty && previous?.id !== draft?.id ? previous : null, releaseDraft)
    releaseDraft = release
    epoch++
    listRequest++
    dirty = Boolean(draft?.recoveryId)
    bodyDirty = false
    detachedRead = null
    reader = null
    clearTimer()
    emit({ draft, selectedId: draft?.id ?? null, saveState: dirty ? `dirty` : draft?.revision ? `saved` : `idle`, error: dirty ? `Your edits are ready to save.` : null, editorGeneration: epoch })
    return retiring
  }

  // History has already passed the shared leave guard before restoring a location.
  async function restoreLocation(target: ContentLocation, isCurrent = () => true, latest = false): Promise<boolean> {
    if (mutation) await mutation
    if (disposed || target.accountId !== accountId || !isCurrent()) return false
    const token = ++openRequest
    emit({ loading: true })
    let release: DraftLease | null = null
    try {
      const id = target.libraryView === `drafts` ? target.selectedId : null
      if (id) release = await repository.holdDraft(accountId, id)
      if (disposed || token !== openRequest || !isCurrent()) return false
      const draft = id ? await (latest && repository.getLatest ? repository.getLatest(accountId, id) : repository.get(accountId, id)) : null
      let libraryError: string | null = null
      let items: ContentDraft[]
      try { items = await readLibrary(target.kind, target.libraryView === `trash`) }
      catch (error) {
        if (!repository.recoveryList || latest) throw error
        items = target.libraryView === `trash` ? [] : await repository.recoveryList(target.kind)
        libraryError = message(error)
      }
      if (disposed || token !== openRequest || !isCurrent()) return false
      locations.set(state.kind, location())
      const next = draft && !draft.deletedAt && draft.kind === target.kind ? draft : null
      const retiring = replaceDraft(next, next ? release : null)
      if (next) release = null
      emit({ kind: target.kind, libraryView: target.libraryView, search: target.search, items, error: libraryError ?? state.error })
      if (await retiring && token === openRequest && target.libraryView === `trash`) await refresh()
      return true
    } catch (error) { if (token === openRequest && isCurrent()) emit({ error: message(error) })
      return false }
    finally {
      try { await release?.() } catch {}
      if (token === openRequest) emit({ loading: false })
    }
  }

  async function changeTrash(id: string, deleted: boolean, approved?: { draft: ContentDraft, withdraw: () => Promise<ContentDraft> }): Promise<boolean> {
    if (mutation || disposed) return false
    if (id === state.selectedId && !await settle()) return false
    const operation = (async () => {
      openRequest++
      emit({ loading: true })
      try {
        const draft = repository.shared ? state.selectedId === id ? state.draft : state.items.find(item => item.id === id) : await repository.get(accountId, id)
        if (!draft || disposed || Boolean(draft.deletedAt) === deleted) return false
        if (repository.setTrash) {
          if (approved) {
            if (draft.revision !== approved.draft.revision || draft.publicationVersion !== approved.draft.publicationVersion) throw new PublicError(`This article changed. Review it before moving it to Trash.`)
            await approved.withdraw()
          } else if (draft.revision) await repository.setTrash(draft, deleted)
          await repository.clearCheckpoint?.(draft)
        } else await repository.save({ ...draft, ...(!deleted && { keepWhenEmpty: true }), deletedAt: deleted ? clock() : null, updatedAt: clock() }, draft.revision)
        if (disposed) return false
        if (state.selectedId === id) await replaceDraft(null)
        await refresh()
        return true
      } catch (error) { emit({ error: message(error) })
        return false }
      finally { emit({ loading: false }) }
    })()
    mutation = operation
    try { return await operation }
    finally { if (mutation === operation) mutation = null }
  }

  return {
    subscribe: store.subscribe,
    get isDirty() { return dirty },
    get hasUnsavedChanges() { return dirty && (repository.shared && Boolean(state.draft?.revision) || bodyDirty || !state.draft || !isEmptyContentDraft(state.draft)) },
    refresh, flush, restoreLocation,
    async flushPublication() {
      const session = epoch
      if (writing) await writing
      if (!reader || !state.draft || disposed || session !== epoch || state.saveState === `conflict`) return null
      const version = edits
      const body = await reader()
      if (disposed || session !== epoch || !state.draft) return null
      if (version === edits && JSON.stringify(body.blocks) !== JSON.stringify(state.draft.body.blocks)) {
        emit({ draft: { ...state.draft, body } })
        markDirty()
      }
      return flush()
    },
    acknowledgePublication(acknowledged: ContentDraft) {
      if (disposed || acknowledged.accountId !== accountId) return
      const merge = (draft: ContentDraft) => draft.id === acknowledged.id ? withPublication(draft, acknowledged) : draft
      emit({ draft: state.draft && merge(state.draft), items: state.items.map(merge) })
    },
    async restoreApproved(restore: (draft: ContentDraft) => Promise<ContentDraft>) {
      const session = epoch
      const saved = await flush()
      if (!saved || dirty || disposed || epoch !== session) return false
      emit({ loading: true })
      try {
        const restored = await restore(saved)
        if (disposed || epoch !== session) return false
        const held = releaseDraft
        releaseDraft = null
        await replaceDraft(restored, held)
        await refresh()
        return true
      } finally { if (!disposed && state.selectedId === saved.id) emit({ loading: false }) }
    },
    async reorder(ids: string[]) {
      if (mutation) await mutation
      if (disposed || state.libraryView === `trash` || !await settle()) return false
      const kind = state.kind
      try { const ordered = repository.shared ? ids.filter(id => state.items.some(item => item.id === id && item.revision > 0)) : ids
        await repository.reorder(accountId, kind, ordered)
        if (!disposed && state.kind === kind) await refresh()
        return !disposed
      } catch (error) { emit({ error: message(error) })
        return false }
    },
    markBodyDirty() { if (disposed || state.loading || !state.draft) return
      bodyDirty = true
      markDirty() },
    registerBodyReader(next: () => Promise<OutputData>) { reader = next
      detachedRead = null
      return () => {
        if (reader !== next) return
        if (repository.checkpoint && dirty && bodyDirty) detachedRead = next().catch(() => null)
        reader = null
      } },
    patch(patch: ContentDraftPatch) { if (!state.draft || disposed || state.loading) return
      emit({ draft: { ...state.draft, ...patch, id: state.draft.id, accountId, kind: state.draft.kind } })
      markDirty() },
    async create(kind: ContentKind) {
      if (mutation) await mutation
      if (!await settle() || disposed) return false
      const token = ++openRequest
      emit({ loading: true })
      try {
        const draft = createContentDraft(kind, accountId, { now: clock() })
        const release = await repository.holdDraft(accountId, draft.id)
        if (disposed || token !== openRequest) { await release()
          return false }
        locations.set(state.kind, location())
        const retiring = replaceDraft(draft, release)
        emit({ kind, libraryView: `drafts`, search: ``, loading: false })
        if (!repository.shared) markDirty()
        await retiring
        await refresh()
        return !disposed
      } catch (error) { if (token === openRequest) emit({ error: message(error) })
        return false }
      finally { if (token === openRequest) emit({ loading: false }) }
    },
    async open(id: string) {
      if (mutation) await mutation
      if (id === state.selectedId && !state.loading) return true
      if (!await settle() || disposed) return false
      return restoreLocation({ ...location(), selectedId: id, libraryView: `drafts` })
    },
    async setKind(kind: ContentKind) {
      if (mutation) await mutation
      if (kind === state.kind && state.libraryView === `drafts`) { await refresh()
        return true }
      if (!await settle() || disposed) return false
      return restoreLocation(locations.get(kind) ?? { accountId, kind, selectedId: null, search: ``, libraryView: `drafts` })
    },
    setSearch(search: string) { emit({ search }) },
    async setLibraryView(libraryView: `drafts` | `trash`) {
      if (mutation) await mutation
      if (!await settle() || disposed) return false
      return restoreLocation({ ...location(), selectedId: null, libraryView })
    },
    trash: (id: string) => changeTrash(id, true),
    trashPublished: (draft: ContentDraft, withdraw: () => Promise<ContentDraft>) => changeTrash(draft.id, true, { draft, withdraw }),
    restore: (id: string) => changeTrash(id, false),
    async reloadSaved() {
      const target = location()
      if (!target.selectedId || !await canLeave() || disposed) return false
      const previous = state.draft
      const restored = await restoreLocation(target, () => true, true)
      if (restored && previous && repository.clearCheckpoint) {
        await journal
        await repository.clearCheckpoint(previous)
        await refresh()
      }
      return restored
    },
    async saveAsNew() {
      if (!state.draft || state.saveState !== `conflict` || disposed) return false
      const source = state.draft
      const current = epoch
      emit({ loading: true })
      try {
        if (bodyDirty && !reader) throw new PublicError(`Wait for the editor and try again.`)
        const body = bodyDirty && reader ? await reader() : source.body
        if (disposed || current !== epoch) return false
        const copy = { ...createContentDraft(source.kind, accountId, { now: clock() }), ...workingFields(source), body, recoveryId: source.recoveryId }
        await replaceDraft(copy)
        emit({ loading: false })
        markDirty()
        if (!await flush()) return false
        await repository.clearCheckpoint?.(source)
        await refresh()
        return true
      } catch (error) { emit({ error: message(error) })
        return false }
      finally { emit({ loading: false }) }
    },
    dispose() {
      if (closing) return closing
      const { draft } = state
      const pending = writing
      const release = releaseDraft
      const discard = draft && !bodyDirty && isEmptyContentDraft(draft)
      clearTimeout(recoveryTimer)
      // Start reading while the editor and its asset URLs still belong to this account.
      const finalBody = bodyDirty ? (repository.checkpoint && dirty && reader ? reader().catch(() => null) : detachedRead) : draft?.body
      disposed = true
      epoch++
      listRequest++
      openRequest++
      reader = null
      clearTimer()
      closing = (async () => {
        if (repository.checkpoint && dirty && draft?.recoveryId) {
          const body = await finalBody
          if (body) await checkpoint({ ...draft, body })
        }
        await journal.catch(() => {})
        const saved = discard ? pending ? await pending : !dirty ? draft : null : null
        await retireDraft(saved, release)
      })()
      return closing
    }
  }
}

function withPublication(draft: ContentDraft, source: ContentDraft): ContentDraft {
  if (source.publicationVersion === undefined || source.publicationVersion <= (draft.publicationVersion ?? -1)) return draft
  const { publicationVersion, publicId, publicSlug, liveRevisionId, liveWorkingRevision, firstPublishedAt, approvedAt, approvedBy } = source
  return { ...draft, publicationVersion, publicId, publicSlug, liveRevisionId, liveWorkingRevision, firstPublishedAt, approvedAt, approvedBy }
}

function workingFields(draft: ContentDraft) {
  const { title, summary, slug, body, coverAssetId, coverAlt, coverPosition, discordTeaser, releaseDetails } = draft
  return { title, summary, slug, body, coverAssetId, coverAlt, coverPosition, discordTeaser, releaseDetails }
}

function message(error: unknown) {
  if (error instanceof Error && error.name === `QuotaExceededError`) return `This device is out of space for drafts. Free up some space and try again.`
  return publicErrorMessage(error, `Could not save this draft. Please try again.`)
}
