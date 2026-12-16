import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiResultError, unwrap } from './apiResult'
import { getCoreErrorMessage } from '../core'

test(`unexpected server details and status labels cannot replace the caller's public fallback`, async () => {
  const fallback = `Caller-facing fallback`
  for (const result of [
    { ok: false, status: 500, statusText: `INTERNAL_SERVER_ERROR`, data: { ok: false, error: { code: `INTERNAL_SERVER_ERROR`, message: `SQL SELECT password FROM private_users` } } },
    { ok: false, status: 502, statusText: `Bad Gateway`, data: `<html>proxy details</html>` },
    { ok: false, status: 409, statusText: `WINDOW_TARGET_CHANGED`, data: null },
  ]) {
    const message = getCoreErrorMessage(result, fallback)
    assert.ok(!/SQL|password|private_users|<html>|Bad Gateway|WINDOW_TARGET_CHANGED/u.test(message))
    if (result.status !== 409) assert.equal(message, fallback)
    await assert.rejects(unwrap(result, fallback), error => error instanceof ApiResultError && error.status === result.status)
  }
})

test(`maintenance and account suspension preserve supplied public explanations`, () => {
  for (const [status, code] of [[503, `MAINTENANCE_MODE`], [401, `ACCOUNT_SUSPENDED`]] as const) {
    const explanation = `Provided explanation\nWith a second line`
    assert.equal(getCoreErrorMessage({ ok: false, status, statusText: code, data: { ok: false, error: { code, message: explanation } } }), explanation)
  }
})

test(`partial action errors preserve sent counts without exposing the native failure`, () => {
  const result = { ok: false, status: 409, statusText: `Conflict`, data: { ok: false,
    error: { code: `CLIPBOARD_FAILED`, message: `Win32 clipboard handle 0x123` }, data: { status: `failed`, sentCommands: 2 } } }
  const before = structuredClone(result)
  const message = getCoreErrorMessage(result, `Action unavailable`)
  assert.ok(!message.includes(`Win32`) && !message.includes(`0x123`))
  assert.ok(message.includes(`2`))
  assert.deepEqual(result, before)
})

test(`preserves null data from a successful API envelope`, async () => {
	const result = {
		ok: true,
		status: 200,
		statusText: `OK`,
		data: { ok: true, data: null },
	}

	assert.equal(await unwrap<null>(result, `Request failed.`), null)
})

test(`preserves response status when an API result fails`, async () => {
	const result = {
		ok: false,
		status: 404,
		statusText: `Not Found`,
		data: { ok: false, error: { code: `TEAM_NOT_FOUND`, message: `Team unavailable.`, public: true } },
	}

	await assert.rejects(
		unwrap<unknown>(result, `Request failed.`),
		(error: unknown) => error instanceof ApiResultError
			&& error.status === 404
			&& error.message === `Team unavailable.`
	)
})
