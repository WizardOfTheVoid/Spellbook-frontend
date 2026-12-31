import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { EvidenceSourceProtocol } from './evidenceSourceProtocol'

test(`source protocol serves selected files and ranges without exposing arbitrary paths`, async () => {
  const parent = resolve(__dirname, `../../../../../.artifacts/tmp/evidenceLinkUx`)
  await mkdir(parent, { recursive: true })
  const directory = await mkdtemp(join(parent, `protocol-`))
  const path = join(directory, `clip.mp4`)
  await writeFile(path, `0123456789`)
  let selected = true
  const source = new EvidenceSourceProtocol({ get: id => selected && id === `chosen` ? { path, kind: `video` } : undefined }, () => 1, async () => new Response())
  try {
    const result = await source.handle(new Request(`spellbook://evidence-source/chosen`, { headers: { range: `bytes=2-5` } }))
    assert.equal(result.status, 206)
    assert.equal(await result.text(), `2345`)
    assert.equal((await source.handle(new Request(`spellbook://evidence-source/chosen`, { headers: { range: `bytes=30-40` } }))).status, 416)
    selected = false
    assert.equal((await source.handle(new Request(`spellbook://evidence-source/chosen`))).status, 404)
    assert.equal((await source.handle(new Request(`spellbook://evidence-source/C:/secrets`))).status, 404)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test(`remote preview registrations expire on an account change and cannot fetch arbitrary URLs`, async () => {
  let epoch: number | null = 1
  const requests: number[] = []
  const source = new EvidenceSourceProtocol({ get: () => undefined }, () => epoch, async id => { requests.push(id)
    return new Response(`preview`)
  })
  const url = source.registerPreview(12)
  assert.equal(await (await source.handle(new Request(url))).text(), `preview`)
  epoch = 2
  assert.equal((await source.handle(new Request(url))).status, 404)
  assert.equal((await source.handle(new Request(`spellbook://evidence-preview/https://example.com`))).status, 404)
  assert.deepEqual(requests, [12])
})
