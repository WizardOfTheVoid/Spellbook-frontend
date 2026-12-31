import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'
import type { CoreCallResult } from '../types'
import type { ArticleCommand } from '../../shared/contentDeskBridge'

export function contentId(value: unknown) {
  if (typeof value !== `string` || !/^[a-zA-Z0-9_-]{1,128}$/u.test(value)) throw new Error(`Invalid article or image.`)
  return value
}

export async function contentSession(client: HttpClient, accountId: number, call: () => Promise<CoreCallResult>) {
  const epoch = client.authenticatedEpoch
  const ended = { ok: false, status: 401, statusText: `SESSION_CHANGED`, data: null }
  if (epoch === null || !Number.isSafeInteger(accountId) || accountId < 1 || client.authenticatedUserId !== accountId) return ended
  const result = await call()
  return epoch === client.authenticatedEpoch && accountId === client.authenticatedUserId ? result : ended
}

export function registerContentArticleIpcHandlers(ipc: IpcMain, client: HttpClient) {
  const path = `/content/articles`
  ipc.handle(`server:content:article`, (_event, accountId: number, cmd: ArticleCommand) => contentSession(client, accountId, async () => {
    switch (cmd.action) {
      case `capabilities`: return client.getServer(`/content/capabilities`)
      case `list`: return client.getServer(path, { kind: cmd.kind, deleted: String(cmd.deleted) })
      case `get`: return client.getServer(`${path}/${contentId(cmd.id)}`)
      case `history`: return client.getServer(`${path}/${contentId(cmd.id)}/history`)
      case `restoreHistory`: return client.postServer(`${path}/${contentId(cmd.id)}/history/${contentId(cmd.revision)}/restore`, { expectedRevision: cmd.expectedRevision })
      case `delivery`: return client.getServer(`${path}/${contentId(cmd.id)}/publication/delivery`)
      case `repairDelivery`: return client.postServer(`${path}/${contentId(cmd.id)}/publication/repair`, cmd.input)
      case `retryDelivery`: return client.postServer(`${path}/${contentId(cmd.id)}/publication/retry`, cmd.input)
      case `publication`: {
        if (![`publish`, `update`, `unpublish`, `trash`].includes(cmd.operation)) throw new Error(`Unknown publication action.`)
        return client.postServer(`${path}/${contentId(cmd.id)}/publication/${cmd.operation}`, cmd.input)
      }
      case `create`: return client.postServer(path, { id: contentId(cmd.id), content: cmd.content })
      case `save`: return client.putServer(`${path}/${contentId(cmd.id)}`, { content: cmd.content, expectedRevision: cmd.expectedRevision })
      case `trash`: return client.postServer(`${path}/${contentId(cmd.id)}/trash`, { deleted: cmd.deleted, expectedRevision: cmd.expectedRevision })
      case `order`: return client.postServer(`${path}/order`, { kind: cmd.kind, ids: cmd.ids })
      default: throw new Error(`Unknown article action.`)
    }
  }))
}
