import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { ServerHttpClient } from '../api/server-http-client'

test(`account changes abort an already-open authenticated preview stream`, async () => {
  const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': `video/mp4` })
    res.write(`first frame`)
  })
  server.listen(0, `127.0.0.1`)
  await once(server, `listening`)
  try {
    const client = new ServerHttpClient(`http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`, `owner`)
    const response = await client.evidencePreview(12, null)
    const reader = response.body!.getReader()
    assert.equal(new TextDecoder().decode((await reader.read()).value), `first frame`)
    client.setAuthToken(`different-owner`)
    const aborted = await Promise.race([reader.read().then(() => false, () => true), delay(200).then(() => false)])
    assert.equal(aborted, true)
  } finally { server.closeAllConnections()
    server.close()
  }
})
