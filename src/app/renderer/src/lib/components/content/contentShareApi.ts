import { getServerApi } from '$lib/core'
import { unwrap } from '$lib/utils/apiResult'
import { parseContentShareInput, type ContentShareInput, type ContentShareResult } from '@spellbook/shared/contentSharing'

export async function shareContent(input: ContentShareInput): Promise<ContentShareResult> {
  return unwrap(await getServerApi().content.share(input), `Could not share the article. Try again.`)
}
export async function getSharedContent(token: string): Promise<ContentShareInput> {
  return parseContentShareInput(await unwrap(await getServerApi().content.open(token), `Could not open the shared article. Try again.`))
}
