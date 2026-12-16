import type { BlockToolConstructorOptions } from '@bloklabs/core'
import { hasImageCompareContent, normalizeImageCompareData, swapImageCompareSides, type ImageCompareData, type ImageCompareSideName } from './imageCompareModel'
import { createImageCompareFigure, mountImageCompare } from './imageCompareView'

export class ImageCompareTool {
  static get toolbox() { return { title: `Before / After`, icon: `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M10 1v18M3 14l4-5 3 3m0 1 3-4 4 5"/></svg>`, searchTerms: [`before`, `after`, `compare`, `comparison`] } }
  static get isReadOnlySupported() { return true }
  static get acceptsChildren() { return false }
  static get sanitize() { return { before: { url: `plaintext`, alt: `plaintext`, label: `plaintext` }, after: { url: `plaintext`, alt: `plaintext`, label: `plaintext` }, caption: `plaintext` } }

  private data: ImageCompareData
  private root: HTMLElement | null = null
  private visual: HTMLElement | null = null
  private controls: HTMLElement | null = null
  private controller: ReturnType<typeof mountImageCompare> | null = null
  private generation = { before: 0, after: 0 }
  private pending = new Map<ImageCompareSideName, Promise<void>>()
  private errors = { before: ``, after: `` }
  private disposed = false
  private readOnly: boolean
  private fields = new Map<HTMLInputElement, () => string>()
  private slots: Partial<Record<ImageCompareSideName, { choose: HTMLButtonElement, remove: HTMLButtonElement, error: HTMLParagraphElement }>> = {}

  constructor(private readonly options: BlockToolConstructorOptions) {
    this.data = normalizeImageCompareData(options.data)
    this.readOnly = options.readOnly
  }

  render() {
    this.controller?.destroy()
    this.fields.clear()
    this.slots = {}
    this.root = document.createElement(`div`)
    this.root.className = `content-image-compare-tool`
    this.root.dataset.blokTool = `imageCompare`
    this.root.setAttribute(`data-blok-mutation-free`, `true`)
    this.visual = document.createElement(`div`)
    this.controls = document.createElement(`div`)
    this.controls.className = `content-image-compare-controls`
    this.controls.setAttribute(`data-blok-keyboard-owner`, ``)
    this.root.append(this.visual, this.controls)
    this.refresh()
    return this.root
  }

  async save(): Promise<ImageCompareData> {
    while (this.pending.size) await Promise.all([...this.pending.values()])
    return normalizeImageCompareData(this.data)
  }
  validate(data: ImageCompareData) { return hasImageCompareContent(data) }

  setPosition(position: number, commit = false) {
    if (this.disposed || this.readOnly) return
    this.data.position = normalizeImageCompareData({ position }).position
    if (commit) this.options.block.dispatchChange()
  }

  async uploadImage(side: ImageCompareSideName, file: File) {
    if (this.disposed || this.readOnly) return
    const generation = ++this.generation[side]
    this.errors[side] = ``
    const operation = this.upload(side, file, generation)
    this.pending.set(side, operation)
    this.refreshControls()
    try { await operation }
    finally {
      if (this.pending.get(side) === operation) this.pending.delete(side)
      if (!this.disposed) this.refreshControls()
    }
  }

  removeImage(side: ImageCompareSideName) {
    if (this.disposed || this.readOnly) return
    this.invalidate(side)
    this.data[side].url = ``
    this.refresh()
    this.options.block.dispatchChange()
  }

  swapSides() {
    if (this.disposed || this.readOnly) return
    this.invalidate(`before`)
    this.invalidate(`after`)
    this.data = swapImageCompareSides(this.data)
    this.refresh()
    this.options.block.dispatchChange()
  }

  focus() { this.root?.querySelector<HTMLElement>(`input[type="range"], button`)?.focus({ preventScroll: true }) }
  removed() { this.destroy() }
  destroy() { this.disposed = true
    this.invalidate(`before`)
    this.invalidate(`after`)
    this.controller?.destroy() }
  setReadOnly(value: boolean) { this.readOnly = value
    if (value) { this.invalidate(`before`)
      this.invalidate(`after`) }
    this.refresh() }

  private invalidate(side: ImageCompareSideName) { this.generation[side]++
    this.pending.delete(side)
    this.errors[side] = `` }

  private async upload(side: ImageCompareSideName, file: File, generation: number) {
    try {
      const image = await this.options.api.uploader.uploadByFile(file, { kind: `image`, tool: `imageCompare` })
      if (this.disposed || generation !== this.generation[side]) return
      this.data[side].url = image.url
      this.refreshVisual()
      this.options.block.dispatchChange()
    } catch {
      if (!this.disposed && generation === this.generation[side]) this.errors[side] = `Could not add this image. Try another image.`
    }
  }

  private refresh() { this.refreshVisual()
    this.refreshControls() }

  private refreshVisual() {
    if (!this.visual || this.disposed) return
    this.controller?.destroy()
    const figure = createImageCompareFigure(this.data)
    this.visual.replaceChildren(figure)
    this.controller = mountImageCompare(figure, { position: this.data.position,
      onInput: this.readOnly ? undefined : position => this.setPosition(position),
      onCommit: this.readOnly ? undefined : position => this.setPosition(position, true) })
  }

  private refreshControls() {
    if (!this.controls || this.disposed) return
    if (this.readOnly) { this.controls.replaceChildren()
      this.fields.clear()
      this.slots = {}
      return }
    if (!this.controls.childElementCount) this.createControls()
    for (const [input, read] of this.fields) if (input.value !== read()) input.value = read()
    for (const side of [`before`, `after`] as const) {
      const slot = this.slots[side]!
      slot.choose.textContent = this.pending.has(side) ? `Uploading…` : this.data[side].url ? `Replace image` : `Choose image`
      slot.remove.hidden = !this.data[side].url
      slot.error.textContent = this.errors[side]
      slot.error.hidden = !this.errors[side]
    }
  }

  private createControls() {
    for (const side of [`before`, `after`] as const) {
      const section = document.createElement(`section`)
      section.dataset.compareControls = side
      const heading = document.createElement(`strong`)
      heading.textContent = side === `before` ? `Before` : `After`
      const file = document.createElement(`input`)
      file.type = `file`
      file.accept = `image/png,image/jpeg,image/webp,image/avif,image/gif`
      file.hidden = true
      file.addEventListener(`change`, () => { const image = file.files?.[0]
        file.value = ``
        if (image) void this.uploadImage(side, image) })
      const actions = document.createElement(`div`)
      actions.className = `content-image-compare-actions`
      const choose = this.button(`Choose image`, () => file.click())
      const remove = this.button(`Remove`, () => this.removeImage(side))
      actions.append(choose, remove)
      section.append(heading, file, actions, this.field(`${heading.textContent} label`, () => this.data[side].label, value => {
        this.data[side].label = value
      }), this.field(`${heading.textContent} alternative text`, () => this.data[side].alt, value => { this.data[side].alt = value }))
      const error = document.createElement(`p`)
      error.className = `content-inline-error`
      error.setAttribute(`role`, `status`)
      section.append(error)
      this.slots[side] = { choose, remove, error }
      this.controls!.append(section)
    }
    const footer = document.createElement(`div`)
    footer.className = `content-image-compare-footer`
    footer.append(this.field(`Caption`, () => this.data.caption, value => { this.data.caption = value }), this.button(`Swap sides`, () => this.swapSides()))
    this.controls!.append(footer)
  }

  private field(label: string, read: () => string, change: (value: string) => void) {
    const wrapper = document.createElement(`label`)
    const title = document.createElement(`span`)
    title.textContent = label
    const input = document.createElement(`input`)
    input.type = `text`
    input.value = read()
    this.fields.set(input, read)
    input.setAttribute(`aria-label`, label)
    input.addEventListener(`input`, () => { change(input.value)
      this.refreshVisual()
      this.options.block.dispatchChange() })
    wrapper.append(title, input)
    return wrapper
  }

  private button(text: string, action: () => void) {
    const button = document.createElement(`button`)
    button.type = `button`
    button.textContent = text
    button.addEventListener(`click`, action)
    return button
  }
}
