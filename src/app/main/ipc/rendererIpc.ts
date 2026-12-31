import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { isTrustedRendererUrl } from '../../shared/rendererTrust'

export function authorizeRendererIpc(ipc: IpcMain, expectedUrl: string): IpcMain {
  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    try {
      const frame = event.senderFrame
      return Boolean(frame && !frame.detached && !event.sender.isDestroyed() && frame === event.sender.mainFrame
        && isTrustedRendererUrl(frame.url, expectedUrl))
    } catch {
      return false
    }
  }
  const authorized: IpcMain = new Proxy(ipc, {
    get(target, property) {
      if (property === `handle`) return (channel: string, listener: Parameters<IpcMain[`handle`]>[1]) =>
        target.handle(channel, function (this: unknown, event, ...args) {
          if (!trusted(event)) throw new Error(`This request requires a trusted SpellBook window.`)
          return listener.call(this, event, ...args)
        })
      if (property === `on`) return (channel: string, listener: Parameters<IpcMain[`on`]>[1]) => {
        target.on(channel, function (this: unknown, event, ...args) {
          if (trusted(event)) listener.call(this, event, ...args)
        })
        return authorized
      }
      const value = Reflect.get(target, property, target)
      if (typeof value !== `function`) return value
      return (...args: unknown[]) => {
        const result = Reflect.apply(value, target, args)
        return result === target ? authorized : result
      }
    }
  })
  return authorized
}
