import { PublicError } from '@spellbook/shared/publicErrors'
import type { ContentExampleArt } from './contentExampleArticles'

const images: Record<ContentExampleArt, string> = {
  contentDesk: new URL(`./assets/contentDesk.png`, import.meta.url).href,
  herald: new URL(`./assets/herald.png`, import.meta.url).href,
  guildHall: new URL(`./assets/guildHall.png`, import.meta.url).href,
  serverMap: new URL(`./assets/serverMap.png`, import.meta.url).href,
  compareDrafts: new URL(`./assets/compareDrafts.png`, import.meta.url).href,
  compareLayers: new URL(`./assets/compareLayers.png`, import.meta.url).href
}

export async function loadContentExampleImage(art: ContentExampleArt): Promise<Blob> {
  const response = await fetch(images[art])
  if (!response.ok) throw new PublicError(`Could not load example artwork.`)
  return await response.blob()
}
