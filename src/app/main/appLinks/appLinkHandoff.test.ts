import { randomBytes } from 'node:crypto'

function secretStore() {
  const values = new Map<string, string>()
  return {
    encrypt(value: string) {
      const protectedValue = randomBytes(32).toString(`base64url`)
      values.set(protectedValue, value)
      return protectedValue
    },
    decrypt(value: string) {
      const plain = values.get(value)
      if (!plain) throw new Error(`Unavailable to this user`)
      return plain
    }
  }
}
const secrets = secretStore()
import { setTimeout as delay } from 'node:timers/promises'
import { request } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppLinkHandoff } from './appLinkHandoff'

const scratch = fileURLToPath(new URL(`../../../../../.artifacts/tmp/loginHandoff/`, import.meta.url))
const authUrl = `spellbook://auth?ticket=fixture-ticket`

async function fixture(t: { after: (cleanup: () => Promise<void>) => void }) {
  await mkdir(scratch, { recursive: true })
  const directory = await mkdtemp(join(scratch, `case-`))
  if (dirname(directory) !== scratch.replace(/[\\/]$/u, ``)) throw new Error(`Unexpected test directory`)
  const path = join(directory, `endpoint.json`)
  const received: string[] = []
  const handoff = new AppLinkHandoff(path, url => { received.push(url) }, secrets)
  t.after(async () => { await handoff.stop()
    await rm(directory, { recursive: true, force: true }) })
  await handoff.start()
  return { handoff, path, received }
}

test(`the current app receives a URL through the private local channel and cleans up on stop`, async t => {
  const f = await fixture(t)
  const sender = new AppLinkHandoff(f.path, () => { throw new Error(`Sender must not handle the URL`) }, secrets)
  assert.equal(await sender.forward(authUrl), true)
  assert.deepEqual(f.received, [authUrl])
  await f.handoff.stop()
  assert.equal(await sender.forward(authUrl, 25), false)
  await assert.rejects(readFile(f.path), { code: `ENOENT` })
})

test(`native and local delivery of one auth callback cannot consume its ticket twice`, async t => {
  const f = await fixture(t)
  assert.equal(f.handoff.receive(authUrl), true)
  assert.equal(await f.handoff.forward(authUrl), true)
  assert.deepEqual(f.received, [authUrl])
  const player = `spellbook://players/ABC_123`
  f.handoff.receive(player)
  f.handoff.receive(player)
  assert.deepEqual(f.received, [authUrl, player, player])
})

test(`a cold-start auth callback is not delivered again by a second transport`, async t => {
  const f = await fixture(t)
  const seeded = new AppLinkHandoff(f.path, () => { throw new Error(`Already handled at startup`) }, secrets, authUrl)
  assert.equal(seeded.receive(authUrl), true)
})

test(`foreign sites, hosts and wrong bearers cannot deliver a URL`, async t => {
  const f = await fixture(t)
  const endpoint = JSON.parse(await readFile(f.path, `utf8`))
  const target = `http://127.0.0.1:${endpoint.port}/app-link`
  for (const extra of [{ authorization: `Bearer wrong` }, { origin: `https://example.invalid` }, { host: `example.invalid` }]) {
    const outgoing = request(target, { method: `POST`, headers: { authorization: `Bearer ${secrets.decrypt(endpoint.protectedToken)}`, ...extra } })
    outgoing.end(JSON.stringify({ url: authUrl }))
    const [response] = await once(outgoing, `response`)
    response.resume()
    assert.equal(response.statusCode, 403, Object.keys(extra)[0])
  }
  assert.deepEqual(f.received, [])
})

test(`unknown URLs, malformed bodies and excess data cannot reach app handlers`, async t => {
  const f = await fixture(t)
  const endpoint = JSON.parse(await readFile(f.path, `utf8`))
  for (const url of [`https://example.invalid`, `spellbook://unknown`, `spellbook://user@auth?ticket=fixture`]) {
    assert.equal(f.handoff.receive(url), false)
    assert.equal(await f.handoff.forward(url), false)
  }
  for (const body of [`{`, JSON.stringify({ url: authUrl, command: `forbidden` }), JSON.stringify({ url: `x`.repeat(9000) })]) {
    let accepted = false
    try {
      const response = await fetch(`http://127.0.0.1:${endpoint.port}/app-link`, { method: `POST`, headers: { authorization: `Bearer ${secrets.decrypt(endpoint.protectedToken)}` }, body })
      accepted = response.ok
    } catch {}
    assert.equal(accepted, false)
  }
  assert.deepEqual(f.received, [])
})

test(`shutdown cannot remove another app generation's endpoint`, async t => {
  const f = await fixture(t)
  const replacement = { version: 2, port: 12345, protectedToken: secrets.encrypt(`R`.repeat(43)), processId: 42 }
  await writeFile(f.path, JSON.stringify(replacement))
  await f.handoff.stop()
  assert.deepEqual(JSON.parse(await readFile(f.path, `utf8`)), replacement)
})

test(`stale or untrusted endpoint descriptors are not followed`, async t => {
  const f = await fixture(t)
  await writeFile(f.path, JSON.stringify({ version: 1, port: 80, token: `bad` }))
  assert.equal(await f.handoff.forward(authUrl, 25), false)
  assert.deepEqual(f.received, [])
})
test(`shutdown waits for an in-progress receiver startup and removes its descriptor`, { timeout: 2000 }, async t => {
  const f = await fixture(t)
  await f.handoff.stop()
  await Promise.all([f.handoff.start(), f.handoff.stop()])
  await assert.rejects(readFile(f.path), { code: `ENOENT` })
})
test(`a callback waits for the primary receiver to become ready`, async t => {
  const f = await fixture(t)
  await f.handoff.stop()
  const waiting = f.handoff.forward(authUrl, 1000)
  await delay(25)
  await f.handoff.start()
  assert.equal(await waiting, true)
  assert.deepEqual(f.received, [authUrl])
})
test(`the descriptor protects its bearer and another user cannot forward callbacks`, async t => {
  const f = await fixture(t)
  const serialized = await readFile(f.path, `utf8`)
  const descriptor = JSON.parse(serialized)
  assert.equal(Object.hasOwn(descriptor, `token`), false)
  const bearer = secrets.decrypt(descriptor.protectedToken)
  assert.equal(serialized.includes(bearer), false)
  const otherUser = new AppLinkHandoff(f.path, () => undefined, secretStore())
  assert.equal(await otherUser.forward(authUrl, 25), false)
  assert.deepEqual(f.received, [])
  assert.equal(await f.handoff.forward(authUrl), true)
  assert.deepEqual(f.received, [authUrl])
})
