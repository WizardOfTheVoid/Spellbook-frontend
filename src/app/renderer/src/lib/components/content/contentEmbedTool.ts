import type { EmbedConstructorOptions } from '@bloklabs/core/tools'
import { trackContentMediaCaption } from './contentMediaCaption'

type EmbedConstructor = typeof import('@bloklabs/core/tools').Embed

export function createContentEmbedTool(Embed: EmbedConstructor) {
  return class ContentEmbed extends Embed {
    private element: HTMLElement | null = null

    constructor(private readonly options: EmbedConstructorOptions) { super(options) }

    render() {
      const element = super.render()
      this.element = element
      trackContentMediaCaption(element, () => this.options.block.dispatchChange())
      return element
    }

    save() {
      const data = super.save()
      const caption = this.element?.querySelector(`[data-role="embed-caption"]`)
      return caption ? { ...data, caption: caption.textContent ?? `` } : data
    }
  }
}
