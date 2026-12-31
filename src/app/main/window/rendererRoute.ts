import type { Protocol, WebContents } from 'electron'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isTrustedRendererUrl } from '../../shared/rendererTrust'

const rendererScheme = `spellbook`
const rendererHost = `renderer`
const rendererOrigin = `${rendererScheme}://${rendererHost}`

type RendererWindow = {
  loadURL(url: string): Promise<unknown>
  webContents: Pick<WebContents, `on` | `setWindowOpenHandler` | `getURL`>
}

type FetchFile = (url: string) => Promise<Response>
type OpenExternal = (url: string) => Promise<unknown>
const protectedWindows = new WeakSet<RendererWindow[`webContents`]>()

export function registerRendererScheme(
  protocol: Pick<Protocol, 'registerSchemesAsPrivileged'>
): void {
  protocol.registerSchemesAsPrivileged([{
    scheme: rendererScheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      codeCache: true
    }
  }])
}

export function installRendererProtocol(
  protocol: Pick<Protocol, 'handle'>,
  fetchFile: FetchFile,
  rendererRoot: string,
  evidenceSource?: (request: Request) => Promise<Response>
): void {
  const root = resolve(rendererRoot)
  protocol.handle(rendererScheme, async request => {
    if (evidenceSource && [`evidence-source`, `evidence-preview`].includes(new URL(request.url).host)) return evidenceSource(request)
    const file = resolveRendererFile(root, request.url)
    if (!file) return new Response(null, { status: 404 })

    try {
      return await fetchFile(pathToFileURL(file).toString())
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

export function rendererUrl(route: string, developmentUrl?: string): string {
  const origin = developmentUrl?.replace(/\/+$/u, ``) ?? rendererOrigin
  return `${origin}/#${route}`
}

export function loadRendererRoute(
  window: RendererWindow,
  _mainDirectory: string,
  route: string,
  developmentUrl?: string,
  openExternal: OpenExternal = async url => { await (await import('electron')).shell.openExternal(url) }
): void {
  installRendererNavigation(window, rendererUrl(`/`, developmentUrl), openExternal)
  void window.loadURL(rendererUrl(route, developmentUrl))
}

export function installRendererNavigation(window: RendererWindow, expectedUrl: string, openExternal: OpenExternal): void {
  const contents = window.webContents
  if (protectedWindows.has(contents)) return
  protectedWindows.add(contents)
  async function forward(value: string) {
    let target: URL
    try { target = new URL(value) } catch { return }
    if (![`http:`, `https:`, `mailto:`, `tel:`].includes(target.protocol) || target.username || target.password
      || !isTrustedRendererUrl(contents.getURL(), expectedUrl)) return
    try { await openExternal(target.href) }
    catch (error) { console.error(`External link could not be opened.`, error) }
  }
  contents.on(`will-navigate`, event => {
    if (isTrustedRendererUrl(event.url, expectedUrl)) return
    event.preventDefault()
    void forward(event.url)
  })
  contents.on(`will-redirect`, event => {
    if (event.isMainFrame && !isTrustedRendererUrl(event.url, expectedUrl)) event.preventDefault()
  })
  contents.setWindowOpenHandler(({ url }) => {
    void forward(url)
    return { action: `deny` }
  })
}

function resolveRendererFile(root: string, requestUrl: string): string | null {
  try {
    const url = new URL(requestUrl)
    if (url.protocol !== `${rendererScheme}:` || url.host !== rendererHost) return null

    const pathname = decodeURIComponent(url.pathname)
    const requestPath = pathname === `/` ? `index.html` : pathname.slice(1)
    const file = resolve(root, requestPath)
    const child = relative(root, file)
    return child !== `` && child !== `..` && !child.startsWith(`..${sep}`) && !isAbsolute(child)
      ? file
      : null
  } catch {
    return null
  }
}
