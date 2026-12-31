import type { IpcMain } from 'electron'
import type { HttpClient } from '../api/http-client'
import type { AssetCommand } from '../../shared/contentDeskBridge'
import { contentId, contentSession } from './contentArticleIpcHandlers'

export function registerContentAssetIpcHandlers(ipc: IpcMain, client: HttpClient) {
  ipc.handle(`server:content:asset`, (_event, accountId: number, cmd: AssetCommand) => contentSession(client, accountId, async () => {
    switch (cmd.action) {
      case `metadata`: return client.getServer(`/content/assets/${contentId(cmd.id)}`)
      case `file`: return client.contentAssetFile(contentId(cmd.id))
      case `upload`:
        if (!(cmd.bytes instanceof ArrayBuffer) || !cmd.bytes.byteLength || cmd.bytes.byteLength > 10 * 1024 * 1024 ||
          typeof cmd.name !== `string` || !cmd.name || cmd.name.length > 255 || !/^image\/(?:png|jpeg|gif|webp|avif)$/u.test(cmd.mimeType)) throw new Error(`Choose a supported image under 10 MB.`)
        return client.uploadContentAsset(cmd)
      default: throw new Error(`Unknown image action.`)
    }
  }))
}
