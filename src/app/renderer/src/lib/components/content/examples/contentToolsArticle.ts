import type { OutputData } from '@bloklabs/core'
import { createContentDraft } from '../contentTemplates'
import { contentExampleAssetId } from './contentExampleArticles'

export function createContentToolsArticle(accountId: number, now = new Date()) {
  const draft = createContentDraft(`release`, accountId, { id: `content-example-editor-tools-v1`, now: now.toISOString() })
  const blocks: OutputData[`blocks`] = [
    { id: `tools-intro`, type: `paragraph`, data: { text: `An article can be more than a wall of text. This draft brings together the new tools, with a few awkward examples to make sure they work just as well after saving, sharing, and opening the preview.` } },
    { id: `tools-heading`, type: `header`, data: { text: `A little less digging, a little more detail`, level: 2 } },
    { id: `tools-formatting`, type: `paragraph`, data: { text: `Try selecting this <b>bold text</b>, this <i>italic aside</i>, or <mark>the highlighted detail</mark>, then clear its formatting. The words should stay right where they are.` } },
    { id: `tools-image`, type: `image`, data: { url: `spellbook-asset:${contentExampleAssetId(`serverMap`)}`, caption: `A wide view, before the finer details.`, alt: `A fantasy map of three community servers.` } },
    { id: `tools-toggle`, type: `toggle`, data: { text: `What changed for server hosts?` }, content: [`tools-toggle-copy`, `tools-nested-toggle`] },
    { id: `tools-toggle-copy`, type: `paragraph`, parent: `tools-toggle`, data: { text: `The short answer is up here. The longer answer can stay tucked away until someone wants to read it. Click this paragraph in Layers while the section is closed to jump straight into the details.` } },
    { id: `tools-nested-toggle`, type: `toggle`, parent: `tools-toggle`, data: { text: `And the smaller details?` }, content: [`tools-nested-copy`] },
    { id: `tools-nested-copy`, type: `paragraph`, parent: `tools-nested-toggle`, data: { text: `Nested sections should open around the paragraph you are editing. Reordering the outer section should bring all these details along with it.` } },
    { id: `tools-code-heading`, type: `header`, data: { text: `A small server configuration`, level: 2 } },
    { id: `tools-code-copy`, type: `paragraph`, data: { text: `Code keeps its line breaks, indentation, and punctuation. A longer line checks that it stays inside its own space.` } },
    { id: `tools-code`, type: `code`, data: { code: `// A small server configuration\nconst server = {\n  name: 'One more round',\n  welcome: 'Bring a friend, ask for help, and enjoy the evening.',\n  invite: 'https://chivalry2.dev/?community=weekend-hosts-and-regulars-with-a-deliberately-long-invitation-reference'\n}\n\nconsole.log(server.welcome)`, language: `javascript`, filename: `serverConfig.js`, lineNumbers: true } },
    { id: `tools-code-plain`, type: `code`, data: { code: `Map: The Fighting Pit\nRound 1: Ready\nRound 2: Waiting for players\nNames: Åsa, Søren, Zoë\nLiteral text: <announcement> & "one more round"`, language: `plain text` } },
    { id: `tools-link-heading`, type: `header`, data: { text: `Somewhere useful to go next`, level: 2 } },
    { id: `tools-bookmark`, type: `bookmark`, data: { url: `https://chivalry2.dev/`, title: `SpellBook — a home for your community`, description: `The full story, the latest download, and a place to find your next good evening on the battlefield.`, domain: `chivalry2.dev` } },
    { id: `tools-link-copy`, type: `paragraph`, data: { text: `Add a link card from the block menu to try a new address. Its title, description, and image come from the linked page. A failed lookup keeps the address so it can be retried.` } },
    { id: `tools-video-heading`, type: `header`, data: { text: `A moving picture`, level: 2 } },
    { id: `tools-embed`, type: `embed`, data: { service: `youtube`, source: `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, embed: `https://www.youtube.com/embed/aqz-KE-bpKQ`, kind: `iframe`, width: 560, height: 315, caption: `Big Buck Bunny — an example video from Blender.`, captionVisible: true } },
    { id: `tools-ending`, type: `paragraph`, data: { text: `And back to the article. The text should return to the same reading column after a wide image, a section, a code sample, a link card, or a video.` } }
  ]
  return { ...draft, title: `Editor tools stress test`, slug: `editor-tools-stress-test`,
    summary: `Nested sections, code, link cards, video, and a little formatting to clear. A draft for trying the new editor tools.`,
    coverAssetId: contentExampleAssetId(`contentDesk`), coverAlt: `A grimoire floating in violet light.`, body: { blocks },
    releaseDetails: { version: `0.0.0-tools`, estimateType: `tba` as const, estimate: ``, releasedOn: `` },
    discordTeaser: { ...draft.discordTeaser, summaryOverride: `A few new ways to tell the whole story. Try the new editor tools in this example draft.` } }
}
