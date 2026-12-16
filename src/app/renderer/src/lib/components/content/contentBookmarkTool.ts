import type { BlockTool, PasteEvent, SanitizerConfig } from '@bloklabs/core'
import type { BookmarkConstructorOptions } from '@bloklabs/core/tools'
import { parseContentBookmarkMetadata, parseContentBookmarkUrl, type ContentBookmarkMetadata } from '@spellbook/shared/contentBookmarks'
import { lookupContentBookmark } from './contentBookmarkApi'

type BookmarkConstructor = typeof import('@bloklabs/core/tools').Bookmark
type BookmarkCard = InstanceType<BookmarkConstructor> & Pick<BlockTool, `renderSettings`>
type BookmarkDraftData = ReturnType<BookmarkCard[`save`]> & { inputUrl?: string, editUrl?: string }
const maxInputLength = 2048
const bookmarkInputText = (value: unknown) => typeof value === `string` ? value.slice(0, maxInputLength) : ``
const invalidLinkMessage = `Enter a website link starting with http:// or https://.`
const previewErrorMessage = `Could not load the link preview. Try again.`

export function createContentBookmarkTool(Bookmark: BookmarkConstructor) {
  return class ContentBookmark extends Bookmark {
    static get sanitize(): SanitizerConfig { return { ...Bookmark.sanitize, inputUrl: `plaintext`, editUrl: `plaintext` } }

    private container: HTMLElement | null = null
    private card: BookmarkCard | null = null
    private savedUrl = ``
    private enteredUrl = ``
    private readonlyMode: boolean
    private pending = false
    private editing = false
    private message = ``
    private generation = 0

    constructor(private readonly options: BookmarkConstructorOptions) {
      super({ ...options, data: { url: `` } })
      const data = parseContentBookmarkMetadata(options.data)
      this.savedUrl = data?.url ?? ``
      const inputUrl = options.data?.inputUrl
      this.enteredUrl = typeof inputUrl === `string` ? bookmarkInputText(inputUrl) : this.savedUrl
      this.readonlyMode = options.readOnly
      if (data && Object.keys(data).length > 1) this.card = this.createCard(data)
      if (this.card && typeof options.data.editUrl === `string`) {
        this.enteredUrl = bookmarkInputText(options.data.editUrl)
        this.editing = true
      }
    }

    render() {
      this.container = super.render()
      this.display()
      return this.container
    }

    save(): BookmarkDraftData {
      if (this.card) return { ...this.card.save(), ...(this.editing && this.enteredUrl !== this.savedUrl ? { editUrl: this.enteredUrl } : {}) }
      const data: BookmarkDraftData = { url: this.savedUrl }
      if (this.enteredUrl !== this.savedUrl) data.inputUrl = this.enteredUrl
      return data
    }

    validate(data: BookmarkDraftData) { return Boolean(parseContentBookmarkUrl(data.url) || bookmarkInputText(data.inputUrl).trim()) }

    setReadOnly(state: boolean) {
      this.readonlyMode = state
      this.display()
    }

    renderSettings() {
      const settings = this.card?.renderSettings?.()
      const menu = Array.isArray(settings) ? settings : []
      return this.readonlyMode || !this.card ? menu : [...menu, { name: `bookmark-edit-url`, title: `Edit link`, closeOnActivate: true, onActivate: () => {
        this.editing = true
        this.display()
        const input = this.container?.querySelector(`input`)
        input?.focus()
        input?.select()
      } }]
    }

    onPaste(event: PasteEvent) {
      if (event.type === `pattern` && `data` in event.detail && typeof event.detail.data === `string`) void this.load(event.detail.data)
    }

    removed() { this.generation++ }

    private createCard(data: ContentBookmarkMetadata) {
      return new Bookmark({ ...this.options, origin: undefined, readOnly: this.readonlyMode, data }) as BookmarkCard
    }

    private display() {
      if (!this.container) return
      if (this.card && !this.editing) this.container.replaceChildren(this.card.render())
      else if (this.readonlyMode) this.container.replaceChildren(this.createCard({ url: this.savedUrl }).render())
      else this.container.replaceChildren(this.createForm())
    }

    private createForm() {
      const form = document.createElement(`form`)
      form.className = `blok-bookmark__placeholder`
      form.noValidate = true
      form.setAttribute(`aria-busy`, String(this.pending))
      Object.assign(form.style, { display: `flex`, flexWrap: `wrap`, gap: `0.5rem`, alignItems: `center` })
      const input = document.createElement(`input`)
      input.type = `text`
      input.inputMode = `url`
      input.maxLength = maxInputLength
      input.spellcheck = false
      input.setAttribute(`aria-label`, `Link URL`)
      input.placeholder = `https://example.com`
      input.value = this.enteredUrl
      input.disabled = this.pending
      Object.assign(input.style, { flex: `1`, minWidth: `10em`, padding: `0.4em`, background: `transparent`, color: `inherit` })
      input.addEventListener(`input`, () => {
        this.enteredUrl = bookmarkInputText(input.value)
        this.options.block.dispatchChange()
      })
      input.addEventListener(`keydown`, event => {
        if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== `s`) event.stopPropagation()
      })
      input.addEventListener(`paste`, event => event.stopPropagation())
      const button = document.createElement(`button`)
      button.type = `submit`
      button.disabled = this.pending
      button.textContent = this.pending ? `Loading…` : this.message ? `Retry` : this.card ? `Update link` : `Add link`
      Object.assign(button.style, { padding: `0.4em 0.65em`, border: `1px solid currentColor`, borderRadius: `0.35em`, cursor: `pointer` })
      form.append(input, button)
      if (this.card) {
        const cancel = document.createElement(`button`)
        cancel.type = `button`
        cancel.textContent = `Cancel`
        cancel.addEventListener(`click`, () => {
          this.editing = false
          this.enteredUrl = this.savedUrl
          this.message = ``
          this.display()
          this.options.block.dispatchChange()
        })
        form.append(cancel)
      }
      if (this.message) {
        const feedback = document.createElement(`span`)
        feedback.setAttribute(`role`, `status`)
        feedback.style.flexBasis = `100%`
        feedback.textContent = this.message
        form.append(feedback)
      }
      form.addEventListener(`submit`, event => {
        event.preventDefault()
        void this.load(input.value)
      })
      return form
    }

    private async load(value: string) {
      if (this.readonlyMode || this.pending) return
      const enteredUrl = bookmarkInputText(value)
      const inputChanged = this.enteredUrl !== enteredUrl
      this.enteredUrl = enteredUrl
      const url = parseContentBookmarkUrl(value)
      if (!url) {
        this.message = invalidLinkMessage
        this.display()
        if (inputChanged) this.options.block.dispatchChange()
        return
      }
      const generation = ++this.generation
      const urlChanged = this.savedUrl !== url.href
      if (this.card && !urlChanged) {
        this.enteredUrl = url.href
        this.editing = false
        this.message = ``
        this.display()
        this.options.block.dispatchChange()
        return
      }
      this.card = null
      this.savedUrl = url.href
      this.pending = true
      this.message = ``
      this.display()
      if (urlChanged || inputChanged) this.options.block.dispatchChange()
      try {
        const metadata = await lookupContentBookmark(url.href)
        if (generation !== this.generation) return
        this.card = this.createCard({ ...metadata, url: url.href })
        this.enteredUrl = url.href
        this.editing = false
        this.options.block.dispatchChange({ derived: true, from: [`url`] })
      } catch {
        if (generation === this.generation) this.message = previewErrorMessage
      } finally {
        if (generation === this.generation) {
          this.pending = false
          this.display()
        }
      }
    }
  }
}
