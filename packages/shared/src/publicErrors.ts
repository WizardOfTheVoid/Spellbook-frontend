export const defaultPublicError = `SpellBook couldn't complete this request. Try again shortly.`

export class PublicError extends RangeError {
  constructor(message: string, readonly code = `INVALID_REQUEST`, options?: ErrorOptions) {
    super(message, options)
    this.name = `PublicError`
  }
}

const messages: Record<string, string> = {
  UNAUTHORIZED: `Your session ended. Sign in again to continue.`,
  FORBIDDEN: `You don't have access to do this.`,
  APP_UPDATE_REQUIRED: `Update SpellBook to continue.`,
  ACCOUNT_AWAITING_APPROVAL: `Your account is waiting for approval. You'll get access once it's approved.`,
  DATABASE_UNAVAILABLE: `SpellBook is temporarily unavailable. Try again shortly.`,
  SEARCH_BUSY: `Search is busy. Try again shortly.`,
  SEARCH_TIMEOUT: `Search took too long. Enter a more specific name.`,
  SEARCH_TOO_BROAD: `Too many results to search. Enter a more specific name.`,
  REQUEST_CANCELLED: `Request cancelled.`,
  REQUEST_TOO_LARGE: `This request is too large. Choose a smaller file or less content.`,
  CORE_UNAVAILABLE: `SpellBook couldn't connect to the game. Restart SpellBook and try again.`,
  GAME_NOT_RUNNING: `Start Chivalry 2 and join a server to continue.`,
  NOT_IN_GAME_SERVER: `Join a game server to continue.`,
  WINDOW_NOT_FOUND: `Couldn't find the Chivalry 2 window. Open the game and try again.`,
  WINDOW_NOT_READY: `Return to Chivalry 2 before continuing.`,
  WINDOW_NOT_FOREGROUND: `Return to Chivalry 2 before continuing.`,
  WINDOW_TARGET_CHANGED: `The game window changed. Reopen the action before continuing.`,
  GAME_SESSION_CHANGED: `Your game session changed. Reopen the action before continuing.`,
  APP_SESSION_CHANGED: `Your SpellBook session changed. Reopen the action before continuing.`,
  FOCUS_FAILED: `Couldn't switch to Chivalry 2. Open the game and try again.`,
  FOREGROUND_VERIFY_FAILED: `Couldn't switch to Chivalry 2. Open the game and try again.`,
  TEXT_INPUT_ACTIVE: `Finish editing before sending game commands.`,
  COMMAND_TIMEOUT: `Couldn't confirm whether the command finished. Check the result before trying again.`,
  ACTION_EXPIRED: `This action expired. Check its status before starting another.`,
  ACTION_CANCELLED: `This action was cancelled. Check its status before starting another.`,
  ACTION_SUPERSEDED: `This action was replaced by a newer one. Check its status.`,
  EVIDENCE_DOWNLOADER_UNAVAILABLE: `Link uploads are temporarily unavailable. Upload a file instead.`,
  EVIDENCE_SOURCE_TEMPORARY: `This link couldn't be opened. Try again shortly.`,
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === `object` ? value as Record<string, unknown> : null
}

export function publicErrorMessage(error: unknown, fallback = defaultPublicError): string {
  if (error instanceof PublicError) return error.message
  if (error !== null && error !== undefined) console.warn(fallback, error)
  return fallback
}

export function publicResultMessage(result: { status?: number, data?: unknown, error?: unknown } | null, fallback = defaultPublicError, allowValidation = true): string {
  const envelope = record(result?.data)
  const error = record(envelope?.error) ?? record(result?.error)
  const code = String(error?.code ?? error?.Code ?? ``)
  const message = error?.message ?? error?.Message
  const progress = record(envelope?.data)
  const sent = progress?.sentCommands
  if (progress?.status !== `completed` && typeof sent === `number` && Number.isSafeInteger(sent) && sent > 0) {
    return `${sent} command${sent === 1 ? ` was` : `s were`} sent before this action stopped. Check the result before trying again.`
  }
  if ((code === `ACCOUNT_SUSPENDED` && result?.status === 401 || code === `MAINTENANCE_MODE` && result?.status === 503) && typeof message === `string` && message.trim()) return message
  if (result?.status === 0) return fallback
  if (allowValidation && error?.public === true && result?.status && result.status >= 400 && result.status < 500 && typeof message === `string` && message.trim()) return message
  if (Object.hasOwn(messages, code)) return messages[code]
  return fallback
}
