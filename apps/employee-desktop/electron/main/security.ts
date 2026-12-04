import type { BrowserWindowConstructorOptions } from 'electron';

export const ALLOWED_IPC_CHANNELS = [
  'wfm:getAppInfo',
  'wfm:getSession',
  'wfm:signIn',
  'wfm:signOut',
  'wfm:recheckDevice',
  'wfm:openExternalHelp',
  'wfm:getActiveState',
  'wfm:clockIn',
  'wfm:clockOut',
  'wfm:startBreak',
  'wfm:endBreak',
  'wfm:listTasks',
  'wfm:createTask',
  'wfm:updateTask',
  'wfm:startTaskTimer',
  'wfm:pauseTaskTimer',
  'wfm:stopTaskTimer',
  'wfm:getDailyTimeline',
  'wfm:syncNow',
  'wfm:getMonitoringStatus',
  'wfm:listDisplays',
  'wfm:selectDisplay',
  'wfm:acknowledgeMonitoringNotice',
  'wfm:startSensitivePause',
  'wfm:endSensitivePause',
  'wfm:listMyEvidenceStatus',
  'wfm:getWebcamStatus',
  'wfm:respondWebcamConsent',
  'wfm:reportOsCameraPermission',
  'wfm:uploadWebcamSnapshot',
  'wfm:recordWebcamUnavailable',
  'wfm:disputeVerification',
  'wfm:listMyTimesheets',
  'wfm:submitTimesheet',
  'wfm:listMyCorrectionRequests',
  'wfm:submitCorrectionRequest',
] as const;

export type AllowedIpcChannel = (typeof ALLOWED_IPC_CHANNELS)[number];

export function createSecureWebPreferences(preloadPath: string): NonNullable<
  BrowserWindowConstructorOptions['webPreferences']
> {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    devTools: process.env.NODE_ENV === 'development',
  };
}

export function isTrustedSenderUrl(senderUrl: string, devOrigin = 'http://localhost:5174'): boolean {
  if (!senderUrl) return false;
  if (process.env.NODE_ENV === 'development') {
    return senderUrl.startsWith(devOrigin);
  }
  return senderUrl.startsWith('file://');
}

export function isSafeExternalHelpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
