import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, powerMonitor, safeStorage, shell, Tray } from 'electron';
import {
  AcknowledgeNoticeArgsSchema,
  BreakTypeSchema,
  ClockOutNoteSchema,
  CompletionNoteSchema,
  CreateCorrectionRequestSchema,
  CreateTaskSchema,
  DateIsoFilterSchema,
  DisplayIdSchema,
  OptionalBooleanSchema,
  OsCameraPermissionSchema,
  PauseReasonSchema,
  ReconcileTimesheetActionSchema,
  SensitivePauseSchema,
  SignInCredentialsSchema,
  SubmitVerificationReviewSchema,
  TaskIdSchema,
  UpdateTaskSchema,
  WebcamConsentActionSchema,
  WebcamSnapshotBase64Schema,
  WorkModeSchema,
} from '@wfm/validation';
import { SignedOfflineQueue } from '../storage/offlineQueue.js';
import { DesktopScreenshotManager } from './screenshotManager.js';
import { DesktopWebcamManager } from './webcamManager.js';
import {
  createSecureWebPreferences,
  isSafeExternalHelpUrl,
  isTrustedSenderUrl,
} from './security.js';
import { DesktopSessionService } from './sessionService.js';
import { DesktopTimeCoordinator } from './timeCoordinator.js';
import { SealedTokenStore } from './tokenStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APP_NAME = process.env.WFM_APP_NAME ?? 'Workforce Tracker';
const SUPABASE_URL = process.env.WFM_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.WFM_SUPABASE_ANON_KEY ?? '';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

function registerValidatedIpc(
  sessionService: DesktopSessionService,
  timeCoordinator: DesktopTimeCoordinator,
  screenshotManager: DesktopScreenshotManager,
  webcamManager: DesktopWebcamManager
): void {
  const handleSecure = <T>(
    channel: string,
    handler: (args: unknown[]) => Promise<T> | T
  ): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      const senderUrl = event.senderFrame?.url ?? '';
      if (!isTrustedSenderUrl(senderUrl)) {
        throw new Error('Blocked IPC call from untrusted sender frame.');
      }
      return handler(args);
    });
  };

  handleSecure('wfm:getAppInfo', () => ({
    appName: APP_NAME,
    appVersion: app.getVersion(),
    platform: process.platform,
    osVersion: os.release(),
    hostname: os.hostname(),
  }));

  handleSecure('wfm:getSession', async () => {
    return sessionService.getCachedSession() ?? sessionService.restoreSession();
  });

  handleSecure('wfm:signIn', async (args) => {
    const credentials = SignInCredentialsSchema.parse(args[0]);
    const sess = await sessionService.signIn(credentials);
    timeCoordinator.startBackgroundLoops();
    await screenshotManager.refreshPolicyAndConsent();
    await webcamManager.refreshPolicyAndConsent();
    return sess;
  });

  handleSecure('wfm:signOut', async () => {
    screenshotManager.stopScheduler();
    webcamManager.stopScheduler();
    timeCoordinator.stopBackgroundLoops();
    await sessionService.signOut();
  });

  handleSecure('wfm:recheckDevice', async () => {
    return sessionService.recheckDevice();
  });

  handleSecure('wfm:openExternalHelp', async () => {
    const helpUrl = 'https://github.com/CFR-UK/team-management';
    if (isSafeExternalHelpUrl(helpUrl)) {
      await shell.openExternal(helpUrl);
    }
  });

  handleSecure('wfm:getActiveState', () => timeCoordinator.getActiveState());

  handleSecure('wfm:clockIn', async (args) => {
    const workMode = WorkModeSchema.parse(args[0]);
    const state = await timeCoordinator.clockIn(workMode);
    await screenshotManager.refreshPolicyAndConsent();
    await webcamManager.refreshPolicyAndConsent();
    screenshotManager.scheduleNextCapture();
    webcamManager.scheduleNextCapture();
    return state;
  });

  handleSecure('wfm:clockOut', async (args) => {
    const note = ClockOutNoteSchema.parse(args[0]);
    screenshotManager.stopScheduler();
    webcamManager.stopScheduler();
    return timeCoordinator.clockOut(note);
  });

  handleSecure('wfm:startBreak', (args) => {
    const breakType = BreakTypeSchema.parse(args[0]);
    return timeCoordinator.startBreak(breakType);
  });

  handleSecure('wfm:endBreak', () => timeCoordinator.endBreak());

  handleSecure('wfm:listTasks', () => timeCoordinator.listTasks());

  handleSecure('wfm:createTask', (args) => {
    const input = CreateTaskSchema.parse(args[0]);
    return timeCoordinator.createTask(input);
  });

  handleSecure('wfm:updateTask', (args) => {
    const input = UpdateTaskSchema.parse(args[0]);
    return timeCoordinator.updateTask(input);
  });

  handleSecure('wfm:startTaskTimer', (args) => {
    const taskId = TaskIdSchema.parse(args[0]);
    const forceSwitch = OptionalBooleanSchema.parse(args[1]);
    return timeCoordinator.startTaskTimer(taskId, forceSwitch);
  });

  handleSecure('wfm:pauseTaskTimer', (args) => {
    const reason = PauseReasonSchema.parse(args[0]);
    return timeCoordinator.pauseTaskTimer(reason);
  });

  handleSecure('wfm:stopTaskTimer', (args) => {
    const markCompleted = OptionalBooleanSchema.parse(args[0]);
    const note = CompletionNoteSchema.parse(args[1]);
    return timeCoordinator.stopTaskTimer(markCompleted, note);
  });

  handleSecure('wfm:getDailyTimeline', (args) => {
    const dateIso = DateIsoFilterSchema.parse(args[0]);
    return timeCoordinator.getDailyTimeline(dateIso);
  });

  handleSecure('wfm:syncNow', () => timeCoordinator.syncNow());

  handleSecure('wfm:getMonitoringStatus', () => screenshotManager.getMonitoringStatus());
  handleSecure('wfm:listDisplays', () => screenshotManager.listDisplays());
  handleSecure('wfm:selectDisplay', (args) => {
    const displayId = DisplayIdSchema.parse(args[0]);
    return screenshotManager.selectDisplay(displayId);
  });
  handleSecure('wfm:acknowledgeMonitoringNotice', (args) => {
    const parsed = AcknowledgeNoticeArgsSchema.parse({
      policy_version_id: args[0],
      notice_version: args[1],
    });
    return screenshotManager.acknowledgeMonitoringNotice(
      parsed.policy_version_id,
      parsed.notice_version
    );
  });
  handleSecure('wfm:startSensitivePause', async (args) => {
    const parsed = SensitivePauseSchema.parse({ minutes: args[0], reason: args[1] });
    const status = await screenshotManager.startSensitivePause(parsed.minutes, parsed.reason);
    webcamManager.setSensitivePauseUntil(status.sensitivePauseUntil);
    return status;
  });
  handleSecure('wfm:endSensitivePause', async () => {
    webcamManager.setSensitivePauseUntil(null);
    return screenshotManager.endSensitivePause();
  });
  handleSecure('wfm:listMyEvidenceStatus', () => screenshotManager.listMyEvidenceStatus());

  handleSecure('wfm:getWebcamStatus', () => webcamManager.getWebcamStatus());
  handleSecure('wfm:respondWebcamConsent', (args) => {
    const action = WebcamConsentActionSchema.parse(args[0]);
    const notice = AcknowledgeNoticeArgsSchema.parse({
      policy_version_id: args[1],
      notice_version: args[2],
    });
    return webcamManager.respondConsent(action, notice.policy_version_id, notice.notice_version);
  });
  handleSecure('wfm:reportOsCameraPermission', (args) => {
    const status = OsCameraPermissionSchema.parse(args[0]);
    return webcamManager.reportOsPermission(status);
  });
  handleSecure('wfm:uploadWebcamSnapshot', (args) => {
    const b64 = WebcamSnapshotBase64Schema.parse(args[0]);
    return webcamManager.uploadWebcamSnapshot(b64);
  });
  handleSecure('wfm:recordWebcamUnavailable', (args) => {
    const reason = PauseReasonSchema.parse(args[0]) ?? 'camera_unavailable';
    return webcamManager.recordWebcamUnavailable(reason);
  });
  handleSecure('wfm:disputeVerification', (args) => {
    const parsed = SubmitVerificationReviewSchema.parse({
      evidence_id: args[0],
      status: 'employee_disputed',
      reason: args[1],
    });
    return webcamManager.disputeVerification(parsed.evidence_id, parsed.reason ?? '');
  });

  handleSecure('wfm:listMyTimesheets', () => timeCoordinator.listMyTimesheets());
  handleSecure('wfm:submitTimesheet', (args) => {
    const parsed = ReconcileTimesheetActionSchema.parse({
      action: 'submit',
      period_start: args[0],
      period_end: args[1],
    });
    if (parsed.action !== 'submit') throw new Error('Invalid action');
    return timeCoordinator.submitTimesheet(parsed.period_start, parsed.period_end);
  });
  handleSecure('wfm:listMyCorrectionRequests', () =>
    timeCoordinator.listMyCorrectionRequests()
  );
  handleSecure('wfm:submitCorrectionRequest', (args) => {
    const parsed = CreateCorrectionRequestSchema.parse(args[0]);
    return timeCoordinator.submitCorrectionRequest(parsed);
  });
}

function createWindow(): void {
  const preloadPath = join(__dirname, '..', 'preload', 'index.cjs');
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 900,
    minHeight: 640,
    title: APP_NAME,
    webPreferences: createSecureWebPreferences(preloadPath),
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedSenderUrl(targetUrl)) {
      event.preventDefault();
    }
  });

  if (process.env.NODE_ENV === 'development') {
    void mainWindow.loadURL('http://localhost:5174');
  } else {
    void mainWindow.loadFile(join(__dirname, '..', '..', 'dist', 'index.html'));
  }
}

function setupTray(): void {
  const iconPath = join(__dirname, '..', '..', 'assets', 'tray-default.png');
  try {
    tray = new Tray(iconPath);
  } catch {
    return;
  }
  tray.setToolTip(`${APP_NAME} — Clocked Out`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Open ${APP_NAME}`, click: () => mainWindow?.show() },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ])
  );
}

void app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const tokenStore = new SealedTokenStore(userDataDir, safeStorage);
  const offlineQueue = new SignedOfflineQueue(userDataDir, safeStorage);
  const sessionService = new DesktopSessionService({
    supabaseUrl: SUPABASE_URL,
    supabaseAnonKey: SUPABASE_ANON_KEY,
    appVersion: app.getVersion(),
    tokenStore,
  });
  const timeCoordinator = new DesktopTimeCoordinator({
    getClient: () => sessionService.getAuthenticatedClient(),
    getSessionMeta: () => sessionService.getSessionMeta(),
    queue: offlineQueue,
  });
  const screenshotManager = new DesktopScreenshotManager({
    getClient: () => sessionService.getAuthenticatedClient(),
    getSessionMeta: () => sessionService.getSessionMeta(),
    timeCoordinator,
  });
  const webcamManager = new DesktopWebcamManager({
    getClient: () => sessionService.getAuthenticatedClient(),
    getSessionMeta: () => sessionService.getSessionMeta(),
    timeCoordinator,
    getWindow: () => mainWindow,
  });

  registerValidatedIpc(sessionService, timeCoordinator, screenshotManager, webcamManager);
  createWindow();
  setupTray();

  powerMonitor.on('lock-screen', () => {
    screenshotManager.setScreenLocked(true);
    webcamManager.setScreenLocked(true);
    void timeCoordinator.handlePowerSignal('screen_locked');
  });
  powerMonitor.on('unlock-screen', () => {
    screenshotManager.setScreenLocked(false);
    webcamManager.setScreenLocked(false);
    void timeCoordinator.handlePowerSignal('screen_unlocked');
  });
  powerMonitor.on('suspend', () => void timeCoordinator.handlePowerSignal('app_offline'));
  powerMonitor.on('resume', () => void timeCoordinator.handlePowerSignal('app_online'));

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
