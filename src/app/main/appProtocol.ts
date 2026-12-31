import { resolve } from 'node:path'
import { appIdentity } from '@spellbook/shared/appIdentity'
import { parseAppUrl, parsePlayerAppUrl } from '@spellbook/shared/appLinks'

const appProtocolHosts = new Set([`auth`, `discord-install`])

export function findAppProtocolUrl(values: readonly string[], additionalData?: unknown): string | undefined {
  const extra = additionalData && typeof additionalData === `object` && !Array.isArray(additionalData)
    ? (additionalData as { protocolUrl?: unknown }).protocolUrl : undefined
  for (const value of typeof extra === `string` ? [extra, ...values] : values) {
    try {
      const url = new URL(value)
      if (
        url.protocol === `${appIdentity.protocol}:`
        && !url.username
        && !url.password
        && (appProtocolHosts.has(url.hostname) || parsePlayerAppUrl(value) !== null || parseAppUrl(value) !== null)
      ) return value
    } catch {}
  }
}
export function registerAppProtocol(
  runtime: { primary: boolean, packaged: boolean, executablePath: string, entryPoint?: string },
  register: (protocol: string, path?: string, args?: string[]) => boolean
): boolean {
  if (!runtime.primary) return false
  if (runtime.packaged) return register(appIdentity.protocol)
  if (!runtime.entryPoint) return false
  return register(appIdentity.protocol, runtime.executablePath, [resolve(runtime.entryPoint)])
}
