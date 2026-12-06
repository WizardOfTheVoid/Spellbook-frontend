import { isEmptyArticleContent } from '@spellbook/shared/content/contentDraftEmptiness'
import type { ContentDraft } from './contentTypes'

export function isEmptyContentDraft(draft: ContentDraft) {
  return draft.schemaVersion === 1 && !draft.deletedAt && !draft.keepWhenEmpty && isEmptyArticleContent(draft)
}
