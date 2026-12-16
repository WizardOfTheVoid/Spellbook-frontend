import type { CoreCallResult, TimedCallResult } from '../types';
import type { CoreConnection } from '../core/coreConnection'
import { CoreHttpClient } from './core-http-client';
import { CoreRequestPayloadFactory } from './core-request-payload-factory'
import { ServerHttpClient } from './server-http-client';
import type { ConsoleKeyCode } from '../../shared/consoleKey'
import { ConsoleMessageStatistics } from './consoleMessageStatistics'
import { ActionBuilder } from '../core/actionBuilder'
import { ActionClient, type ActionExecutionOptions, type MessageContribution } from '../core/actionClient'
import type { CoreAction, CoreCommand } from '../../shared/coreAction'
import { consoleSetupIssue } from '../../shared/consoleSetup'
import { ResponseParser } from './response-parser'

type HttpClientOptions = {
  coreBaseUrl: string;
  coreAuthToken: string;
  serverBaseUrl: string;
  serverAuthToken: string;
  getConsoleKey?: () => ConsoleKeyCode | null
  getOwnPlayfabId?: () => string | null
  getUserId?: () => number | null
  getUsername?: () => string | null
  getMessageServerId?: () => number | null
  getSentinelEnabled?: () => boolean
  allowAction?: (body: RequestInit[`body`]) => boolean
  prepareAction?: (action: CoreAction) => CoreAction
  getActionIssue?: () => string | null
  getMaintenanceIssue?: () => { code: string, message: string } | null
};

/**
 * Small facade used by services that need both Core and app-server calls.
 * It keeps higher-level modules independent from the concrete Core/server client split.
 */
export class HttpClient {
  private readonly coreClient: CoreHttpClient;
  private readonly serverClient: ServerHttpClient;
  private readonly messageStatistics: ConsoleMessageStatistics

  readonly commands: ActionBuilder
  private readonly actionClient: ActionClient
  private readonly pendingActions = new Set<AbortController>()

  constructor(
    private readonly options: HttpClientOptions,
    coreRequestPayloads: CoreRequestPayloadFactory
  ) {
    this.coreClient = new CoreHttpClient(options.coreBaseUrl, options.coreAuthToken, options.getUserId, options.getUsername)
    this.serverClient = new ServerHttpClient(options.serverBaseUrl, options.serverAuthToken, undefined, options.getUserId, options.getUsername)
    this.messageStatistics = new ConsoleMessageStatistics(this.serverClient)
    this.commands = new ActionBuilder(options.getConsoleKey, options.getOwnPlayfabId)
    this.actionClient = new ActionClient((path, init, contributions) => this.callCore(path, init, contributions), () => coreRequestPayloads.appTarget())
  }

  get coreBaseUrl(): string {
    return this.coreClient.baseUrl;
  }

  get serverBaseUrl(): string {
    return this.serverClient.baseUrl;
  }

  setServerAuthToken(token: string): void {
    this.serverClient.setAuthToken(token);
  }

  setCoreConnection(connection: CoreConnection): void {
    this.coreClient.setConnection(connection.baseUrl, connection.authToken)
  }

  advanceServerAuthEpoch(): void {
    this.serverClient.advanceAuthEpoch()
  }

  get authenticatedUserId() { return this.options.getUserId?.() ?? null }

  contentAssetFile(id: string) { return this.serverClient.contentAsset(`/content/assets/${id}/file`) }

  uploadContentAsset(input: Extract<import('../../shared/contentDeskBridge').AssetCommand, { action: `upload` }>) {
    return this.serverClient.contentAsset(`/content/assets`, input)
  }

  get authenticatedEpoch(): number | null { return this.serverClient.authenticatedEpoch }

  stageEvidenceSource(draftId: number, revision: number, path: string, onProgress?: (progress: import('../../shared/evidenceProgress').EvidenceProgress) => void): Promise<CoreCallResult> {
    return this.serverClient.stageEvidenceSource(draftId, revision, path, onProgress)
  }

  evidencePreview(draftId: number, range: string | null): Promise<Response> { return this.serverClient.evidencePreview(draftId, range) }

  setServerUnauthorizedHandler(handler: (result: CoreCallResult) => void | Promise<void>): void {
    this.serverClient.setUnauthorizedHandler(handler)
  }

  setServerMaintenanceHandler(handler: () => void): void {
    this.serverClient.setMaintenanceHandler(handler)
  }

  async callCore(path: string, init?: RequestInit, contributions?: readonly MessageContribution[]): Promise<CoreCallResult> {
    const action = new URL(path, this.coreBaseUrl).pathname.replace(/\/+$/u, ``) === `/v3/actions`
      && init?.method?.toUpperCase() === `POST`
    const maintenance = action ? this.options.getMaintenanceIssue?.() : null
    if (maintenance) return { ok: false, status: 503, statusText: maintenance.code, data: null, error: maintenance }
    if (action && this.options.allowAction?.(init?.body) === false) {
      return { ok: false, status: 409, statusText: `CONSOLE_SETUP_REQUIRED`, data: null,
        error: { code: `CONSOLE_SETUP_REQUIRED`, message: this.options.getActionIssue?.() ?? consoleSetupIssue } }
    }
    if (action && typeof init?.body === `string`) {
      const request = ResponseParser.parseText(init.body) as { commands?: CoreCommand[] } | null
      if (Array.isArray(request?.commands)) {
        this.commands.validateTargets(request.commands)
        if (this.options.prepareAction) init = { ...init, body: JSON.stringify(this.options.prepareAction(request as CoreAction)) }
      }
    }
    const controller = action ? new AbortController() : null
    if (controller) {
      this.pendingActions.add(controller)
      init = { ...init, signal: init?.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal }
    }
    const epoch = this.serverClient.authenticatedEpoch
    const messageServerId = action ? this.options.getMessageServerId?.() ?? null : null
    try {
      const result = await this.coreClient.call(path, init)
      void this.messageStatistics.record(path, init, result, epoch, messageServerId, contributions)
      return result
    } finally {
      if (controller) this.pendingActions.delete(controller)
    }
  }

  cancelGameActions(): void {
    for (const controller of this.pendingActions) controller.abort()
  }

  get sentinelEnabled(): boolean {
    return this.options.getSentinelEnabled?.() === true
  }

  async executeAction(commands: CoreCommand[], options: ActionExecutionOptions): Promise<CoreCallResult> {
    return this.actionClient.execute(commands, options)
  }

  postServer(path: string, body: unknown, signal?: AbortSignal): Promise<CoreCallResult> {
    return this.serverClient.post(path, body, signal)
  }

  uploadEvidence(filePath: string, details: unknown, onProgress?: (progress: import('../../shared/evidenceProgress').EvidenceProgress) => void): Promise<CoreCallResult> {
    return this.serverClient.uploadEvidence(filePath, details, onProgress)
  }

  patchServer(path: string, body: unknown): Promise<CoreCallResult> {
    return this.serverClient.patch(path, body);
  }

  putServer(path: string, body: unknown): Promise<CoreCallResult> {
    return this.serverClient.put(path, body)
  }

  deleteServer(path: string): Promise<CoreCallResult> {
    return this.serverClient.delete(path);
  }

  getServer(path: string, query: Record<string, string | number | undefined> = {}, signal?: AbortSignal): Promise<CoreCallResult> {
    return this.serverClient.get(path, query, signal)
  }

  async timeCall(call: () => Promise<CoreCallResult>): Promise<TimedCallResult> {
    const startedAtMs = Date.now();
    const result = await call();

    return {
      result,
      latencyMs: Math.max(0, Date.now() - startedAtMs)
    };
  }
}
