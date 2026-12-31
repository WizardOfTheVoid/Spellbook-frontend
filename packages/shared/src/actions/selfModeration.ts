import type { ActionCommand } from './actionTypes.js'

export function selfModerationIssue(
  commands: readonly Pick<ActionCommand, `commandType`>[],
  targetPlayfabId: string | null | undefined,
  ownPlayfabId: string | null | undefined
): string | null {
  if (!targetPlayfabId?.trim()) return null
  if (!commands.some(command =>
    command.commandType === `ban` || command.commandType === `incremental_ban` || command.commandType === `kick`)) return null
  if (!ownPlayfabId?.trim()) return `Couldn't confirm your PlayFab ID. Check it in your account profile before banning or kicking players.`
  return targetPlayfabId.trim().toUpperCase() === ownPlayfabId.trim().toUpperCase()
    ? `You cannot ban or kick yourself.` : null
}
