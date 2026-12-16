import type { OutputData } from '@bloklabs/core'
import type { ContentDraft, ContentKind } from '../contentTypes'
import { createContentDraft } from '../contentTemplates'

export const contentExampleArt = [`contentDesk`, `herald`, `guildHall`, `serverMap`, `compareDrafts`, `compareLayers`] as const
export type ContentExampleArt = typeof contentExampleArt[number]
export const contentExampleAssetId = (art: ContentExampleArt) => `content-example-art-${art}-v1`

const block = (type: string, data: Record<string, unknown>): OutputData[`blocks`][number] => ({ id: crypto.randomUUID(), type, data })
const heading = (text: string) => block(`header`, { text, level: 2 })
const paragraph = (text: string) => block(`paragraph`, { text })
const bullet = (text: string) => block(`list`, { text, style: `unordered`, depth: 0 })
const quote = (text: string) => block(`quote`, { text, size: `default` })
const picture = (art: ContentExampleArt, caption: string) => block(`image`, { url: `spellbook-asset:${contentExampleAssetId(art)}`, caption, alt: caption })

export function createContentExampleArticles(accountId: number, now = new Date()): ContentDraft[] {
  function article(key: string, kind: ContentKind, title: string, summary: string, cover: ContentExampleArt, coverAlt: string, daysAgo: number, teaser: string, blocks: OutputData[`blocks`], version = ``, releasedOn = ``) {
    const date = new Date(now.getTime() - daysAgo * 86_400_000).toISOString()
    const draft = createContentDraft(kind, accountId, { id: `content-example-${key}-v1`, now: date })
    return { ...draft, title, summary, slug: key, coverAssetId: contentExampleAssetId(cover), coverAlt, coverPosition: cover === `guildHall` ? 58 : 50,
      body: { blocks }, discordTeaser: { ...draft.discordTeaser, summaryOverride: teaser },
      releaseDetails: kind === `release` ? { version, estimateType: releasedOn ? `day` as const : `month` as const, estimate: releasedOn || `2026-12`, releasedOn } : null }
  }
  return [
    article(`release-content-update`, `release`, `The Content Update`, `A proper home for release notes, community stories, and everything worth sharing.`, `contentDesk`, `An open grimoire floating above a stone desk in violet light.`, 0,
      `**The Content Update** is taking shape. Rich articles, a cleaner writing space, and previews you can share with your team. Take a first look.`, [
        paragraph(`Some updates deserve more than a few lines in a changelog. We’re giving them room to breathe: a cover image, a proper introduction, and the details that make a change worth talking about.`),
        heading(`Features`),
        bullet(`<b>One place to write.</b> Releases and News share the same editor, so you can focus on the story.`),
        bullet(`<b>Make it yours.</b> Add images, headings, lists, and quotes. Drag the cover until the framing feels right.`),
        bullet(`<b>Keep things in order.</b> Arrange drafts your way and jump through an article from Layers.`),
        bullet(`<b>Get a second pair of eyes.</b> Share a read-only preview before the finished article goes out.`),
        picture(`guildHall`, `A little room to plan the next chapter together.`),
        heading(`The article and the invitation`),
        paragraph(`The article holds the full story. The Discord teaser is the invitation: a short message, one image, and a reason to read more. You can shape both without rewriting the same announcement twice.`),
        quote(`Less time fighting the format. More time telling people what changed.`),
        heading(`Changelog`),
        bullet(`Added the shared Releases and News workspace, with Drafts and Layers navigation.`),
        bullet(`Added cover positioning, draft ordering, image-rich previews, and internal preview links.`),
        bullet(`Kept the writing area focused, with more space and fewer distractions.`)
      ], `3.11.0`),
    article(`release-more-room-for-your-words`, `release`, `More room for your words`, `A small fix for announcements that need a little more space.`, `herald`, `A sealed parchment scroll and herald’s horn overlooking a castle at dusk.`, 8,
      `**SpellBook 3.10.1** fixes an issue where a longer server announcement could stop a command. Small patch, much less friction.`, [
        paragraph(`Server rules, event instructions, a friendly welcome. Sometimes a useful announcement needs more than a short sentence. An old message-length check could get in the way and stop the whole command.`),
        heading(`A small patch with a useful fix`),
        paragraph(`We’ve fixed the issue affecting longer serversay text. Your announcement can keep the context it needs, without a hidden length check cutting the command short.`),
        picture(`contentDesk`, `The right words deserve a little room.`),
        heading(`Changelog`),
        bullet(`Fixed an error where the serversay text limit could stop an entire command.`),
        heading(`Thanks for the reports`),
        paragraph(`The little things matter when you use them every day. Keep sending the awkward cases, the confusing moments, and the things that should have been easier. They help us find the next useful fix.`)
      ], `3.10.1`, `2026-11-14`),
    article(`release-closer-to-your-community`, `release`, `Your server, closer to your community`, `Live server panels, quicker navigation, and a handful of everyday improvements.`, `serverMap`, `Miniature castles linked by violet paths across a parchment map.`, 9,
      `**SpellBook 3.10.0** brings live server panels to Discord, adds F2 access to Game Server, and makes the everyday work a little smoother.`, [
        paragraph(`A server is more than a name in a list. It’s the regulars who come back, the team keeping things running, and the next match everyone is waiting for. This update brings a little more of that activity into view.`),
        heading(`Features`),
        bullet(`<b>Live server panels in Discord.</b> Show your server and player list in a channel, configured through /sb-wizard.`),
        bullet(`<b>One shortcut closer.</b> Press F2 to open Game Server directly, or choose your own shortcut in Settings.`),
        bullet(`<b>Your profile, from Discord.</b> Use /sb-profile to view and edit your SpellBook display name and linked PlayFab ID.`),
        picture(`guildHall`, `Better tools for the people keeping the community together.`),
        heading(`Changelog`),
        bullet(`Added live Discord server panels and quicker Game Server navigation.`),
        bullet(`Improved matching for shortened player names and clearer keyboard setup help.`),
        bullet(`Fixed cases where console key settings, required updates, or display-name changes did not behave as expected.`),
        paragraph(`There are plenty of smaller improvements in here too. The aim stays the same: make the useful things easier to reach, and keep the interruptions out of the way.`)
      ], `3.10.0`, `2026-11-13`),
    article(`community-people-behind-the-servers`, `news`, `The people behind the servers`, `A thank-you to the hosts, moderators, and regulars who make a community feel like home.`, `guildHall`, `A warmly lit guild hall prepared for a community gathering.`, 1,
      `A good server starts with good people. A small thank-you to the hosts, moderators, and regulars who keep the community welcoming.`, [
        paragraph(`You remember the matches, but you also remember the people. The host who makes room for newcomers. The moderator who settles a problem without turning it into a spectacle. The regular who stays for one more round.`),
        heading(`More than a place to play`),
        paragraph(`Those small choices give a server its character. Clear rules, a little patience, and a team that knows when to step in can make a bigger difference than any feature list.`),
        quote(`A welcoming server is one you want to come back to.`),
        picture(`serverMap`, `Different servers. One shared community.`),
        heading(`Tools should support the people`),
        paragraph(`SpellBook exists to take some of the routine work off that team’s hands. The time saved is time you can spend answering a question, welcoming a player, or simply enjoying the next match.`),
        paragraph(`To everyone doing that work: thank you. The good nights do not happen by accident.`)
      ]),
    article(`news-meet-the-content-desk`, `news`, `Meet the new Content desk`, `An early look at a calmer place to write your next announcement.`, `contentDesk`, `A violet-lit book and floating pages in a quiet medieval library.`, 2,
      `Your next announcement deserves a proper writing space. Meet the new **Content desk**: rich articles, flexible images, and a separate Discord teaser.`, [
        paragraph(`The best announcements have a little shape to them. A clear opening. An image that sets the mood. Enough detail to answer the obvious questions, without hiding the useful part halfway down the page.`),
        heading(`Start with the story`),
        paragraph(`The new Content desk puts the article in the middle, drafts on the left, and the details within reach. Releases and News use the same tools, so you can switch between them without learning a second editor.`),
        picture(`herald`, `A full story for the article. A short invitation for the announcement.`),
        heading(`A few details that make a difference`),
        bullet(`Drag a cover up or down to find the right framing.`),
        bullet(`Arrange your drafts and use Layers to jump to the part you need.`),
        bullet(`Switch between the full article preview and its shorter Discord teaser.`),
        paragraph(`It is a place to try things, move them around, and get the tone right before the article leaves your hands. We’re looking forward to seeing what you make with it.`)
      ]),
    article(`news-a-world-of-servers`, `news`, `A world of servers, a community of players`, `Finding the next good match starts with a clearer view of what’s out there.`, `serverMap`, `A detailed fantasy map with three connected castle miniatures.`, 4,
      `Familiar faces or a new place to play? Take a look around Server browser and find your next good match.`, [
        paragraph(`Some nights you know exactly where you want to play. Other nights, it is worth looking a little further. A familiar map, a lively player list, or a server you have not visited before can be the start of a very good evening.`),
        heading(`A clearer view of what’s out there`),
        paragraph(`Server browser brings the useful details together: server names, the current map, and the player count. Less time guessing which place feels right, more time getting into a match.`),
        picture(`guildHall`, `Every server has its own table, its own regulars, and its own stories.`),
        heading(`For the hosts, too`),
        paragraph(`A good first impression helps a community grow. Keep the welcome clear, make the rules easy to understand, and give people a reason to come back. The tools help, but the atmosphere is yours.`),
        quote(`The next server on the list might become your regular one.`),
        paragraph(`See you out there. And if you find a community doing something well, let them know.`)
      ])
  ]
}
