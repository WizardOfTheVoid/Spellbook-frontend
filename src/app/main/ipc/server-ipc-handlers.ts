import type { IpcMain } from 'electron';
import { parseDashboardQuery, parseDashboardTimelineQuery } from '@spellbook/shared/dashboard'
import { parsePlayerRankQuery } from '@spellbook/shared/playerRank'
import { EvidenceFileSelection } from '../evidence/evidenceFileSelection'
import type { TeamServerClaimsInput } from '@spellbook/shared/teamServers.js'
import type { HttpClient } from '../api/http-client';
import type { ServerPlayersPayload } from '../types';
import { parsePlayerListQuery } from '@spellbook/shared/playerListQuery.js'
import { parsePlayerEnrichmentIds } from '@spellbook/shared/playerEnrichment.js'
import { parseGameServerListQuery } from '@spellbook/shared/gameServerListQuery.js'
import { notificationTones, type NotificationTone } from '@spellbook/shared/notifications.js'
import { parseServerHistoryPeriod } from '@spellbook/shared/gameServerOverview.js'
import { readDiscordConfigurationPatch } from '@spellbook/shared/discordConfiguration.js'
import { PlayerSearchRequests } from './playerSearchRequests'
import { registerContentArticleIpcHandlers } from './contentArticleIpcHandlers'
import { registerContentAssetIpcHandlers } from './contentAssetIpcHandlers'
import { registerContentShareIpcHandlers } from './contentShareIpcHandlers'
import { registerContentBookmarkIpcHandlers } from './contentBookmarkIpcHandlers'
import { registerEvidenceImportIpcHandlers } from './evidenceImportIpcHandlers'
import type { EvidenceSourceProtocol } from '../evidence/evidenceSourceProtocol'
import { parseEvidenceDraftPatch } from '@spellbook/shared/evidenceSubmission'

type JsonRecord = Record<string, unknown>;

/**
 * Registers IPC handlers for app-server data reads.
 * These requests go to the local server/database layer and intentionally do not touch Core or the game.
 */
export class ServerIpcHandlers {
  private readonly searches = new PlayerSearchRequests()
  private readonly evidenceFiles: EvidenceFileSelection
  constructor(
    private readonly ipcMain: IpcMain,
    private readonly httpClient: HttpClient,
    overlay?: { hide(): void, show(): void },
    private readonly currentConnectionClientId?: () => string,
    evidenceFiles?: EvidenceFileSelection,
    private readonly evidenceSources?: EvidenceSourceProtocol
  ) { this.evidenceFiles = evidenceFiles ?? new EvidenceFileSelection({ overlay }) }

  register(): void {
    registerEvidenceImportIpcHandlers(this.ipcMain, this.httpClient, this.evidenceFiles, this.evidenceSources)
    registerContentAssetIpcHandlers(this.ipcMain, this.httpClient)
    registerContentArticleIpcHandlers(this.ipcMain, this.httpClient)
    registerContentShareIpcHandlers(this.ipcMain, this.httpClient)
    registerContentBookmarkIpcHandlers(this.ipcMain, this.httpClient)
    this.ipcMain.handle(`server:admin:users:playfab-id`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const userId = ServerIpcHandlers.requiredId(source.userId, `userId`)
      if (typeof source.playfabId !== `string`) throw new Error(`PlayFab ID is required.`)
      return this.httpClient.patchServer(`/users/${userId}/playfab-id`, { playfabId: source.playfabId })
    })
    this.ipcMain.handle(`server:players:presence`, async (_event, ids: unknown) => {
      if (!Array.isArray(ids) || ids.length > 100 || !ids.length || ids.some(id => !Number.isSafeInteger(id) || id < 1)) throw new Error(`Provide 1 to 100 player IDs.`)
      return this.httpClient.getServer(`/players/presence`, { ids: [...new Set(ids)].join(`,`) })
    })
    this.ipcMain.handle(`server:evidence:select`, async () => this.evidenceFiles.select())
    this.ipcMain.handle(`server:evidence:release`, async (_event, ids: unknown) => {
      if (!Array.isArray(ids) || ids.length > 100 || !ids.every(id => typeof id === `string`)) throw new Error(`Invalid evidence file selection.`)
      this.evidenceFiles.release(ids)
    })
    this.ipcMain.handle(`server:evidence:check-duplicates`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const originalByteSize = input.originalByteSize
      const originalSha256 = input.originalSha256
      if (typeof originalByteSize !== `number` || !Number.isSafeInteger(originalByteSize) || originalByteSize < 1 ||
        typeof originalSha256 !== `string` || !/^[a-f0-9]{64}$/u.test(originalSha256)) {
        throw new Error(`Invalid evidence signature.`)
      }
      const extra = input.clip === undefined ? {} : { clip: parseEvidenceDraftPatch({ clip: input.clip }).clip, sourceDurationMs: input.sourceDurationMs }
      return this.httpClient.postServer(`/evidence/duplicates/check`, { originalByteSize, originalSha256, ...extra })
    })
    this.ipcMain.handle(`server:evidence:upload`, async (event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const file = this.evidenceFiles.get(String(input.fileId))
      if (!file) throw new Error(`Select the evidence file again.`)
      const details = {
        ...(input.playerId === undefined
          ? { playfabId: ServerIpcHandlers.requiredString(input.playfabId, `playfabId`) }
          : { playerId: ServerIpcHandlers.requiredId(input.playerId, `playerId`) }),
        nicknameId: input.nicknameId === null ? null : ServerIpcHandlers.requiredId(input.nicknameId, `nicknameId`),
        subtypes: input.subtypes,
        kind: file.kind
      }
      const fileId = String(input.fileId)
      const result = await this.httpClient.uploadEvidence(file.path, details, progress => {
        if (!event.sender.isDestroyed()) event.sender.send(`server:evidence:progress`, { ...progress, fileId })
      })
      if (result.ok) this.evidenceFiles.release([fileId])
      return result
    })
    this.ipcMain.handle(`server:evidence:list`, async (_event, payload: unknown) =>
      this.httpClient.getServer(`/evidence/player/${ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).playerId, `playerId`)}`))
    this.ipcMain.handle(`server:evidence:get`, async (_event, payload: unknown) =>
      this.httpClient.getServer(`/evidence/${ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).evidenceId, `evidenceId`)}`))
    this.ipcMain.handle(`server:evidence:by-token`, async (_event, payload: unknown) => {
      const token = ServerIpcHandlers.record(payload).token
      if (typeof token !== `string` || !/^[a-f0-9]{64}$/u.test(token)) throw new Error(`Invalid evidence link.`)
      return this.httpClient.getServer(`/evidence/by-token/${token}`)
    })
    this.ipcMain.handle(`server:evidence:comments`, async (_event, payload: unknown) =>
      this.httpClient.getServer(`/evidence/${ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).evidenceId, `evidenceId`)}/comments`))
    this.ipcMain.handle(`server:evidence:offenses`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const id = ServerIpcHandlers.requiredId(input.evidenceId, `evidenceId`)
      const offenseIds = input.offenseIds
      if (!Array.isArray(offenseIds) || offenseIds.length > 100 || new Set(offenseIds).size !== offenseIds.length ||
        !offenseIds.every(value => typeof value === `number` && Number.isSafeInteger(value) && value > 0)) {
        throw new Error(`Invalid evidence offenses.`)
      }
      return this.httpClient.patchServer(`/evidence/${id}/offenses`, { offenseIds })
    })
    this.ipcMain.handle(`server:evidence:view`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const id = ServerIpcHandlers.requiredId(input.evidenceId, `evidenceId`)
      const { sessionId, watchedMs } = input
      if (typeof sessionId !== `string` || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(sessionId) ||
        typeof watchedMs !== `number` || !Number.isFinite(watchedMs) || watchedMs < 2000 || watchedMs > 86400000) {
        throw new Error(`Invalid evidence view.`)
      }
      return this.httpClient.postServer(`/evidence/${id}/views`, { sessionId, watchedMs })
    })
    this.ipcMain.handle(`server:evidence:delete`, async (_event, payload: unknown) =>
      this.httpClient.deleteServer(`/evidence/${ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).evidenceId, `evidenceId`)}`))
    this.ipcMain.handle(`server:evidence:delete-comment`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      return this.httpClient.deleteServer(`/evidence/${ServerIpcHandlers.requiredId(input.evidenceId, `evidenceId`)}/comments/${ServerIpcHandlers.requiredId(input.commentId, `commentId`)}`)
    })
    this.ipcMain.handle(`server:evidence:comment`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const positionMs = input.positionMs ?? null
      if (positionMs !== null && (!Number.isSafeInteger(positionMs) || Number(positionMs) < 0 || Number(positionMs) > 60000)) {
        throw new Error(`positionMs must be a video position in milliseconds.`)
      }
      return this.httpClient.postServer(
        `/evidence/${ServerIpcHandlers.requiredId(input.evidenceId, `evidenceId`)}/comments`,
        { body: ServerIpcHandlers.requiredString(input.body, `body`), positionMs }
      )
    })
    this.ipcMain.handle(`server:players:enrich`, async (_event, payload: unknown) =>
      this.httpClient.postServer(`/players/enrich`, { playfabIds: parsePlayerEnrichmentIds(payload) }))

    this.ipcMain.handle(`server:actions`, async (_event, operation: string, input: Record<string, unknown> = {}) => {
      const id = () => ServerIpcHandlers.requiredId(input.id, `id`)
      switch (operation) {
          case `events`: return this.httpClient.getServer(`/action-events`, input as Record<string, string | number>)
          case `eventFilters`: return this.httpClient.getServer(`/action-events/filters`)
          case `cancelEvent`: return this.httpClient.postServer(`/action-events/${id()}/cancel`, {})
        case `messageFacts`: return this.httpClient.getServer(`/actions/message-context/${id()}`)
        case `userSettings`: return this.httpClient.getServer(`/users/me/settings`)
        case `saveUserSettings`: return this.httpClient.patchServer(`/users/me/settings`, { settings: input })
        case `requests`: return this.httpClient.getServer(`/actions/requests`)
        case `options`: return this.httpClient.getServer(`/actions/options`)
        case `request`: return this.httpClient.postServer(`/actions/requests`, input)
        case `status`: return this.httpClient.getServer(`/actions/${id()}`)
        case `cancel`: return this.httpClient.postServer(`/actions/${id()}/cancel`, {})
        case `unbanRequest`: return this.httpClient.postServer(`/actions/unban`, input)
        case `offenses`: return this.httpClient.getServer(`/player/${id()}/offenses`)
        case `removeOffense`: {
          const body = ServerIpcHandlers.record(input)
          return this.httpClient.postServer(`/player/${id()}/actions/${ServerIpcHandlers.requiredId(body.actionId, `actionId`)}/remove`, {})
        }
        case `validateUnban`: return this.httpClient.postServer(`/player/${id()}/unban/check`, input)
        case `checkPlayerAction`: return this.httpClient.postServer(`/player-actions/check`, input)
        case `admin`: return this.httpClient.getServer(`/admin/actions`, input as Record<string, string>)
        case `control`: return this.httpClient.postServer(`/admin/actions/control`, input)
        case `tagTypes`: return this.httpClient.getServer(`/definitions/tag-types`)
        case `saveTagType`: return this.httpClient.putServer(`/admin/definitions/tag-types`, input)
        case `definitions`: return this.httpClient.getServer(`/rulesets/definitions`)
        case `previewRule`: return this.httpClient.postServer(`/profiles/${id()}/ruleset/preview`, input)
        case `ruleset`: return this.httpClient.getServer(`/profiles/${id()}/ruleset`)
        case `saveRuleset`: return this.httpClient.putServer(`/profiles/${id()}/ruleset`, input)
        default: throw new Error(`Unknown action operation.`)
      }
    })

    this.ipcMain.handle(`server:admin:notifications:send`, async (_event, payload: unknown) => this.httpClient.postServer(`/admin/notifications`, payload))
    this.ipcMain.handle(`server:admin:discord:guilds`, async () => this.httpClient.getServer(`/discord/broadcasts/guilds`))
    this.ipcMain.handle(`server:admin:discord:queue`, async (_event, payload: unknown) => {
      const beforeId = ServerIpcHandlers.record(payload).beforeId
      return this.httpClient.getServer(`/discord/broadcasts/queue`, beforeId === undefined ? {} : {
        beforeId: ServerIpcHandlers.requiredId(beforeId, `beforeId`)
      })
    })
    this.ipcMain.handle(`server:admin:discord:latest-release`, async () => this.httpClient.getServer(`/discord/broadcasts/latest-release`))
    this.ipcMain.handle(`server:admin:discord:broadcast`, async (_event, payload: unknown) => this.httpClient.postServer(`/discord/broadcasts`, payload))
    this.ipcMain.handle(`server:admin:discord:send`, async (_event, payload: unknown) => this.httpClient.postServer(`/discord/broadcasts/guild`, payload))
    this.ipcMain.handle(`server:admin:discord:broadcast-release`, async (_event, payload: unknown) => this.httpClient.postServer(`/discord/broadcasts/latest-release`, payload))
    this.ipcMain.handle(`server:dashboard:get`, async (_event, input: unknown) => this.httpClient.getServer(`/dashboard`, parseDashboardQuery(input)))
    this.ipcMain.handle(`server:dashboard:timeline`, async (_event, input: unknown) => {
      const detail = parseDashboardTimelineQuery(input)
      return this.httpClient.getServer(`/dashboard/timeline`, { ...detail.query, ...detail.range, maxBuckets: detail.maxBuckets })
    })

    for (const [channel, path] of [
      [`server:players:list`, `/players`], [`server:wanted:list`, `/wanted`],
      [`server:wanted:candidates:list`, `/wanted/candidates`]
    ]) {
      this.ipcMain.handle(channel!, async (event, payload: ServerPlayersPayload, request: unknown) => {
        const query = ServerIpcHandlers.playerQuery(payload)
        return this.searches.run(event, request, signal => this.httpClient.getServer(path!, query, signal))
      })
    }
    this.ipcMain.handle(`server:players:cancel`, (event, request: unknown) => this.searches.cancel(event, request))
    this.ipcMain.handle(`server:wanted:candidates:get`, async (_event, payload: unknown) =>
      this.httpClient.getServer(`/wanted/candidates/${ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).candidateId, `candidateId`)}`))
    for (const decision of [`accept`, `reject`] as const) {
      this.ipcMain.handle(`server:wanted:candidates:${decision}`, async (_event, payload: unknown) => {
        const input = ServerIpcHandlers.record(payload)
        const candidateId = ServerIpcHandlers.requiredId(input.candidateId, `candidateId`)
        const expectedRevision = ServerIpcHandlers.requiredId(input.expectedRevision, `expectedRevision`)
        if (input.reviewNote !== undefined && typeof input.reviewNote !== `string`) throw new Error(`reviewNote must be a string.`)
        const reviewNote = typeof input.reviewNote === `string` ? input.reviewNote : ``
        return this.httpClient.postServer(`/wanted/candidates/${candidateId}/${decision}`, { expectedRevision, reviewNote })
      })
    }
    this.ipcMain.handle(`server:wanted:get`, async (_event, payload: unknown) => {
      const playerId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).playerId, `playerId`)
      return this.httpClient.getServer(`/wanted/${playerId}`)
    })
    this.ipcMain.handle(`server:wanted:create`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      if (source.mock !== undefined && typeof source.mock !== `boolean`) throw new Error(`mock must be a boolean.`)
      if (source.source !== undefined && typeof source.source !== `string`) throw new Error(`source must be a string.`)
      return this.httpClient.postServer(`/wanted`, {
        playfabId: ServerIpcHandlers.requiredString(source.playfabId, `playfabId`),
        mock: source.mock ?? false,
        source: ServerIpcHandlers.optionalString(source.source)
      })
    })
    this.ipcMain.handle(`server:wanted:revert`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, `playerId`)
      return this.httpClient.postServer(`/wanted/${playerId}/revert`, {
        sourceActionId: ServerIpcHandlers.requiredId(source.sourceActionId, `sourceActionId`)
      })
    })
    this.ipcMain.handle(`server:wanted:remove`, async (_event, payload: unknown) => {
      const playerId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).playerId, `playerId`)
      return this.httpClient.deleteServer(`/wanted/${playerId}`)
    })

    this.ipcMain.handle('server:notifications:list', async (_event, payload: unknown) => {
      const { afterId, beforeId, visibility } = ServerIpcHandlers.record(payload)
      if (visibility !== undefined && visibility !== `active` && visibility !== `deleted`) throw new Error(`Invalid notification visibility.`)
      if (afterId !== undefined && (beforeId !== undefined || visibility === `deleted`)) throw new Error(`Invalid notification cursor: use either afterId or beforeId for active notifications.`)
      return this.httpClient.getServer(`/notifications`, {
        ...(afterId === undefined ? {} : { afterId: ServerIpcHandlers.nonNegativeInteger(afterId, `afterId`) }),
        ...(visibility === undefined ? {} : { visibility }),
        ...(beforeId === undefined ? {} : { beforeId: ServerIpcHandlers.requiredId(beforeId, `beforeId`) })
      })
    })
    this.ipcMain.handle(`server:notifications:delete-all`, async () => this.httpClient.deleteServer(`/notifications`))
    this.ipcMain.handle(`server:teams:decide-invitation`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(source.teamId, `teamId`)
      const invitationId = ServerIpcHandlers.requiredId(source.invitationId, `invitationId`)
      const decision = source.decision
      if (decision !== `accept` && decision !== `decline`) throw new Error(`Choose accept or decline.`)
      return this.httpClient.patchServer(`/teams/${teamId}/invitations/${invitationId}`, { decision })
    })
    this.ipcMain.handle(`server:notifications:restore`, async (_event, payload: unknown) => {
      const id = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).notificationId, `notificationId`)
      return this.httpClient.postServer(`/notifications/${id}/restore`, {})
    })
    this.ipcMain.handle('server:notifications:set-read', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const notificationId = ServerIpcHandlers.requiredId(source.notificationId, 'notificationId')
      if (typeof source.read !== 'boolean') throw new Error('read must be a boolean.')
      return this.httpClient.patchServer(`/notifications/${notificationId}/read`, { read: source.read })
    })
    this.ipcMain.handle(`server:notifications:mark-all-read`, async () => {
      return this.httpClient.patchServer(`/notifications/read`, {})
    })
    this.ipcMain.handle('server:notifications:delete', async (_event, payload: unknown) => {
      const notificationId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).notificationId, 'notificationId')
      return this.httpClient.deleteServer(`/notifications/${notificationId}`)
    })
    this.ipcMain.handle('server:admin:notification-tests:create', async (_event, payload: unknown) => {
      return this.httpClient.postServer(
        `/admin/notification-tests/${ServerIpcHandlers.notificationTone(ServerIpcHandlers.record(payload).tone)}`,
        {}
      )
    })

    this.ipcMain.handle('server:profile-owners:list', async (_event, payload?: unknown) => {
      const teamId = payload ? ServerIpcHandlers.record(payload).teamId : undefined
      return this.httpClient.getServer('/profile-owners', teamId === undefined ? undefined : { teamId: ServerIpcHandlers.requiredId(teamId, `teamId`) })
    })
    this.ipcMain.handle('server:admin:users:list', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      return this.httpClient.getServer('/users', {
        limit: ServerIpcHandlers.normalizeInteger(source.limit, 200, 1, 200),
        offset: ServerIpcHandlers.normalizeInteger(source.offset, 0, 0, Number.MAX_SAFE_INTEGER)
      });
    });
    this.ipcMain.handle(`server:admin:audit-logs:list`, async (_event, payload: unknown) => {
      return this.httpClient.getServer(`/admin/audit-logs`, ServerIpcHandlers.auditLogQuery(payload))
    })
    this.ipcMain.handle('server:admin:users:get', async (_event, payload: unknown) => {
      const userId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).userId, 'userId');
      return this.httpClient.getServer(`/users/${userId}`);
    });
    this.ipcMain.handle(`server:admin:users:activity`, async (_event, payload: unknown) => {
      const userId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).userId, `userId`)
      return this.httpClient.getServer(`/users/${userId}/activity`)
    })
    this.ipcMain.handle(`server:admin:users:wanted-permission`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const userId = ServerIpcHandlers.requiredId(source.userId, `userId`)
      if (typeof source.enabled !== `boolean`) throw new Error(`enabled must be a boolean.`)
      return this.httpClient.patchServer(`/users/${userId}/wanted-permission`, { enabled: source.enabled })
    })
    this.ipcMain.handle(`server:admin:users:account-enabled`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const userId = ServerIpcHandlers.requiredId(source.userId, `userId`)
      if (typeof source.enabled !== `boolean`) throw new Error(`enabled must be a boolean.`)
      return this.httpClient.patchServer(`/users/${userId}/account-enabled`, { enabled: source.enabled })
    })
    this.ipcMain.handle(`server:admin:users:release-permission`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const userId = ServerIpcHandlers.requiredId(source.userId, `userId`)
      if (typeof source.enabled !== `boolean`) throw new Error(`enabled must be a boolean.`)
      return this.httpClient.patchServer(`/users/${userId}/release-permission`, { enabled: source.enabled })
    })
    this.ipcMain.handle(`server:admin:teams:list`, async () => this.httpClient.getServer(`/admin/teams`))
    this.ipcMain.handle(`server:admin:teams:members`, async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
      return this.httpClient.getServer(`/admin/teams/${teamId}/members`)
    })
    this.ipcMain.handle('server:admin:users:ban', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const userId = ServerIpcHandlers.requiredId(source.userId, 'userId');
      const reason = ServerIpcHandlers.requiredString(source.reason, 'reason');
      return this.httpClient.postServer(`/users/${userId}/ban`, { reason });
    });
    this.ipcMain.handle('server:admin:tick-actions:list', async () => {
      return this.httpClient.getServer('/admin/tick-actions')
    })
    this.ipcMain.handle('server:admin:tick-action-logs:list', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const runId = ServerIpcHandlers.requiredId(source.runId, 'runId')
      const afterId = source.afterId === undefined
        ? undefined
        : ServerIpcHandlers.normalizeInteger(source.afterId, 0, 0, Number.MAX_SAFE_INTEGER)
      return this.httpClient.getServer(`/admin/tick-action-runs/${runId}/logs`, { afterId })
    })
    this.ipcMain.handle('server:admin:tick-actions:start', async (_event, payload: unknown) => {
      return this.httpClient.postServer(`/admin/tick-actions/${ServerIpcHandlers.tickAction(payload)}/start`, {})
    })
    this.ipcMain.handle('server:admin:tick-actions:stop', async (_event, payload: unknown) => {
      return this.httpClient.postServer(`/admin/tick-actions/${ServerIpcHandlers.tickAction(payload)}/stop`, {})
    })
    this.ipcMain.handle('server:admin:tick-actions:resume', async (_event, payload: unknown) => {
      return this.httpClient.postServer(`/admin/tick-actions/${ServerIpcHandlers.tickAction(payload)}/resume`, {})
    })
    this.ipcMain.handle(`server:todo`, async () => this.httpClient.getServer(`/users/me/todo`))
    this.ipcMain.handle(`server:teams:directory`, async () => this.httpClient.getServer(`/teams/directory`))
    this.ipcMain.handle(`server:teams:servers:update`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(source.teamId, `teamId`)
      return this.httpClient.patchServer(`/teams/${teamId}/servers`, source.input as TeamServerClaimsInput)
    })
    this.ipcMain.handle(`server:teams:pending-count`, async () => this.httpClient.getServer(`/teams/requests/count`))
    this.ipcMain.handle(`server:teams:request`, async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
      return this.httpClient.postServer(`/teams/${teamId}/requests`, {})
    })
    this.ipcMain.handle(`server:teams:requests`, async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
      return this.httpClient.getServer(`/teams/${teamId}/requests`)
    })
    this.ipcMain.handle(`server:teams:decide-request`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(input.teamId, `teamId`)
      const userId = ServerIpcHandlers.requiredId(input.userId, `userId`)
      return this.httpClient.patchServer(`/teams/${teamId}/requests/${userId}`, { decision: input.decision })
    })
    for (const page of [`settings`, `guidelines`] as const) {
      this.ipcMain.handle(`server:teams:${page}`, async (_event, payload: unknown) => {
        const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
        return this.httpClient.getServer(`/teams/${teamId}/${page}`)
      })
      this.ipcMain.handle(`server:teams:${page}:save`, async (_event, payload: unknown) => {
        const source = ServerIpcHandlers.record(payload)
        const teamId = ServerIpcHandlers.requiredId(source.teamId, `teamId`)
        return this.httpClient.patchServer(`/teams/${teamId}/${page}`, source.input)
      })
    }
    this.ipcMain.handle(`server:teams:guidelines:history`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(source.teamId, `teamId`)
      return this.httpClient.getServer(`/teams/${teamId}/guidelines/history`, source.before === undefined ? undefined : { offset: ServerIpcHandlers.requiredId(source.before, `before`) })
    })
    this.ipcMain.handle(`server:teams:invitations`, async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
      return this.httpClient.getServer(`/teams/${teamId}/invitations`)
    })
    this.ipcMain.handle(`server:teams:cancel-invitation`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(source.teamId, `teamId`)
      const invitationId = ServerIpcHandlers.requiredId(source.invitationId, `invitationId`)
      return this.httpClient.deleteServer(`/teams/${teamId}/invitations/${invitationId}`)
    })
    this.ipcMain.handle('server:teams:list', async (_event, payload?: unknown) => this.httpClient.getServer('/teams',
      payload && ServerIpcHandlers.record(payload).all === true ? { all: `true` } : undefined))
    this.ipcMain.handle('server:teams:create', async (_event, payload: unknown) => {
      return this.httpClient.postServer('/teams', ServerIpcHandlers.record(payload));
    });
    this.ipcMain.handle(`server:teams:delete`, async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
      return this.httpClient.deleteServer(`/teams/${teamId}`)
    })
    this.ipcMain.handle(`server:teams:rename`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(input.teamId, `teamId`)
      return this.httpClient.patchServer(`/teams/${teamId}`, { name: input.name })
    })
    this.ipcMain.handle(`server:teams:transfer-ownership`, async (_event, payload: unknown) => {
      const input = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(input.teamId, `teamId`)
      const userId = ServerIpcHandlers.requiredId(input.userId, `userId`)
      return this.httpClient.patchServer(`/teams/${teamId}/ownership`, { userId })
    })
    this.ipcMain.handle('server:teams:members', async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, 'teamId');
      return this.httpClient.getServer(`/teams/${teamId}/members`);
    });
    this.ipcMain.handle('server:teams:member-options', async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, 'teamId');
      return this.httpClient.getServer(`/teams/${teamId}/member-options`);
    });
    this.ipcMain.handle('server:teams:add-member', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const teamId = ServerIpcHandlers.requiredId(source.teamId, 'teamId');
      if (source.force !== undefined && typeof source.force !== `boolean`) throw new Error(`force must be a boolean.`)
      return this.httpClient.postServer(`/teams/${teamId}/members`, { userId: source.userId, ...(source.force === true ? { force: true } : {}) })
    });
    this.ipcMain.handle('server:teams:remove-member', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const teamId = ServerIpcHandlers.requiredId(source.teamId, 'teamId');
      const userId = ServerIpcHandlers.requiredId(source.userId, 'userId');
      return this.httpClient.deleteServer(`/teams/${teamId}/members/${userId}`);
    });
    this.ipcMain.handle('server:teams:permissions', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const teamId = ServerIpcHandlers.requiredId(source.teamId, 'teamId');
      const userId = ServerIpcHandlers.requiredId(source.userId, 'userId');
      return this.httpClient.patchServer(`/teams/${teamId}/members/${userId}/permissions`, { permissions: source.permissions });
    });
    this.ipcMain.handle(`server:teams:discord`, async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
      return this.httpClient.getServer(`/teams/${teamId}/discord`)
    })
    this.ipcMain.handle(`server:teams:discord:unlink`, async (_event, payload: unknown) => {
      const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
      return this.httpClient.deleteServer(`/teams/${teamId}/discord`)
    })
    for (const operation of [`configuration`, `resources`] as const) {
      this.ipcMain.handle(`server:teams:discord:${operation}`, async (_event, payload: unknown) => {
        const teamId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).teamId, `teamId`)
        return this.httpClient.getServer(`/teams/${teamId}/discord/${operation}`)
      })
    }
    this.ipcMain.handle(`server:teams:discord:configuration:save`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const teamId = ServerIpcHandlers.requiredId(source.teamId, `teamId`)
      return this.httpClient.patchServer(`/teams/${teamId}/discord/configuration`, readDiscordConfigurationPatch(source.input))
    })

    this.ipcMain.handle('server:gameservers:list', async (_event, payload: unknown) => {
      return this.httpClient.getServer(`/gameservers`, ServerIpcHandlers.gameServerQuery(payload))
    });

    this.ipcMain.handle('server:gameservers:filter-options', async () => {
      return this.httpClient.getServer(`/gameservers/filter-options`)
    });

    this.ipcMain.handle(`server:gameservers:overview`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const id = ServerIpcHandlers.requiredId(source.gameServerId, `gameServerId`)
      return this.httpClient.getServer(`/gameserver/${id}/overview`, { period: parseServerHistoryPeriod(source.period) })
    })
    this.ipcMain.handle(`server:gameservers:admins`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const id = ServerIpcHandlers.requiredId(source.gameServerId, `gameServerId`)
      if (!Number.isSafeInteger(source.offset) || Number(source.offset) < 0 || Number(source.offset) > 100000) throw new Error(`Invalid admin offset.`)
      return this.httpClient.getServer(`/gameserver/${id}/admins`, { offset: source.offset as number })
    })

    this.ipcMain.handle(`server:gameservers:get`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const gameServerId = ServerIpcHandlers.requiredId(source.gameServerId, `gameServerId`)
      if (source.a2s !== undefined && typeof source.a2s !== `boolean`) throw new Error(`a2s must be a boolean.`)
      if (source.view !== undefined && source.view !== `live`) throw new Error(`Invalid server view.`)
      return this.httpClient.getServer(`/gameserver/${gameServerId}`, { ...(source.a2s === undefined ? {} : { a2s: String(source.a2s) }), ...(source.view ? { view: `live` } : {}) })
    });

    this.ipcMain.handle('server:gameservers:update', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const gameServerId = ServerIpcHandlers.requiredId(source.gameServerId, 'gameServerId');
      return this.httpClient.patchServer(
        `/gameserver/${gameServerId}`,
        ServerIpcHandlers.gameServerPatch(source.patch)
      );
    });

    this.ipcMain.handle(`server:gameservers:players`, async (_event, payload: unknown) => {
      const gameServerId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).gameServerId, `gameServerId`)
      return this.httpClient.getServer(`/gameserver/${gameServerId}/players`, { view: `live`, ...(this.currentConnectionClientId ? { clientId: this.currentConnectionClientId() } : {}) })
    })

    this.ipcMain.handle(`server:gameservers:player-counts`, async (_event, payload: unknown) => {
      const id = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).gameServerId, `gameServerId`)
      return this.httpClient.getServer(`/gameserver/${id}/player-counts`)
    })

    this.ipcMain.handle('server:gameservers:delete', async (_event, payload: unknown) => {
      const gameServerId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).gameServerId, 'gameServerId');
      return this.httpClient.deleteServer(`/gameserver/${gameServerId}`);
    });

    this.ipcMain.handle('server:gameservers:restore', async (_event, payload: unknown) => {
      const gameServerId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).gameServerId, 'gameServerId');
      return this.httpClient.postServer(`/gameserver/${gameServerId}/restore`, {});
    });

    this.ipcMain.handle('server:player-actions:list', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, 'playerId')
      const actionType = ServerIpcHandlers.optionalString(source.actionType)
      return this.httpClient.getServer(`/player/${playerId}/actions`, {
        limit: ServerIpcHandlers.normalizeInteger(source.limit, 200, 1, 200),
        offset: ServerIpcHandlers.normalizeInteger(source.offset, 0, 0, Number.MAX_SAFE_INTEGER),
        ...(actionType ? { actionType } : {})
      })
    })

    this.ipcMain.handle('server:player-actions:get', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, 'playerId')
      const actionId = ServerIpcHandlers.requiredId(source.actionId, 'actionId')
      return this.httpClient.getServer(`/player/${playerId}/actions/${actionId}`)
    })

    this.ipcMain.handle('server:player-actions:unban', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, 'playerId')
      const actionId = ServerIpcHandlers.requiredId(source.actionId, 'actionId')
      return this.httpClient.postServer(
        `/player/${playerId}/actions/${actionId}/unban`,
        ServerIpcHandlers.record(source.input)
      )
    })

    this.ipcMain.handle(`server:player-notes:list`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, `playerId`)
      return this.httpClient.getServer(`/player/${playerId}/notes`, {
        limit: ServerIpcHandlers.normalizeInteger(source.limit, 200, 1, 200),
        offset: ServerIpcHandlers.normalizeInteger(source.offset, 0, 0, Number.MAX_SAFE_INTEGER)
      })
    })

    this.ipcMain.handle(`server:player-notes:create`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, `playerId`)
      return this.httpClient.postServer(
        `/player/${playerId}/notes`,
        ServerIpcHandlers.noteCreate(source.input)
      )
    })

    this.ipcMain.handle(`server:player-notes:update`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, `playerId`)
      const noteId = ServerIpcHandlers.requiredId(source.noteId, `noteId`)
      return this.httpClient.patchServer(
        `/player/${playerId}/notes/${noteId}`,
        ServerIpcHandlers.notePatch(source.input)
      )
    })

    this.ipcMain.handle(`server:user-references:list`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      return this.httpClient.getServer(`/users/references`, {
        limit: ServerIpcHandlers.normalizeInteger(source.limit, 200, 1, 200),
        offset: ServerIpcHandlers.normalizeInteger(source.offset, 0, 0, Number.MAX_SAFE_INTEGER)
      })
    })

    this.ipcMain.handle(`server:user-references:get`, async (_event, payload: unknown) => {
      const userId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).userId, `userId`)
      return this.httpClient.getServer(`/users/references/${userId}`)
    })

    this.ipcMain.handle('server:player:by-playfab', async (_event, payload: unknown) => {
      const playfabId = ServerIpcHandlers.requiredString(ServerIpcHandlers.record(payload).playfabId, 'playfabId');
      return this.httpClient.getServer(`/players/by-playfab/${encodeURIComponent(playfabId)}`);
    });

    this.ipcMain.handle(`server:player:timeline`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, `playerId`)
      const before = ServerIpcHandlers.optionalString(source.before)
      return this.httpClient.getServer(`/player/${playerId}/history`, {
        limit: ServerIpcHandlers.normalizeInteger(source.limit, 30, 1, 100),
        ...(before ? { before } : {})
      })
    })

    this.ipcMain.handle(`server:player:rank`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const playerId = ServerIpcHandlers.requiredId(source.playerId, `playerId`)
      return this.httpClient.getServer(`/player/${playerId}/rank`, parsePlayerRankQuery(source.query))
    })

    this.ipcMain.handle(`server:player:visit-by-playfab`, async (_event, payload: unknown) => {
      const playfabId = ServerIpcHandlers.requiredString(ServerIpcHandlers.record(payload).playfabId, `playfabId`)
      return this.httpClient.postServer(`/players/by-playfab/${encodeURIComponent(playfabId)}/visit`, {})
    })

    this.ipcMain.handle('server:player:refresh-by-playfab', async (_event, payload: unknown) => {
      const playfabId = ServerIpcHandlers.requiredString(ServerIpcHandlers.record(payload).playfabId, 'playfabId')
      return this.httpClient.postServer(`/players/by-playfab/${encodeURIComponent(playfabId)}/refresh`, {})
    })

    this.ipcMain.handle('server:profiles:list', async (_event, payload: unknown) => {
      const owner = ServerIpcHandlers.owner(ServerIpcHandlers.record(payload).owner);
      return this.httpClient.getServer(ServerIpcHandlers.profilePath(owner));
    });

    this.ipcMain.handle('server:profiles:assignments', async () => {
      return this.httpClient.getServer('/server-profiles/assignments');
    });

    this.ipcMain.handle(`server:profiles:presets`, async () => {
      return this.httpClient.getServer(`/server-profiles/presets`)
    })

    this.ipcMain.handle(`server:profiles:preset`, async (_event, payload: unknown) => {
      const profileId = ServerIpcHandlers.requiredId(ServerIpcHandlers.record(payload).profileId, `profileId`)
      return this.httpClient.getServer(`/server-profiles/presets/${profileId}`)
    })

    this.ipcMain.handle('server:profiles:active', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      return this.httpClient.getServer('/server-profiles/active', {
        externalId: ServerIpcHandlers.optionalString(source.externalId)
      });
    });

    this.ipcMain.handle('server:profiles:get', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const owner = ServerIpcHandlers.owner(source.owner);
      const profileId = ServerIpcHandlers.requiredId(source.profileId, 'profileId');
      return this.httpClient.getServer(`${ServerIpcHandlers.profilePath(owner)}/${profileId}`);
    });

    this.ipcMain.handle('server:profiles:create', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const owner = ServerIpcHandlers.owner(source.owner);
      return this.httpClient.postServer(ServerIpcHandlers.profilePath(owner), source.input ?? {});
    });

    this.ipcMain.handle('server:profiles:update', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const owner = ServerIpcHandlers.owner(source.owner);
      const profileId = ServerIpcHandlers.requiredId(source.profileId, 'profileId');
      return this.httpClient.patchServer(`${ServerIpcHandlers.profilePath(owner)}/${profileId}`, source.input ?? {});
    });

    this.ipcMain.handle('server:profiles:delete', async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload);
      const owner = ServerIpcHandlers.owner(source.owner);
      const profileId = ServerIpcHandlers.requiredId(source.profileId, 'profileId');
      return this.httpClient.deleteServer(`${ServerIpcHandlers.profilePath(owner)}/${profileId}`);
    });

    this.ipcMain.handle(`server:profiles:set-enabled`, async (_event, payload: unknown) => {
      const source = ServerIpcHandlers.record(payload)
      const owner = ServerIpcHandlers.owner(source.owner)
      const profileId = ServerIpcHandlers.requiredId(source.profileId, `profileId`)
      if (typeof source.isEnabled !== `boolean`) throw new Error(`isEnabled must be a boolean.`)
      return this.httpClient.patchServer(`${ServerIpcHandlers.profilePath(owner)}/${profileId}/preference`, { isEnabled: source.isEnabled })
    })

    this.ipcMain.handle('server:player-actions:record-by-playfab', async (_event, payload: unknown) => {
      return this.httpClient.postServer('/player-actions/by-playfab', ServerIpcHandlers.record(payload))
    })

    this.ipcMain.handle('server:player-actions:record-unban-by-playfab', async (_event, payload: unknown) => {
      return this.httpClient.postServer('/player-actions/unban-by-playfab', ServerIpcHandlers.record(payload))
    })
  }

  private static normalizeInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
    if (value === undefined || value === null || value === '') {
      return fallback;
    }

    const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;

    if (!Number.isInteger(parsed)) {
      return fallback;
    }

    return Math.min(Math.max(parsed, minimum), maximum);
  }

  private static playerQuery(value: unknown): Record<string, string | number> {
    const parsed = parsePlayerListQuery(value)
    const query = {
      ...parsed,
      include: parsed.include?.join(','),
      isOnline: ServerIpcHandlers.booleanParam(parsed.isOnline),
      active: ServerIpcHandlers.booleanParam(parsed.active),
      newAccounts: ServerIpcHandlers.booleanParam(parsed.newAccounts),
      banned: ServerIpcHandlers.booleanParam(parsed.banned)
    }

    return Object.fromEntries(Object.entries(query).filter(([, item]) => item !== undefined)) as Record<string, string | number>
  }

  private static gameServerQuery(value: unknown): Record<string, string | number> {
    const source = ServerIpcHandlers.record(value)
    const parsed = parseGameServerListQuery(value)
    const query: Record<string, string | number> = {}
    const directKeys = [
      `page`, `search`, `region`, `gameMode`, `mode`, `minSlots`, `maxSlots`, `minPlayers`, `maxPlayers`, `deleted`, `sortBy`, `sortOrder`
    ] as const

    for (const key of directKeys) {
      const item = parsed[key]
      if (source[key] !== undefined && item !== undefined) query[key] = item
    }
    if (source.official !== undefined) {
      query.official = parsed.official === null ? `unknown` : parsed.official ? `1` : `0`
    }
    if (source.includeMainMenu !== undefined) {
      query.includeMainMenu = parsed.includeMainMenu ? `1` : `0`
    }
    for (const key of [`yours`, `duels`] as const) {
      if (source[key] !== undefined) query[key] = parsed[key] ? `1` : `0`
    }

    return query
  }

  private static booleanParam(value: boolean | undefined): string | undefined {
    return value === undefined ? undefined : value ? '1' : '0'
  }

  private static requiredId(value: unknown, name: string): number {
    const id = typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim().length > 0
        ? Number(value)
        : Number.NaN

    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error(`${name} must be a positive integer.`)
    }

    return id
  }

  private static auditLogQuery(value: unknown): Record<string, string | number> {
    const source = ServerIpcHandlers.record(value)
    const query: Record<string, string | number> = {}
    for (const key of [`beforeId`, `actorId`, `gameServerId`] as const) {
      if (source[key] !== undefined) query[key] = ServerIpcHandlers.requiredId(source[key], key)
    }
    if (source.limit !== undefined) {
      const limit = ServerIpcHandlers.requiredId(source.limit, `limit`)
      if (limit > 100) throw new Error(`limit must be an integer between 1 and 100.`)
      query.limit = limit
    }
    for (const key of [
      `eventType`, `targetType`, `targetId`, `outcome`, `createdFrom`, `createdTo`
    ] as const) {
      if (source[key] !== undefined) query[key] = ServerIpcHandlers.requiredString(source[key], key)
    }
    return query
  }

  private static nonNegativeInteger(value: unknown, name: string): number {
    const id = typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim().length > 0
        ? Number(value)
        : Number.NaN

    if (!Number.isSafeInteger(id) || id < 0) {
      throw new Error(`${name} must be a non-negative integer.`)
    }

    return id
  }

  private static notificationTone(value: unknown): NotificationTone {
    if (!notificationTones.includes(value as NotificationTone)) {
      throw new Error('tone must be success, error, warning, or custom.')
    }

    return value as NotificationTone
  }

  private static notePatch(value: unknown): JsonRecord {
    const source = ServerIpcHandlers.record(value)
    const patch: JsonRecord = {}
    if (Object.prototype.hasOwnProperty.call(source, `content`)) {
      patch.content = ServerIpcHandlers.requiredString(source.content, `content`)
    }
    if (Object.prototype.hasOwnProperty.call(source, `scope`)) {
      if (source.scope !== `me` && source.scope !== `admins` && source.scope !== `public`) {
        throw new Error(`scope must be me, admins, or public.`)
      }
      patch.scope = source.scope
    }
    if (Object.keys(patch).length === 0) throw new Error(`At least one note field is required.`)
    return patch
  }

  private static noteCreate(value: unknown): JsonRecord {
    const input = ServerIpcHandlers.notePatch(value)
    if (typeof input.content !== `string`) throw new Error(`content is required.`)
    return input
  }

  private static owner(value: unknown): { type: 'user' | 'team'; id: number } {
    const source = ServerIpcHandlers.record(value);
    const type = source.type;

    if (type !== 'user' && type !== 'team') {
      throw new Error('owner.type must be user or team.');
    }

    return { type, id: ServerIpcHandlers.requiredId(source.id, 'owner.id') };
  }

  private static profilePath(owner: { type: 'user' | 'team'; id: number }): string {
    return `/profile-owners/${owner.type}/${owner.id}/server-profiles`;
  }

  private static requiredString(value: unknown, name: string): string {
    const normalized = ServerIpcHandlers.optionalString(value);

    if (!normalized) {
      throw new Error(`${name} is required.`);
    }

    return normalized;
  }

  private static tickAction(value: unknown): `leaderboard` | `leaderboardXpGaps` | `servers` | `cleanup` | `normalizePlayerNames` | `enrichEmptyPlayers` | `rankAbuseScan` | `playerSearch` {
    const action = ServerIpcHandlers.record(value).action

    if (action !== `leaderboard` && action !== `leaderboardXpGaps` && action !== `servers` && action !== `cleanup` && action !== `normalizePlayerNames` && action !== `enrichEmptyPlayers` && action !== `rankAbuseScan` && action !== `playerSearch`) {
      throw new Error(`action must be leaderboard, leaderboardXpGaps, servers, cleanup, normalizePlayerNames, enrichEmptyPlayers, rankAbuseScan or playerSearch.`)
    }

    return action
  }

  private static optionalString(value: unknown): string | undefined {
    if (typeof value !== 'string') {
      return undefined;
    }

    const normalized = value.trim();
    return normalized.length > 0 ? normalized : undefined;
  }

  private static gameServerPatch(value: unknown): JsonRecord {
    const source = ServerIpcHandlers.record(value);
    const patch: JsonRecord = {};

    for (const key of Object.keys(source)) if (key !== `displayName`) throw new Error(`${key} cannot be updated.`)
    for (const key of [`displayName`]) {
      if (!(key in source)) continue;
      patch[key] = ServerIpcHandlers.optionalString(source[key]) ?? null;
    }

    return patch;
  }

  private static record(value: unknown): JsonRecord {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return {};
    }

    return value as JsonRecord;
  }
}
