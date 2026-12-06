import { createContentDraft } from '../contentTemplates'
import { normalizeImageCompareData } from '../imageCompare/imageCompareModel'
import { contentExampleAssetId } from './contentExampleArticles'

export function createContentCompareArticle(accountId: number, now = new Date()) {
  const draft = createContentDraft(`release`, accountId, { id: `content-example-image-compare-v1`, now: now.toISOString() })
  return { ...draft, title: `Before / After — a closer look`, slug: `before-and-after`,
    summary: `The same editor, two ways to find your place. Move the divider to compare Drafts and Layers.`,
    coverAssetId: contentExampleAssetId(`contentDesk`), coverAlt: `An open SpellBook in violet light.`,
    releaseDetails: { version: `0.0.0-compare`, estimateType: `tba` as const, estimate: ``, releasedOn: `` },
    discordTeaser: { ...draft.discordTeaser, summaryOverride: `Some changes are easier to show. Take a closer look with Before / After images.` },
    body: { blocks: [
      { id: `compare-example-heading`, type: `header`, data: { text: `From the big picture to the details`, level: 2 } },
      { id: `compare-example-intro`, type: `paragraph`, data: { text: `Drafts keeps your articles together. Layers helps you find the image, paragraph or section you want to work on. Here is the same article with each view open.` } },
      { id: `compare-example-images`, type: `imageCompare`, data: normalizeImageCompareData({
        before: { url: `spellbook-asset:${contentExampleAssetId(`compareDrafts`)}`, label: `Drafts view`, alt: `SpellBook Content showing its list of release drafts.` },
        after: { url: `spellbook-asset:${contentExampleAssetId(`compareLayers`)}`, label: `Layers view`, alt: `The same SpellBook article with its Layers list open.` },
        caption: `Drag the divider to see both ways of finding your place.`, position: 50
      }) },
      { id: `compare-example-ending`, type: `paragraph`, data: { text: `Use Before / After for a redesigned screen, a changed map, or any detail that is clearer in two pictures. Replace either image, give each side a name, and choose where the divider starts.` } }
    ] } }
}
