import { PublicError, publicErrorMessage } from '@spellbook/shared/publicErrors'
import {
	extractEnvelope,
	getCoreApi,
	getCoreErrorMessage,
	getServerApi,
	type CoreCallResult,
	type RecordUnbanByPlayfabInput,
} from '$lib/core'
import { unwrap } from './apiResult'
import { fetchActiveServerProfile } from './serverProfilesApi'
import { actionsApi } from './actionsApi'
import {
	fetchServerPlayers,
	isGameMainMenu,
	type ServerPlayersResult,
} from './serverPlayersApi'

export type UnbanPlayerInput = {
	playerId: number
	playfabId: string
	playerName?: string | null
	actionId?: number
  gameServerId?: number
  removeOffense?: boolean
}

export type UnbanPlayerResult = {
	ok: boolean
	message: string
	auditFailed?: true
}

export type RelatedUnbanAuditInput = {
  removeOffense?: boolean
	playerId: number
	actionId: number
	gameServerId: number
}

export type UnbanPlayerDependencies = {
	validateUnban: (playerId: number, gameServerId: number, actionId?: number) => Promise<unknown>
	resolveCurrentGameServerId: () => Promise<number | null>
	coreUnban: (playfabId: string) => Promise<CoreCallResult>
	recordRelatedUnban: (input: RelatedUnbanAuditInput) => Promise<void>
	recordUnrelatedUnban: (input: RecordUnbanByPlayfabInput) => Promise<void>
}

export async function unbanPlayer(
	input: UnbanPlayerInput,
	dependencies: UnbanPlayerDependencies = defaultDependencies(),
): Promise<UnbanPlayerResult> {

	let gameServerId: number | null
	try {
		gameServerId = await dependencies.resolveCurrentGameServerId()
	} catch (error) {
		return { ok: false, message: errorMessage(error, `Current server could not be resolved.`) }
	}

	if (typeof gameServerId !== `number` || !Number.isInteger(gameServerId) || gameServerId < 1) {
		return { ok: false, message: `Current server was not resolved.` }
	}

  try {
    if (input.gameServerId && input.gameServerId !== gameServerId) throw new PublicError(`The current server changed. Reopen the action.`)
    await dependencies.validateUnban(input.playerId, gameServerId, input.actionId)
    if (await dependencies.resolveCurrentGameServerId() !== gameServerId) throw new PublicError(`The current server changed. Reopen the action.`)
  } catch (error) {
    return { ok: false, message: errorMessage(error, `Couldn't check this unban. Reopen the action and try again.`) }
  }

	let coreResult: CoreCallResult
	try {
		coreResult = await dependencies.coreUnban(input.playfabId)
	} catch (error) {
		return { ok: false, message: errorMessage(error, `Couldn't confirm whether the unban finished. Check the ban before trying again.`) }
	}

	if (!isOk(coreResult)) {
		return { ok: false, message: getCoreErrorMessage(coreResult, `Couldn't confirm whether the unban finished. Check the ban before trying again.`) }
	}

	try {
		if (input.actionId === undefined) {
			await dependencies.recordUnrelatedUnban({
				playfabId: input.playfabId,
				playerName: input.playerName,
				gameServerId,
			})
		} else {
			await dependencies.recordRelatedUnban({
				playerId: input.playerId,
				actionId: input.actionId,
        ...(input.removeOffense ? { removeOffense: true } : {}),
				gameServerId,
			})
		}
	} catch (error) {
		console.warn(`The unban record could not be saved.`, error)
		return {
			ok: false,
			message: `The unban command was sent, but SpellBook couldn't save the record. Check the ban before repeating the action.`,
			auditFailed: true,
		}
	}

	return { ok: true, message: `Player unbanned.` }
}

function defaultDependencies(): UnbanPlayerDependencies {
	return {
		validateUnban: (id, gameServerId, actionId) => actionsApi(`validateUnban`, { id, gameServerId, actionId }),
		resolveCurrentGameServerId,
		coreUnban: playfabId => getCoreApi().unban(playfabId),
		recordRelatedUnban: async ({ playerId, actionId, gameServerId, removeOffense }) => {
			await unwrap(
				await getServerApi().playerActions.unban(playerId, actionId, { gameServerId, removeOffense }),
				`Player unban audit failed.`,
			)
		},
		recordUnrelatedUnban: async input => {
			await unwrap(
				await getServerApi().recordUnbanByPlayfab(input),
				`Player unban audit failed.`,
			)
		},
	}
}

type CurrentServerSnapshot = Pick<ServerPlayersResult, `externalId` | `serverName` | `players`>
type CurrentServerProfile = {
	gameServer: { id: number; externalId: string } | null
}

export async function resolveCurrentGameServerId(
	fetchCurrentServer: () => Promise<CurrentServerSnapshot> = fetchServerPlayers,
	fetchProfile: (externalId: string) => Promise<CurrentServerProfile> = fetchActiveServerProfile,
): Promise<number | null> {
	const current = await fetchCurrentServer()
	const externalId = current.externalId?.trim()

	if (!externalId || isGameMainMenu(current.serverName, current.players.length)) return null

	const profile = await fetchProfile(externalId)
	if (profile.gameServer?.externalId !== externalId) return null
	return profile.gameServer.id
}

function isOk(result: CoreCallResult): boolean {
	return result.ok && extractEnvelope<unknown>(result)?.ok !== false
}

function errorMessage(error: unknown, fallback: string): string {
	return publicErrorMessage(error, fallback)
}
