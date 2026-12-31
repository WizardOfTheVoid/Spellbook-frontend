import { PublicError } from '../publicErrors.js'
import { normalizeString } from '../normalizeString.js'
import { findMissingTemplateVariables } from './actionTemplates.js'
import { contextualMessageKeys } from './tagTypeDefinitions.js'
import { isMessageCommand, messageSource, renderActionMessage } from './actionMessage.js'
export { applyServerMessagePrefix } from './actionMessage.js'
import type { ActionContext, ActionRecipe, ActionTarget, PreparedAction, PreparedCommand } from './actionTypes.js'

export const unbanSubmissionCount = 4

export function prepareAction(recipe: ActionRecipe, target: ActionTarget, context: ActionContext): PreparedAction {
  if (!recipe.isEnabled) throw new PublicError(`This action is turned off. Choose another action.`)
  if (recipe.actionDomain !== target.type) throw new PublicError(`This action isn't available for this selection. Choose another action.`)
  if (target.type === `player` && (!/^[A-Za-z0-9_-]{4,128}$/u.test(target.playfabId) || context.player?.playfabId !== target.playfabId)) {
    throw new PublicError(`Couldn't confirm the selected player. Refresh players and select them again.`)
  }
  if (!recipe.commands.length) throw new PublicError(`Add a step to this action before using it.`)
  const variables = context.variables ?? []
  const missing = findMissingTemplateVariables(recipe.commands.map(command => command.message), variables, contextualMessageKeys)
  if (recipe.blockOnMissingVariables && missing.length) {
    const labels = missing.map(key => variables.find(variable => variable.key === key)?.label || (key === `discord_url` ? `Discord link` : key.replaceAll(`_`, ` `)))
    const details = missing.length === 1 && missing[0] === `discord_url`
      ? `Add the team's Discord link in Team settings → Variables, or ask a team admin for help.`
      : `Fill in ${labels.join(`, `)} in Team settings → Variables, or ask a team admin for help.`
    throw new PublicError(`${recipe.label} wasn't sent. ${details}`, `MISSING_MESSAGE_VARIABLES`)
  }
  let offset = 0
  const commands: PreparedCommand[] = []
  const spans = [...recipe.commands].sort((a, b) => a.sortOrder - b.sortOrder).map((original, index) => {
    if (original.commandType === `incremental_ban`) throw new PublicError(`Incremental bans must be resolved using current ban history before execution.`)
    const command = original.commandType === `ban` && original.offenseType === `hacker`
      ? { ...original, commandType: original.commandType, durationHours: 999999 } : { ...original, commandType: original.commandType }
    if (target.type === `server` && !isMessageCommand(command.commandType)) throw new PublicError(`Player commands require a player target.`)
    const hours = command.durationHours ?? 1
    const message = validateActionText(renderActionMessage(command, context, messageSource(recipe.commands, original)),
      command.commandType === `unban`)
    const delayMs = recipe.delayMs + command.delayMs
    if (!Number.isInteger(recipe.delayMs) || recipe.delayMs < 0 || !Number.isInteger(command.delayMs) || command.delayMs < 0 || delayMs > 2147483647) throw new PublicError(`This action's delay couldn't be used. Ask a profile editor to check it.`)
    const prepared: PreparedCommand = { commandType: command.commandType, message, delayMs }
    if ([`ban`, `kick`, `unban`].includes(command.commandType) && target.type === `player`) prepared.playfabId = target.playfabId
    if (command.commandType === `ban`) {
      if (!Number.isInteger(hours) || hours < 1 || hours > 999999) throw new PublicError(`Enter a ban length from 1 to 999999 hours.`)
      prepared.hours = hours
    }
    commands.push(prepared)
    const count = command.commandType === `unban` ? unbanSubmissionCount : 1
    const span = { index, offset, count, command, message }
    offset += count
    return span
  })
  return { commands, spans, nativeCount: offset }
}

export function normalizeActionText(value: string): string {
  return normalizeString(`game`, value).replaceAll(`"`, `'`)
}

export function validateActionText(value: string, allowEmpty = false): string {
  const text = normalizeActionText(value)
  if (/[\r\n\0]/u.test(text)) throw new PublicError(`Keep the message on one line and remove any hidden characters.`)
  if (!allowEmpty && !text.trim()) throw new PublicError(`Enter a message.`)
  return text
}
