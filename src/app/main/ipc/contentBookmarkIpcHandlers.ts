import type { IpcMain } from 'electron'
import { parseContentBookmarkUrl } from '@spellbook/shared/contentBookmarks'
import type { HttpClient } from '../api/http-client'

export function registerContentBookmarkIpcHandlers(ipc: IpcMain, client: HttpClient) {
  ipc.handle(`server:content:bookmark`, async (_event, input: unknown) => {
    const url = parseContentBookmarkUrl(input)
    if (!url) throw new Error(`Enter a public website link starting with http:// or https://.`)
    return client.postServer(`/content/bookmarks/metadata`, { url: url.href })
  })
}
