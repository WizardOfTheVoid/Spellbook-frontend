import { parseContentBookmarkMetadata, type ContentBookmarkMetadata } from '@spellbook/shared/contentBookmarks'
import { getServerApi } from '$lib/core'
import { unwrap } from '$lib/utils/apiResult'

const lookupError = `Could not load the link preview. Try again.`

export async function lookupContentBookmark(url: string): Promise<ContentBookmarkMetadata> {
  const result = await unwrap(await getServerApi().content.lookupBookmark(url), lookupError)
  const metadata = parseContentBookmarkMetadata(result)
  if (!metadata) throw new Error(lookupError)
  return metadata
}
