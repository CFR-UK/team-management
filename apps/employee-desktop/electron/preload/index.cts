import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridgeApi, SignInCredentials, WorkMode } from '@wfm/shared-types';

const bridgeApi: DesktopBridgeApi = {
  getAppInfo: () => ipcRenderer.invoke('wfm:getAppInfo'),
  getSession: () => ipcRenderer.invoke('wfm:getSession'),
  signIn: (credentials: SignInCredentials) => ipcRenderer.invoke('wfm:signIn', credentials),
  signOut: () => ipcRenderer.invoke('wfm:signOut'),
  recheckDevice: () => ipcRenderer.invoke('wfm:recheckDevice'),
  openExternalHelp: () => ipcRenderer.invoke('wfm:openExternalHelp'),
  getActiveState: () => ipcRenderer.invoke('wfm:getActiveState'),
  clockIn: (workMode: WorkMode) => ipcRenderer.invoke('wfm:clockIn', workMode),
  clockOut: (note?: string) => ipcRenderer.invoke('wfm:clockOut', note),
  startBreak: (breakType: string) => ipcRenderer.invoke('wfm:startBreak', breakType),
  endBreak: () => ipcRenderer.invoke('wfm:endBreak'),
  listTasks: () => ipcRenderer.invoke('wfm:listTasks'),
  createTask: (input) => ipcRenderer.invoke('wfm:createTask', input),
  updateTask: (input) => ipcRenderer.invoke('wfm:updateTask', input),
  startTaskTimer: (taskId: string, forceSwitch?: boolean) =>
    ipcRenderer.invoke('wfm:startTaskTimer', taskId, forceSwitch),
  pauseTaskTimer: (reason?: string) => ipcRenderer.invoke('wfm:pauseTaskTimer', reason),
  stopTaskTimer: (markCompleted?: boolean, completionNote?: string) =>
    ipcRenderer.invoke('wfm:stopTaskTimer', markCompleted, completionNote),
  getDailyTimeline: (dateIso?: string) => ipcRenderer.invoke('wfm:getDailyTimeline', dateIso),
  syncNow: () => ipcRenderer.invoke('wfm:syncNow'),
  getMonitoringStatus: () => ipcRenderer.invoke('wfm:getMonitoringStatus'),
  listDisplays: () => ipcRenderer.invoke('wfm:listDisplays'),
  selectDisplay: (displayId: string) => ipcRenderer.invoke('wfm:selectDisplay', displayId),
  acknowledgeMonitoringNotice: (policyVersionId: string, noticeVersion: string) =>
    ipcRenderer.invoke('wfm:acknowledgeMonitoringNotice', policyVersionId, noticeVersion),
  startSensitivePause: (minutes: 5 | 10 | 15, reason: string) =>
    ipcRenderer.invoke('wfm:startSensitivePause', minutes, reason),
  endSensitivePause: () => ipcRenderer.invoke('wfm:endSensitivePause'),
  listMyEvidenceStatus: () => ipcRenderer.invoke('wfm:listMyEvidenceStatus'),
  getWebcamStatus: () => ipcRenderer.invoke('wfm:getWebcamStatus'),
  respondWebcamConsent: (action, policyVersionId, noticeVersion) =>
    ipcRenderer.invoke('wfm:respondWebcamConsent', action, policyVersionId, noticeVersion),
  reportOsCameraPermission: (status) =>
    ipcRenderer.invoke('wfm:reportOsCameraPermission', status),
  uploadWebcamSnapshot: (jpegBase64) =>
    ipcRenderer.invoke('wfm:uploadWebcamSnapshot', jpegBase64),
  recordWebcamUnavailable: (reason) =>
    ipcRenderer.invoke('wfm:recordWebcamUnavailable', reason),
  onWebcamCaptureRequested: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('wfm:webcamCaptureRequested', listener);
    return () => ipcRenderer.removeListener('wfm:webcamCaptureRequested', listener);
  },
  disputeVerification: (evidenceId, reason) =>
    ipcRenderer.invoke('wfm:disputeVerification', evidenceId, reason),
  listMyTimesheets: () => ipcRenderer.invoke('wfm:listMyTimesheets'),
  submitTimesheet: (periodStart, periodEnd) =>
    ipcRenderer.invoke('wfm:submitTimesheet', periodStart, periodEnd),
  listMyCorrectionRequests: () => ipcRenderer.invoke('wfm:listMyCorrectionRequests'),
  submitCorrectionRequest: (input) => ipcRenderer.invoke('wfm:submitCorrectionRequest', input),
};

contextBridge.exposeInMainWorld('wfmApi', bridgeApi);
