import { PublicError } from '@spellbook/shared/publicErrors'
import {
  getServerApi,
  type GameServerListPage,
  type GameServerListQueryInput,
  type GameServerFilterOptions,
  type GameServerPatch,
  type GameServerProfile,
  type GameServerPlayers,
  type GameServerRecord
} from '$lib/core'
import { gameServerChanged } from '$lib/stores/gameServersStore'
import { unwrap } from './apiResult'
import type { TeamServerClaimsInput } from '@spellbook/shared/teamServers.js'
import { getBooleanField, getNumberField, getRecordField, isRecord } from './records'
import type { FormOption } from '$lib/types/ui'
import { getServerLabel } from './displayNames'
import { serverStore } from '$lib/serverStore/serverStore'
import type { GameServerOverview, ServerAdmins, ServerHistoryPeriod } from '@spellbook/shared/gameServerOverview'

export async function getServerOverview(gameServerId: number, period: ServerHistoryPeriod): Promise<GameServerOverview> {
  return unwrap(await getServerApi().gameServers.overview(gameServerId, period), `Server overview request failed.`)
}

export async function getServerAdmins(gameServerId: number, offset: number): Promise<ServerAdmins> {
  return unwrap(await getServerApi().gameServers.admins(gameServerId, offset), `Connected admins request failed.`)
}

export function teamServerOptions(servers: readonly GameServerRecord[], teamId: number): FormOption[] {
  return servers.map(server => {
    const disabled = server.ownerTeamId !== null && server.ownerTeamId !== teamId
    return {
      value: String(server.id), label: getServerLabel(server), disabled,
      tooltip: disabled ? `Claimed by another team` : undefined
    }
  })
}

export function teamServerClaimsInput(initialIds: ReadonlySet<number>, selectedIds: ReadonlySet<number>): TeamServerClaimsInput {
  return {
    claimServerIds: [...selectedIds].filter(id => !initialIds.has(id)),
    unclaimServerIds: [...initialIds].filter(id => !selectedIds.has(id))
  }
}

export async function updateTeamServers(teamId: number, input: TeamServerClaimsInput): Promise<void> {
  await unwrap(await getServerApi().teams.updateServers(teamId, input), `Could not update claimed servers.`)
  gameServerChanged()
}

export async function getServer(gameServerId: number, query?: { a2s?: boolean }): Promise<GameServerProfile> {
  return unwrap<GameServerProfile>(
    await getServerApi().gameServers.get(gameServerId, { view: `live` }),
    `Couldn't load servers. Try again shortly.`
  )
}

export async function getGameServerPlayers(gameServerId: number): Promise<GameServerPlayers> {
  return serverStore.roster(gameServerId)
}

export async function getServerFilterOptions(): Promise<GameServerFilterOptions> {
  const value = await unwrap<unknown>(
    await getServerApi().gameServers.filterOptions(),
    `Couldn't load server filters. Try again shortly.`
  )
  if (!isRecord(value) || !Array.isArray(value.regions) || !Array.isArray(value.gameModes)) {
    throw new Error(`Invalid server filter options.`)
  }
  const strings = (items: unknown[]) => items.map(item => {
    if (typeof item !== `string` || !item.trim()) throw new Error(`Invalid server filter options.`)
    return item
  })
  return { regions: strings(value.regions), gameModes: strings(value.gameModes) }
}

export async function getServers(query: GameServerListQueryInput = {}): Promise<GameServerListPage> {
  const data = await unwrap<unknown>(
    await getServerApi().gameServers.list({ ...query, a2s: undefined, view: `live` }),
    `Couldn't load servers. Try again shortly.`
  )
  return parseGameServerPage(data)
}

export async function getServerBrowserPage(query: GameServerListQueryInput): Promise<GameServerListPage & { totalServers: number }> {
  const { page, sortBy, sortOrder, deleted, includeMainMenu, view, a2s, ...filters } = query
  const filtered = Object.values(filters).some(value => value !== undefined && value !== `` && value !== false)
    || filters.official === false
  const requests = [getServers(query)]
  if (filtered) requests.push(getServers({ deleted, includeMainMenu }))
  const [result, allServers = result] = await Promise.all(requests)
  return { ...result, totalServers: allServers.meta.totalResults }
}

export async function getAllServers(
  query: Omit<GameServerListQueryInput, `page`> = {}
): Promise<GameServerRecord[]> {
  const first = await getServers({ ...query, page: 1 })
  const servers = [...first.servers]

  for (let page = 2; page <= first.meta.totalPages; page += 1) {
    servers.push(...(await getServers({ ...query, page })).servers)
  }

  return servers
}

export async function updateServer(gameServerId: number, patch: GameServerPatch): Promise<GameServerRecord> {
  const server = await unwrap<GameServerRecord>(
    await getServerApi().gameServers.update(gameServerId, patch),
    `Couldn't save the server details. Check the latest details before trying again.`
  )
  gameServerChanged()
  return server
}

export async function deleteServer(gameServerId: number): Promise<void> {
  await unwrap<unknown>(await getServerApi().gameServers.delete(gameServerId), `Couldn't confirm the server was deleted. Refresh the server list to check.`)
  gameServerChanged()
}

export async function restoreServer(gameServerId: number): Promise<void> {
  await unwrap<unknown>(await getServerApi().gameServers.restore(gameServerId), `Server restore failed.`)
  gameServerChanged()
}

function parseGameServerPage(value: unknown): GameServerListPage {
  if (!isRecord(value) || !Array.isArray(value.servers)) throw invalidMetadata()
  const meta = getRecordField(value, `meta`)
  const currentPage = integer(meta, `currentPage`, 1)
  const pageSize = integer(meta, `pageSize`, 100)
  const totalPages = integer(meta, `totalPages`, 0)
  const totalResults = integer(meta, `totalResults`, 0)
  const hasPrevious = getBooleanField(meta, `hasPrevious`)
  const hasNext = getBooleanField(meta, `hasNext`)

  if (
    pageSize !== 100
    || totalPages !== Math.ceil(totalResults / pageSize)
    || hasPrevious !== currentPage > 1
    || hasNext !== currentPage < totalPages
  ) throw invalidMetadata()

  return {
    servers: value.servers.slice(0, 100) as GameServerRecord[],
    meta: { currentPage, pageSize, totalPages, totalResults, hasPrevious, hasNext }
  }
}

function integer(source: Record<string, unknown> | null, key: string, minimum: number): number {
  const value = getNumberField(source, key)
  if (value === null || !Number.isInteger(value) || value < minimum) throw invalidMetadata()
  return value
}

function invalidMetadata(): Error {
  return new PublicError(`Couldn't load the server list. Try again shortly.`)
}
