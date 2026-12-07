import { PublicError } from '@spellbook/shared/publicErrors'
import type { ContentDraft, ContentKind } from './contentTypes'

export function createContentDraft(kind: ContentKind, accountId: number, { id = crypto.randomUUID(), now = new Date().toISOString() }: { id?: string, now?: string } = {}): ContentDraft {
  if (!Number.isSafeInteger(accountId) || accountId < 1) throw new PublicError(`Sign in to edit content.`)
  return {
    schemaVersion: 1, id, accountId, kind, title: ``, summary: ``, slug: ``,
    body: { blocks: kind === `release` ? [
      { id: crypto.randomUUID(), type: `header`, data: { text: `Features`, level: 2 } },
      { id: crypto.randomUUID(), type: `paragraph`, data: { text: `` } },
      { id: crypto.randomUUID(), type: `header`, data: { text: `Changelog`, level: 2 } },
      { id: crypto.randomUUID(), type: `paragraph`, data: { text: `` } }
    ] : [] },
    coverAssetId: null, coverAlt: ``, coverPosition: 50,
    releaseDetails: kind === `release` ? { version: ``, estimateType: `tba`, estimate: ``, releasedOn: `` } : null,
    discordTeaser: { summaryOverride: null, coverMode: `article`, coverAssetId: null },
    revision: 0, createdAt: now, updatedAt: now, deletedAt: null
  }
}
