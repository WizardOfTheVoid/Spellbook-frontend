import assert from 'node:assert/strict'
import test from 'node:test'
import { isFullscreenPage } from './workspaceLayout'

test(`only Replay and Content request the shared fullscreen workspace`, () => {
  for (const page of [`replay`, `content`]) assert.equal(isFullscreenPage(page), true)
  for (const page of [`dashboard`, `admin`, `servers`, `profiles`, `teams`, `settings`, `news`, ``]) assert.equal(isFullscreenPage(page), false)
})
