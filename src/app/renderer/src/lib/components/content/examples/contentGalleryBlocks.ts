import type { OutputData } from '@bloklabs/core'
import { contentExampleAssetId, type ContentExampleArt } from './contentExampleArticles'

type GalleryImage = [ContentExampleArt, string]

export function createContentGalleryBlocks(): OutputData[`blocks`] {
  const blocks: OutputData[`blocks`] = []
  function add(type: string, data: Record<string, unknown>, parent?: OutputData[`blocks`][number]) {
    const block = { id: `content-gallery-block-${blocks.length + 1}`, type, data, ...(parent && { parent: parent.id }) }
    if (parent) parent.content = [...parent.content ?? [], block.id]
    blocks.push(block)
    return block
  }
  const heading = (text: string, level = 3) => add(`header`, { text, level })
  const image = ([art, caption]: GalleryImage, parent?: OutputData[`blocks`][number]) => add(`image`, {
    url: `spellbook-asset:${contentExampleAssetId(art)}`, alt: caption || `An open grimoire in violet light.`, caption, width: 100, alignment: `center`
  }, parent)
  function row(images: GalleryImage[]) {
    const group = add(`column_list`, {})
    for (const picture of images) image(picture, add(`column`, { widthRatio: 1 }, group))
  }

  heading(`Image galleries, one story at a time`, 2)
  add(`paragraph`, { text: `Pictures can tell the story together. These galleries use ordinary columns and images: each picture keeps its own caption and can be edited or moved with the rest of the article.` })
  heading(`A pair of views`)
  row([[`guildHall`, `The hall before everyone arrives.`], [`herald`, `A longer caption beside a short one: a quiet invitation, ready to share when the doors open and the first players find their way inside.`]])
  heading(`Four pictures, two rows`)
  row([[`contentDesk`, `A new story starts here.`], [`serverMap`, `A wider world, with room for the next evening.`]])
  row([[`herald`, `The invitation goes out.`], [`guildHall`, `The gathering place, after the first round.`]])
  heading(`Three moments from the same evening`)
  row([[`serverMap`, `Find your place.`], [`guildHall`, `Bring a friend and stay for another round.`], [`contentDesk`, ``]])
  heading(`A lead picture and the details below`)
  image([`guildHall`, `One wide view introduces the scene. Two smaller pictures below bring the story back to the details.`])
  row([[`herald`, `A closer look at the invitation.`], [`serverMap`, `The next place to explore, with a caption that can wrap naturally on a small screen.`]])
  add(`paragraph`, { text: `After the galleries, the article returns to the same reading column. On a phone, each row becomes a simple sequence of pictures and captions.` })
  return blocks
}
