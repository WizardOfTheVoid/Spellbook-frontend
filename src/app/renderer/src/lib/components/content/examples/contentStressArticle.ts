import type { OutputData } from '@bloklabs/core'
import { createContentDraft } from '../contentTemplates'
import { contentExampleAssetId, type ContentExampleArt } from './contentExampleArticles'
import { createContentToolsArticle } from './contentToolsArticle'
import { createContentCompareArticle } from './contentCompareArticle'
import { createContentGalleryBlocks } from './contentGalleryBlocks'

type ContentBlock = OutputData[`blocks`][number]

export function createContentStressArticle(accountId: number, now = new Date()) {
  const draft = createContentDraft(`release`, accountId, { id: `content-example-layout-stress-test-v1`, now: now.toISOString() })
  const blocks: ContentBlock[] = []
  function add(type: string, data: Record<string, unknown>, parent?: ContentBlock) {
    const block: ContentBlock = { id: `content-stress-block-${blocks.length + 1}`, type, data }
    if (parent) { block.parent = parent.id
      parent.content = [...(parent.content ?? []), block.id!] }
    blocks.push(block)
    return block
  }
  const paragraph = (text: string, parent?: ContentBlock) => add(`paragraph`, { text }, parent)
  const heading = (text: string, level = 2, parent?: ContentBlock) => add(`header`, { text, level }, parent)
  const list = (text: string, style = `unordered`, depth = 0, extra = {}) => add(`list`, { text, style, depth, ...extra })
  const image = (art: ContentExampleArt, caption: string, extra = {}, parent?: ContentBlock) => add(`image`, {
    url: `spellbook-asset:${contentExampleAssetId(art)}`, alt: caption, caption, ...extra
  }, parent)

  paragraph(`A quiet opening, before the page gets busy. This draft brings the awkward cases together: short and long paragraphs, lists that run over several lines, small pictures, wide pictures, and details that need a little more room. It is a place to check the whole reading experience before a real announcement goes out.`)
  heading(`A long weekend, a busy server, and enough stories to fill more than one very tidy announcement`)
  paragraph(`Friday started with a familiar map and a few regulars. By Saturday, the server had become a meeting place for old teammates, first-time players, and the hosts trying to keep the evening moving. Some people wanted a serious match. Others had come for a laugh. The useful part was giving everyone enough context to find their place without turning a simple welcome into a wall of rules.`)
  paragraph(`Short paragraph. Same edges.`)
  paragraph(`A little <b>bold emphasis</b>, a quieter <i>aside in italics</i>, an <u>underlined detail</u>, and an inline command such as <code>/sb-profile</code> should all sit comfortably in the same sentence. A <a href="https://chivalry2.dev/">normal link to SpellBook</a> belongs in the flow, too.`)
  heading(`The details people actually asked about`, 3)
  list(`<b>A clear welcome.</b> Tell people where they are, what the evening is about, and how to ask for help. This deliberately longer item wraps across several lines so the second line should line up with its own text, while the next item keeps the same starting point.`)
  list(`For new players: explain the one rule that will save the most confusion.`, `unordered`, 1)
  list(`For returning regulars: say what has changed since last time.`, `unordered`, 1)
  list(`A smaller detail inside that explanation should remain visibly nested.`, `unordered`, 2)
  list(`Back at the main level, leave room for the next good question.`)
  image(`guildHall`, `A wide view of the guild hall. The picture has more room than the reading column, while this longer caption stays balanced beneath it and can wrap without pushing anything off the page.`)
  heading(`Three steps, with enough detail to wrap`)
  list(`Choose a time that works for the people doing the hosting, then leave enough room for the first match to settle before changing maps.`, `ordered`, 0, { start: 4 })
  list(`Share a short invitation with the community. Keep the full details in the article, where people can read at their own pace.`, `ordered`)
  list(`Bring the useful feedback back to the team, including the things that felt awkward even when nothing actually broke.`, `ordered`)
  add(`quote`, { text: `“The best bit was not the score at the end. It was recognising a few names, seeing someone new settle in, and realising we had all stayed for one more round.”`, size: `large` })
  heading(`A note from the hosts`, 3)
  const callout = add(`callout`, { emoji: `💜`, textColor: null, backgroundColor: null })
  paragraph(`<b>Leave some room for the unexpected.</b> A good plan helps, but a good host also knows when to give the evening a little breathing space.`, callout)
  paragraph(`This second paragraph checks that a note can hold more than a single sentence without losing its own padding.`, callout)
  heading(`The small picture matters, too`)
  image(`herald`, `A smaller, centred image keeps its own size instead of stretching to fill the article.`, { width: 48, alignment: `center` })
  paragraph(`A short bridge between the picture and the next section. The reading column returns to the same place after a wide image, a small image, a list, or a note.`)
  add(`divider`, {})
  heading(`Before the doors open`)
  list(`Welcome message checked and ready.`, `checklist`, 0, { checked: true })
  list(`A longer checklist item: leave the invitation with someone else for a quick read, then check that it still makes sense when they have none of the background from the planning conversation.`, `checklist`, 0, { checked: false })
  list(`One last look at the server list.`, `checklist`, 0, { checked: false })
  heading(`A table with short labels and longer answers`)
  const table = add(`table`, { withHeadings: true, withHeadingColumn: false, stretched: true, content: [], colWidths: [190, 360, 280] })
  const rows = [
    [`Part of the evening`, `What people need to know`, `Who is looking after it`],
    [`Opening match`, `A familiar map, a short welcome, and enough time for new arrivals to settle before the next round.`, `The host and the first moderator on the server.`],
    [`Community break`, `A relaxed change of pace. Longer explanations should wrap inside this cell without moving the whole page sideways.`, `A second host, with a regular ready to help.`],
    [`Last round`, `Short and sweet.`, `Everyone still standing.`]
  ]
  table.data.content = rows.map(row => row.map(text => ({ blocks: [paragraph(text, table).id!] })))
  paragraph(`On a narrow screen, a wide table can scroll within its own space. The paragraph after it should still be easy to read.`)
  heading(`Two perspectives, side by side`)
  const columns = add(`column_list`, {})
  const left = add(`column`, { widthRatio: 1 }, columns)
  heading(`From the host`, 3, left)
  paragraph(`Keep the next step clear. Make the welcome useful. Leave the complicated details somewhere people can come back to when they need them.`, left)
  const right = add(`column`, { widthRatio: 1 }, columns)
  heading(`From the player`, 3, right)
  paragraph(`Tell me what is happening, give me a way to ask for help, and let me get into the match. I can read the longer story after the round.`, right)
  heading(`Long words, links, and the edges of the page`)
  const longUrl = `https://chivalry2.dev/?communityPreview=${`aVeryLongUnbrokenInvitationCode`.repeat(6)}`
  paragraph(`A deliberately long link: <a href="${longUrl}">${longUrl}</a>`)
  paragraph(`And a long inline reference: <code>${`weekend-community-session-`.repeat(9)}</code>. Both should wrap safely while keeping the surrounding paragraph in its normal reading column.`)
  paragraph(`Names and symbols matter as well: Jonas, Åsa, Søren, Zoë, “one more round”, 25–30 players, a 100% effort, and a small 💜 for the people keeping things welcoming.`)
  image(`serverMap`, `A wider world to finish the story. Three communities, several good evenings, and plenty of room for the next match.`)
  heading(`Changelog`)
  for (const [title, detail] of [
    [`A calmer opening`, `Title, introduction, and the first paragraph share one reading column.`],
    [`Room for images`, `Wide artwork can extend past the text without leaning to one side.`],
    [`Lists with some depth`, `Nested bullets, ordered steps, and checklists keep their own indentation.`],
    [`The awkward details`, `Long links, inline references, quotes, notes, tables, and columns all have a place.`]
  ]) list(`<b>${title}.</b> ${detail}`)
  heading(`One more round`, 3)
  paragraph(`At the end of the evening, the useful thing is still simple: people found a place to play, knew where to ask a question, and had a reason to come back. A long article should be able to carry all that detail without making the reader work to find their way through it.`)

  add(`divider`, {})
  heading(`The extended edition: every way to tell the story`)
  paragraph(`The rest of this article is deliberately busy. Open the sections, move a whole group, change an image, and come back after saving. Short notes and long explanations should feel like parts of the same article.`)
  blocks.push(...createContentToolsArticle(accountId, now).body.blocks)
  heading(`Show the change, then look a little closer`)
  const comparisons = createContentCompareArticle(accountId, now).body.blocks
  blocks.push(...comparisons)
  const comparison = comparisons.find(block => block.type === `imageCompare`)!
  for (const position of [0, 100]) {
    add(`imageCompare`, { ...structuredClone(comparison.data), position,
      caption: `The divider starts ${position === 0 ? `all the way to the left` : `all the way to the right`}. Bring it back across the picture to reveal the other view. A longer caption should remain readable when this comparison is viewed on a small screen.` })
  }

  heading(`Pictures do not all need the same amount of space`)
  image(`guildHall`, `The full-width view: artwork reaches beyond the reading column, with equal space on either side.`, { width: 100, alignment: `center` })
  paragraph(`After the wide picture, the text returns to its familiar edges. The next two pictures are deliberately smaller and aligned to opposite sides.`)
  image(`serverMap`, `A small map on the left, with a caption long enough to wrap over several lines without borrowing the paragraph's width.`, { width: 36, alignment: `left` })
  image(`herald`, `A smaller announcement on the right.`, { width: 36, alignment: `right` })
  image(`contentDesk`, ``, { width: 18, alignment: `center`, alt: `A small grimoire illustration with no visible caption.` })
  paragraph(`A small image without a caption should not leave the next paragraph stranded in an empty caption area.`)
  blocks.push(...createContentGalleryBlocks())

  heading(`A little hierarchy inside a very long page`, 2)
  heading(`A closer look`, 3)
  heading(`One detail at a time`, 4)
  paragraph(`<b>Bold beside <i>bold and italic</i></b>, <u>an underlined phrase</u>, <s>a detail we changed our minds about</s>, and <mark style="background-color: #ffe296; color: #18202c">one highlighted sentence</mark>. Formatting can change without moving the text column.`)
  paragraph(`One paragraph with a soft line break.<br>The next line belongs to that same paragraph.<br><br>A little breathing room, followed by <code>/sb-profile</code> and a <a href="https://chivalry2.dev/news">short link</a>.`)
  paragraph(`International names and text: Åsa, Søren, Zoë, Łukasz, Ελληνικά, 日本語の文章, العربية — أهلاً, עברית — שלום, and a few familiar symbols: ✓ → ↔ ½ ± 25–30 💜.`)
  paragraph(`Non-breaking spaces keep 10 000 and 25 ms together. An awkward reference still needs to wrap: <code>${`community-release-reference`.repeat(12)}</code>.`)
  paragraph(``)
  paragraph(`Back to an ordinary sentence after the empty paragraph.`)

  heading(`A release table with enough rows to get comfortable`)
  const releaseTable = add(`table`, { withHeadings: true, withHeadingColumn: true, stretched: true, content: [], colWidths: [110, 170, 380, 150, 180, 260] })
  const areas = [`Content`, `Server browser`, `Player profiles`, `Notifications`, `Teams`, `Evidence`]
  const releaseRows = [[`Version`, `Area`, `What changed`, `Status`, `Who checked it`, `Reference`], ...Array.from({ length: 20 }, (_, index) => [
    `0.0.${index + 1}`, areas[index % areas.length],
    index % 3 === 0 ? `A longer note about the small changes people notice during a busy evening. It wraps inside its own cell, beside much shorter values, without stretching the whole page.` : `A clearer next step and a little less clicking.`,
    index % 4 === 0 ? `Needs another look` : `Checked`, index % 2 === 0 ? `Host and moderator` : `Community team`,
    `<code>SB-${String(index + 1).padStart(3, `0`)}-${`a-long-reference-`.repeat(4)}</code>`
  ])]
  releaseTable.data.content = releaseRows.map((row, rowIndex) => row.map((text, columnIndex) => ({ blocks: [
    paragraph(text, releaseTable).id!,
    ...(rowIndex === 3 && columnIndex === 2 ? [paragraph(`A second paragraph in the same cell, with <b>emphasis</b> and a <a href="https://chivalry2.dev/">useful link</a>.`, releaseTable).id!] : [])
  ] })))
  paragraph(`That table can scroll sideways on a phone. This sentence should still fit normally, and the next section should start at the same place as the earlier ones.`)

  heading(`Three columns with very different amounts of content`)
  const unevenColumns = add(`column_list`, {})
  const shortColumn = add(`column`, { widthRatio: 1 }, unevenColumns)
  heading(`The short version`, 3, shortColumn)
  paragraph(`Choose a server. Bring a friend. Stay for another round.`, shortColumn)
  add(`quote`, { text: `One good evening is a good place to start.`, size: `default` }, shortColumn)
  const wideColumn = add(`column`, { widthRatio: 2 }, unevenColumns)
  heading(`The longer story`, 3, wideColumn)
  paragraph(`This column has more room and more to say. A nested image, a longer paragraph, and a second note should stay together when the column group moves. On a narrow screen, the columns become one readable sequence.`, wideColumn)
  image(`guildHall`, `An image inside the wider column.`, { width: 100 }, wideColumn)
  paragraph(`The text after the image still belongs to this column.`, wideColumn)
  const detailedColumn = add(`column`, { widthRatio: 1 }, unevenColumns)
  heading(`Open the details`, 3, detailedColumn)
  const columnToggle = add(`toggle`, { text: `A note inside the third column` }, detailedColumn)
  const nestedCallout = add(`callout`, { emoji: `🧭`, textColor: null, backgroundColor: null }, columnToggle)
  paragraph(`A small note inside a section inside a column. Moving the outer group should bring every part along.`, nestedCallout)
  add(`list`, { text: `Checked with the whole group open.`, style: `checklist`, depth: 0, checked: true }, nestedCallout)

  heading(`Longer sections, tucked away until you need them`)
  const appendix = add(`toggle`, { text: `Read the full evening notes` })
  paragraph(`A section can contain more than a single paragraph. These notes include another section, a picture, and a sample configuration.`, appendix)
  const details = add(`toggle`, { text: `Show the map and its notes` }, appendix)
  image(`serverMap`, `A smaller map inside a nested section.`, { width: 64, alignment: `right` }, details)
  const configuration = add(`toggle`, { text: `Show the example configuration` }, details)
  add(`code`, { language: `json`, filename: `evening.json`, lineNumbers: true,
    code: JSON.stringify({ name: `One more round`, players: [`Åsa`, `Søren`, `Zoë`], welcome: `A clear welcome, a familiar map, and a little room for the unexpected.`, notes: `<announcement> & "friends"`, reference: `weekend-`.repeat(30) }, null, 2) }, configuration)
  paragraph(`The last paragraph in the deepest section. Clicking it in Layers should open the sections around it.`, configuration)

  heading(`A changelog that takes more than one screen`)
  for (const [index, area] of Array.from({ length: 12 }, (_, index) => [index, areas[index % areas.length]] as const)) {
    heading(`${String(index + 1).padStart(2, `0`)} · ${area}`, 3)
    paragraph(`A few notes from ${area.toLowerCase()}. This group mixes short items, a longer explanation, and a nested detail so that repeated sections remain easy to scan.`)
    list(`<b>Changed:</b> a clearer next step where people were most likely to pause.`)
    list(`A longer detail for anyone who wants the whole explanation: keep the useful part close to the action, leave the extra context nearby, and make the result understandable after coming back to the page later.`, `unordered`, 1)
    list(`Checked after saving and reopening the article.`, `checklist`, 0, { checked: index % 2 === 0 })
  }
  add(`divider`, {})
  heading(`Still the same article, right to the end`)
  paragraph(`After the pictures, tables, columns, comparisons, and folded-away details, this is the ordinary reading column again. The final download action should have the same room to breathe as the one at the beginning.`)
  return { ...draft, title: `Layout stress test`, slug: `layout-stress-test`,
    summary: `An extended release draft with every content block, image comparisons, nested sections, long tables, uneven columns, code, video, and deliberately awkward text.`,
    coverAssetId: contentExampleAssetId(`contentDesk`), coverAlt: `An open grimoire floating in violet light.`, body: { blocks },
    releaseDetails: { version: `0.0.0-preview`, estimateType: `tba` as const, estimate: ``, releasedOn: `` },
    discordTeaser: { ...draft.discordTeaser, summaryOverride: `A long read, a wide view, and all the awkward details in one place. A layout draft for the next SpellBook story.` } }
}
