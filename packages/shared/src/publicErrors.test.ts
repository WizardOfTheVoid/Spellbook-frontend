import assert from 'node:assert/strict'
import test from 'node:test'
import { PublicError, publicErrorMessage, publicResultMessage } from './publicErrors'

test(`unknown thrown values use caller copy and retain their diagnostic cause`, context => {
  const reports: unknown[][] = []
  context.mock.method(console, `warn`, (...args: unknown[]) => reports.push(args))
  const fallback = `Caller-provided recovery instruction`
  for (const error of [new Error(`Error invoking remote method 'private:method': TypeError: internal details`), new RangeError(`Private validation path`), `raw service failure`, null]) {
    assert.equal(publicErrorMessage(error, fallback), fallback)
  }
  assert.equal(reports.length, 3)
})

test(`deliberate public validation preserves caller data and its category`, () => {
  const error = new PublicError(`Field supplied by the caller`, `FIELD_REQUIRED`)
  assert.equal(publicErrorMessage(error, `Other fallback`), error.message)
  assert.equal(error.code, `FIELD_REQUIRED`)
  assert.ok(error instanceof RangeError)
})

test(`status labels and raw backend validation paths are never the public fallback`, () => {
  for (const message of [`actions[0].actionKey must be a UUID.`, `TypeError: private details`, `Request body must be a JSON object.`]) {
    assert.equal(publicResultMessage({ status: 400, data: { error: { code: `INVALID_BODY`, message } } }, `Caller fallback`), `Caller fallback`)
  }
  assert.equal(publicResultMessage(null, `Caller fallback`), `Caller fallback`)
})

test(`an unknown server or transport response cannot replace operation recovery instructions`, () => {
  const fallback = `Check whether the supplied action finished before repeating it`
  for (const status of [0, 500, 502]) {
    assert.equal(publicResultMessage({ status, error: { code: `SERVER_UNAVAILABLE`, message: `fetch failed private details` } }, fallback), fallback)
  }
})

test(`native results do not treat arbitrary failure details as public field validation`, () => {
  const result = { status: 409, data: { error: { code: `PRIVATE_NATIVE_FAILURE`, message: `Private native operation details` }, data: { sentCommands: 0 } } }
  assert.equal(publicResultMessage(result, `Caller recovery`, false), `Caller recovery`)
})

test(`malformed error codes cannot select inherited object properties`, () => {
  for (const code of [`constructor`, `toString`, `__proto__`]) {
    assert.equal(publicResultMessage({ status: 500, error: { code } }, `Caller fallback`), `Caller fallback`)
  }
})

test(`only deliberately public validation can replace a form's recovery instruction`, () => {
  const fallback = `Check this form`
  assert.equal(publicResultMessage({ status: 400, error: { code: `UNKNOWN_FAILURE`, message: `Cannot read properties of undefined (reading headers)` } }, fallback), fallback)
  const message = `Select an enabled profile available to you on this server.`
  assert.equal(publicResultMessage({ status: 400, error: { code: `PROFILE_NOT_ASSIGNED`, message, public: true } }, fallback), message)
})

test(`account and maintenance explanations require their matching response status`, () => {
  for (const code of [`ACCOUNT_SUSPENDED`, `MAINTENANCE_MODE`]) {
    assert.equal(publicResultMessage({ status: 500, error: { code, message: `private unexpected failure` } }, `Caller fallback`), `Caller fallback`)
  }
})
