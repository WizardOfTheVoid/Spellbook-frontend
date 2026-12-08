import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import type { Protocol } from 'electron'
import { installRendererProtocol, loadRendererRoute, registerRendererScheme } from './rendererRoute'

function rendererWindow(url = `spellbook://renderer/#/`) {
  const listeners = new Map<string, ((event: any) => void)[]>()
  const opened: string[] = []
  const loaded: string[] = []
  let popup: (details: { url: string }) => { action: string } = () => ({ action: `allow` })
  const window = {
    loadURL: async (value: string) => { loaded.push(value) },
    webContents: {
      getURL: () => url,
      on: (name: string, listener: (event: any) => void) => {
        listeners.set(name, [...(listeners.get(name) ?? []), listener])
      },
      setWindowOpenHandler: (listener: typeof popup) => { popup = listener }
    }
  }
  const navigate = (name: string, destination: string, isMainFrame = true) => {
    let prevented = false
    const event = { url: destination, isMainFrame, preventDefault: () => { prevented = true } }
    for (const listener of listeners.get(name) ?? []) listener(event)
    return prevented
  }
  return { window: window as unknown as Parameters<typeof loadRendererRoute>[0], opened, loaded, navigate,
    popup: (destination: string) => popup({ url: destination }), setUrl: (value: string) => { url = value } }
}

test(`loads Svelte routes through Vite in development and the private origin when packaged`, () => {
  const calls: string[] = []
  const window = {
    ...rendererWindow().window,
    loadURL: (url: string) => {
      calls.push(url)
      return Promise.resolve()
    }
  }

  loadRendererRoute(window, `C:\\app\\out\\main`, `/toast`, `http://127.0.0.1:5173`)
  loadRendererRoute(window, `C:\\app\\out\\main`, `/anti-afk`)

  assert.deepEqual(calls, [
    `http://127.0.0.1:5173/#/toast`,
    `spellbook://renderer/#/anti-afk`
  ])
})

test(`route loading blocks remote navigation and opens permitted links only once`, async () => {
  const f = rendererWindow()
  const open = async (url: string) => { f.opened.push(url) }
  loadRendererRoute(f.window, `unused`, `/`, undefined, open)
  loadRendererRoute(f.window, `unused`, `/toast`, undefined, open)
  assert.equal(f.navigate(`will-navigate`, `https://example.org/article`), true)
  await Promise.resolve()
  assert.deepEqual(f.opened, [`https://example.org/article`])
  assert.equal(f.navigate(`will-navigate`, `spellbook://renderer/#/toast`), false)
  assert.equal(f.navigate(`will-redirect`, `https://example.org/redirect`), true)
  assert.equal(f.navigate(`will-redirect`, `https://www.youtube.com/embed/fixture`, false), false)
  assert.deepEqual(f.opened, [`https://example.org/article`])
})

test(`popup links never create Electron windows or launch disallowed destinations`, async () => {
  const f = rendererWindow()
  loadRendererRoute(f.window, `unused`, `/`, undefined, async url => { f.opened.push(url) })
  for (const url of [`https://example.org/`, `mailto:fixture@example.org`, `tel:+4712345678`]) assert.equal(f.popup(url).action, `deny`)
  for (const url of [`file:///secret`, `javascript:alert(1)`, `spellbook://auth?ticket=fixture`, `https://user@example.org/`, `not a URL`]) {
    assert.equal(f.popup(url).action, `deny`)
    assert.equal(f.navigate(`will-navigate`, url), true)
  }
  await Promise.resolve()
  assert.deepEqual(f.opened, [`https://example.org/`, `mailto:fixture@example.org`, `tel:+4712345678`])
  f.setUrl(`https://example.org/forced`)
  assert.equal(f.popup(`https://example.org/second`).action, `deny`)
  assert.equal(f.navigate(`will-navigate`, `https://example.org/third`), true)
  assert.equal(f.opened.length, 3)
})

test(`registers the private origin with the privileges needed by Svelte bundles`, () => {
  let schemes: unknown
  const protocol = {
    registerSchemesAsPrivileged: (value: unknown) => { schemes = value }
  } as unknown as Pick<Protocol, 'registerSchemesAsPrivileged'>

  registerRendererScheme(protocol)

  assert.deepEqual(schemes, [{
    scheme: `spellbook`,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      codeCache: true
    }
  }])
})

test(`serves only files contained by the packaged renderer root`, async () => {
  const rendererRoot = await mkdtemp(join(tmpdir(), `spellbook-renderer-test-`))
  const fetched: string[] = []
  type RequestHandler = (request: { url: string }) => Promise<Response>
  let request: RequestHandler | undefined
  const protocol = {
    handle: (scheme: string, handler: RequestHandler) => {
      assert.equal(scheme, `spellbook`)
      request = handler
    }
  } as unknown as Pick<Protocol, 'handle'>
  const fetchFile = async (url: string) => {
    fetched.push(url)
    if (url.endsWith(`/broken.js`)) throw new Error(`Unreadable file`)
    return new Response(null, { status: 204 })
  }

  try {
    installRendererProtocol(protocol, fetchFile, rendererRoot)
    assert.ok(request)

    assert.equal((await request({ url: `spellbook://renderer/` })).status, 204)
    assert.equal((await request({ url: `spellbook://renderer/_app/entry.js` })).status, 204)
    assert.deepEqual(fetched, [
      pathToFileURL(join(rendererRoot, `index.html`)).toString(),
      pathToFileURL(join(rendererRoot, `_app/entry.js`)).toString()
    ])

    const fetchedBeforeRejections = fetched.length
    assert.equal((await request({ url: `spellbook://other/index.html` })).status, 404)
    assert.equal((await request({ url: `spellbook://renderer/%2E%2E%2Fsecret.txt` })).status, 404)
    assert.equal((await request({ url: `not a url` })).status, 404)
    assert.equal(fetched.length, fetchedBeforeRejections)
    assert.equal((await request({ url: `spellbook://renderer/broken.js` })).status, 404)
  } finally {
    await rm(rendererRoot, { recursive: true, force: true })
  }
})
