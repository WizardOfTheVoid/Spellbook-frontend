import type { IpcMain } from 'electron'
import { parseRankAbuseSettings } from '@spellbook/shared/forensics/rankAbuse'
import type { HttpClient } from '../api/http-client'
import type { OverlayWindowController } from '../window/overlay-window-controller'

export class ForensicsIpc {
  constructor(private readonly ipc: Pick<IpcMain, `handle`>, private readonly http: Pick<HttpClient, `getServer` | `putServer` | `postServer`>,
    private readonly window: Pick<OverlayWindowController, `getCurrent`>) {}

  register(): void {
    const handle = (name: string, run: (value: unknown) => Promise<unknown>) => {
      this.ipc.handle(`server:forensics:${name}`, async (event, value: unknown) => {
        if (event.sender !== this.window.getCurrent()?.webContents || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
          throw new Error(`Player Forensics is only available in the main SpellBook window.`)
        }
        return run(value)
      })
    }
    const path = `/forensics/rank-abuse`
    handle(`rankAbuse:list`, page => this.http.getServer(path, { page: positiveInteger(page) }))
    handle(`rankAbuse:settings`, () => this.http.getServer(`${path}/settings`))
    handle(`rankAbuse:saveSettings`, value => this.http.putServer(`${path}/settings`, parseRankAbuseSettings(value)))
    handle(`rankAbuse:makeWanted`, playerId => this.http.postServer(`${path}/players/${positiveInteger(playerId)}/wanted`, {}))
    for (const operation of [`vectors`, `ping`, `triangulate`] as const) {
      handle(`alt:${operation}`, id => this.http.getServer(operation === `vectors`
        ? `/forensics/alt/vectors` : `/forensics/alt/players/${positiveInteger(id)}/vectors/${operation}`))
    }
  }
}

function positiveInteger(value: unknown): number {
  if (typeof value !== `number` || !Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid selection.`)
  return value
}
