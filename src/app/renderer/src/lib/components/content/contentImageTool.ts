import type { ImageConstructorOptions } from '@bloklabs/core/tools'
import { trackContentMediaCaption } from './contentMediaCaption'

export function createContentImageTool(Image: typeof import('@bloklabs/core/tools').Image) {
  return class ContentImage extends Image {
    constructor(private readonly options: ImageConstructorOptions) { super(options) }

    render() {
      const element = super.render()
      trackContentMediaCaption(element, () => this.options.block.dispatchChange())
      return element
    }
  }
}
