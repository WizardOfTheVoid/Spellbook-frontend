import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'
import { parseContentShareInput, validContentShareToken } from '@spellbook/shared/contentSharing'

export function registerContentShareIpcHandlers(ipc: IpcMain, client: HttpClient) {
  ipc.handle(`server:content:share`, async (_event, input: unknown) => client.postServer(`/content/shares`, parseContentShareInput(input)))
  ipc.handle(`server:content:open`, async (_event, token: unknown) => {
    if (typeof token !== `string` || !validContentShareToken(token)) throw new Error(`The article link is invalid.`)
    return client.getServer(`/content/shares/${token}`)
  })
}
