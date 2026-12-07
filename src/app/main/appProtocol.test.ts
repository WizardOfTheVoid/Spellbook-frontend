import assert from 'node:assert/strict'
import test from 'node:test'
import { findAppProtocolUrl, registerAppProtocol } from './appProtocol'

test(`startup discovery accepts evidence drafts through the same parser as the inbox`, () => {
  const url = `spellbook://evidence-add/${`b`.repeat(64)}`
  assert.equal(findAppProtocolUrl([`SpellBook.exe`, url]), url)
})

test(`startup accepts canonical article preview links`, () => {
  const url = `spellbook://content/${`a`.repeat(64)}`
  assert.equal(findAppProtocolUrl([`SpellBook.exe`, url]), url)
})
test(`protocol discovery returns an auth URL from mixed startup arguments`, () => {
  assert.equal(
    findAppProtocolUrl([`--inspect`, `C:\\SpellBook\\SpellBook.exe`, `spellbook://auth?ticket=login-ticket`]),
    `spellbook://auth?ticket=login-ticket`
  )
})

test(`protocol discovery recovers the return URL when native command-line forwarding is empty`, () => {
  assert.equal(
    findAppProtocolUrl([], { protocolUrl: `spellbook://auth?ticket=login-ticket` }),
    `spellbook://auth?ticket=login-ticket`
  )
})

test(`invalid additional data cannot bypass the app-link allowlist or hide valid native arguments`, () => {
  for (const value of [null, [], { protocolUrl: 42 }, { protocolUrl: `https://example.invalid` }, { protocolUrl: `spellbook://user@auth?ticket=x` }]) {
    assert.equal(findAppProtocolUrl([], value), undefined)
    assert.equal(findAppProtocolUrl([`spellbook://auth?ticket=native`], value), `spellbook://auth?ticket=native`)
  }
})

test(`a secondary launch cannot overwrite the primary app's protocol registration`, () => {
  const calls: unknown[][] = []
  const register = (...args: unknown[]) => {
    calls.push(args)
    return true
  }
  assert.equal(registerAppProtocol({ primary: false, packaged: false, executablePath: `electron.exe`, entryPoint: `frontend` }, register), false)
  assert.deepEqual(calls, [])
  assert.equal(registerAppProtocol({ primary: true, packaged: true, executablePath: `SpellBook.exe` }, register), true)
  assert.deepEqual(calls, [[`spellbook`]])
})

test(`development protocol registration retains the executable and absolute application entry`, () => {
  const calls: unknown[][] = []
  const register = (...args: unknown[]) => {
    calls.push(args)
    return true
  }
  assert.equal(registerAppProtocol({ primary: true, packaged: false, executablePath: `C:\\SpellBook\\electron.exe`, entryPoint: process.cwd() }, register), true)
  assert.deepEqual(calls, [[`spellbook`, `C:\\SpellBook\\electron.exe`, [process.cwd()]]])
  assert.equal(registerAppProtocol({ primary: true, packaged: false, executablePath: `electron.exe` }, register), false)
  assert.equal(calls.length, 1)
})

test(`protocol discovery returns a Discord installation URL from mixed startup arguments`, () => {
  assert.equal(
    findAppProtocolUrl([`--flag`, `spellbook://discord-install?status=success&teamId=8`]),
    `spellbook://discord-install?status=success&teamId=8`
  )
})

test(`protocol discovery returns a valid player URL`, () => {
  assert.equal(findAppProtocolUrl([`--flag`, `spellbook://players/ABC_123`]), `spellbook://players/ABC_123`)
  assert.equal(findAppProtocolUrl([`spellbook://players/%2Fetc`]), undefined)
})

test(`protocol discovery rejects malformed and unowned URLs`, () => {
  for (const value of [
    `not a URL`,
    `https://spellbook/auth`,
    `spellbook://unknown?ticket=login-ticket`,
    `spellbook://user@auth?ticket=login-ticket`,
    `spellbook://user:password@discord-install?status=success`,
    `chiv-admin-tool://auth?ticket=legacy`
  ]) {
    assert.equal(findAppProtocolUrl([`--flag`, value]), undefined, value)
  }
})
