import { extractEnvelope, getCoreErrorMessage, type CoreCallResult } from "$lib/core"
import { PublicError } from '@spellbook/shared/publicErrors'

export class ApiResultError extends PublicError {
  constructor(message: string, readonly status: number, code = `REQUEST_FAILED`) {
    super(message, code)
    this.name = `ApiResultError`
  }
}

export async function unwrap<T>(result: CoreCallResult, fallback: string): Promise<T> {
  const envelope = extractEnvelope<T>(result)

  if (!result.ok || envelope?.ok === false) {
    throw new ApiResultError(getCoreErrorMessage(result, fallback), result.status, envelope?.error?.code ?? result.error?.code)
  }

  return (envelope && Object.prototype.hasOwnProperty.call(envelope, `data`)
    ? envelope.data
    : result.data) as T
}
