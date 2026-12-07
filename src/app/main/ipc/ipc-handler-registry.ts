import { BrowserWindow, dialog, shell, type IpcMain } from 'electron';
import { is } from '@electron-toolkit/utils'
import type { HttpClient } from '../api/http-client';
import type { FocusMonitor } from '../focus/focus-monitor';
import type { AppHealthService } from '../health/app-health-service';
import type { RequestIdFactory } from '../request-id-factory';
import type { AppSettingsService } from '../services/app-settings-service';
import type { AntiAfkService } from '../services/anti-afk-service'
import type { CurrentGameSnapshotStore } from '../services/currentGameSnapshotStore'
import type { ListPlayersPoller } from '../services/listPlayersPoller'
import type { OverlayActivityGuard } from '../services/overlay-activity-guard';
import type { SentinelService } from '../services/sentinelService'
import type { OverlayWindowController } from '../window/overlay-window-controller';
import type { ToastWindowController } from '../window/toast-window-controller';
import { CoreIpcHandlers } from './core-ipc-handlers';
import { AntiAfkIpcHandlers } from './anti-afk-ipc-handlers'
import { ModerationIpcHandlers } from './moderation-ipc-handlers';
import { OverlayIpcHandlers } from './overlay-ipc-handlers';
import { ServerIpcHandlers } from './server-ipc-handlers';
import { SettingsIpcHandlers } from './settings-ipc-handlers';
import type { AuthIpcHandlers } from './auth-ipc-handlers';
import { SentinelIpcHandlers } from './sentinel-ipc-handlers'
import { DiscordInstallIpcHandlers } from './discord-install-ipc-handlers'
import type { AppUpdateService } from '../appUpdates/appUpdateService'
import { AppUpdateIpc } from '../appUpdates/appUpdateIpc'
import type { DiagnosticLogService } from '../services/diagnosticLogService'
import { DiagnosticLogIpcHandlers } from './diagnosticLogIpcHandlers'
import { rendererUrl } from '../window/rendererRoute'
import { ConsoleSetupIpc } from '../consoleSetup/consoleSetupIpc'
import type { ConsoleSetupService } from '../consoleSetup/consoleSetupService'
import { GameStateIpc } from '../gameState/gameStateIpc'
import type { GameStateService } from '../gameState/gameStateService'
import { AppLinkIpcHandlers } from '../appLinks/appLinkIpcHandlers'
import type { AppLinkInbox } from '../appLinks/appLinkInbox'
import { CommandHistoryIpc } from '../commandHistory/commandHistoryIpc'
import type { CommandHistoryService } from '../commandHistory/commandHistoryService'
import type { ManualActionAccess } from '../services/actions/manualActionAccess'
import type { MaintenanceMonitor } from '../maintenance/maintenanceMonitor'
import { MaintenanceIpc } from '../maintenance/maintenanceIpc'
import { ForensicsIpc } from '../forensics/forensicsIpc'
import { consoleSetupIssue } from '../../shared/consoleSetup'
import type { EvidenceFileSelection } from '../evidence/evidenceFileSelection'
import type { EvidenceSourceProtocol } from '../evidence/evidenceSourceProtocol'

type IpcHandlerRegistryOptions = {
  ipcMain: IpcMain;
  httpClient: HttpClient;
  overlayWindow: OverlayWindowController;
  focusMonitor: FocusMonitor;
  appHealthService: AppHealthService;
  listPlayersPoller: ListPlayersPoller
  currentConnectionClientId?: () => string
  currentGameSnapshots: CurrentGameSnapshotStore
  sentinel: SentinelService
  overlayActivity: OverlayActivityGuard;
  requestIds: RequestIdFactory;
  appSettings: AppSettingsService;
  toastWindow: ToastWindowController;
  auth: AuthIpcHandlers;
  appLinks: AppLinkInbox
  antiAfk: AntiAfkService
  notificationPollMs: number
  appUpdates: AppUpdateService
  diagnosticLogs: DiagnosticLogService
  consoleSetup: ConsoleSetupService
  gameState: GameStateService
  commandHistory: CommandHistoryService
  actionAccess: Pick<ManualActionAccess, `check`>
  maintenance: MaintenanceMonitor
  evidenceFiles: EvidenceFileSelection
  evidenceSources: EvidenceSourceProtocol
};

/**
 * Composes the channel-family IPC handler classes.
 * The registry is the only place that knows all IPC dependencies, keeping index.ts lifecycle-only.
 */
export class IpcHandlerRegistry {
  constructor(private readonly options: IpcHandlerRegistryOptions) {}

  register(): void {
    const { appHealthService, appSettings, httpClient, ipcMain, listPlayersPoller, overlayActivity, requestIds } = this.options;
    const { focusMonitor, overlayWindow, actionAccess } = this.options

    new DiagnosticLogIpcHandlers(ipcMain, this.options.diagnosticLogs, async event => {
      const parent = BrowserWindow.fromWebContents(event.sender)
      if (!parent) return undefined
      const result = await dialog.showSaveDialog(parent, {
        title: `Save SpellBook logs`,
        defaultPath: `SpellBook-logs-${new Date().toISOString().replace(/[:.]/gu, `-`)}.log`,
        filters: [{ name: `Log files`, extensions: [`log`] }],
      })
      return result.canceled ? undefined : result.filePath
    }, rendererUrl(`/`, is.dev ? process.env.ELECTRON_RENDERER_URL : undefined)).register()

    new OverlayIpcHandlers(
      ipcMain,
      overlayWindow,
      focusMonitor,
      this.options.toastWindow,
      overlayActivity,
      this.options.notificationPollMs,
    ).register();
    new AppUpdateIpc(ipcMain, this.options.appUpdates, overlayWindow).register()
    new SettingsIpcHandlers(ipcMain, appSettings, overlayWindow, httpClient).register();
    new MaintenanceIpc(ipcMain, this.options.maintenance, httpClient, overlayWindow).register()
    new ForensicsIpc(ipcMain, httpClient, overlayWindow).register()
    new ConsoleSetupIpc(ipcMain, this.options.consoleSetup, overlayWindow).register()
    new GameStateIpc(ipcMain, this.options.gameState, overlayWindow).register()
    new CommandHistoryIpc(ipcMain, this.options.commandHistory, overlayWindow, () => this.options.auth.canInspectCommandHistory()).register()
    this.options.auth.register();
    new AppLinkIpcHandlers(ipcMain, this.options.appLinks, overlayWindow).register()
    new AntiAfkIpcHandlers(ipcMain, this.options.antiAfk).register()
    new SentinelIpcHandlers(ipcMain, this.options.sentinel, overlayWindow).register()
    new ServerIpcHandlers(ipcMain, httpClient, overlayWindow, this.options.currentConnectionClientId, this.options.evidenceFiles, this.options.evidenceSources).register()
    new DiscordInstallIpcHandlers(ipcMain, httpClient, url => shell.openExternal(url)).register()
    new CoreIpcHandlers(
      ipcMain,
      httpClient,
      appHealthService,
      listPlayersPoller,
      this.options.currentGameSnapshots,
      requestIds,
      overlayActivity,
      overlayWindow,
      this.options.gameState,
      actionAccess,
      () => {
        const setup = this.options.consoleSetup.getState()
        return setup.commandsBlocked ? setup.commandIssue ?? consoleSetupIssue : null
      }
    ).register();
    new ModerationIpcHandlers(ipcMain, httpClient, requestIds, overlayActivity, actionAccess, this.options.currentGameSnapshots).register()
  }
}
