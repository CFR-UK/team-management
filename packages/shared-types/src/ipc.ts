import type {
  DeviceStatus,
  Profile,
  TaskPriority,
  TaskSource,
  TaskStatus,
  WorkMode,
} from './domain.js';
import type {
  ConsentStatus,
  DesktopMonitoringStatus,
  DesktopWebcamStatus,
  DisplaySourceInfo,
  EvidenceRecord,
  OsCameraPermissionStatus,
} from './evidence.js';
import type {
  CorrectionRequest,
  CorrectionRequestType,
  TimesheetApproval,
} from './reports.js';

export type DesktopGateState =
  | 'signed_out'
  | 'ready'
  | 'device_revoked'
  | 'update_required'
  | 'account_inactive';

export interface DesktopAuthSession {
  userId: string;
  email: string;
  profile: Profile;
  deviceId: string | null;
  deviceStatus: DeviceStatus | null;
  gateState: DesktopGateState;
  minSupportedVersion: string;
  currentAppVersion: string;
  timezone: string;
}

export interface SignInCredentials {
  email: string;
  password: string;
}

export interface ActiveDesktopState {
  session: {
    id: string;
    work_mode: WorkMode;
    clock_in_at: string;
    status: 'active' | 'on_break';
    last_heartbeat_at: string;
  } | null;
  activeBreak: {
    id: string;
    break_type: string;
    started_at: string;
  } | null;
  activeTaskEntry: {
    id: string;
    task_id: string;
    task_title: string;
    started_at: string;
  } | null;
  pendingSyncCount: number;
  isOnline: boolean;
  todayWorkSeconds: number;
  todayBreakSeconds: number;
  todayTargetMinutes: number | null;
  weeklyWorkSeconds: number;
  weeklyTargetMinutes: number | null;
}

export interface DesktopTaskSummary {
  id: string;
  title: string;
  description: string | null;
  project_id: string | null;
  project_name: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  source: TaskSource;
  estimate_minutes: number | null;
  due_at: string | null;
  blocked_reason: string | null;
  completion_note: string | null;
  tracked_seconds: number;
}

export interface DesktopTimelineItem {
  id: string;
  event_type: string;
  occurred_at_client: string;
  received_at_server: string | null;
  synced: boolean;
  label: string;
  details: string | null;
}

export interface DesktopBridgeApi {
  getAppInfo(): Promise<{
    appName: string;
    appVersion: string;
    platform: string;
    osVersion: string;
    hostname: string;
  }>;
  getSession(): Promise<DesktopAuthSession | null>;
  signIn(credentials: SignInCredentials): Promise<DesktopAuthSession>;
  signOut(): Promise<void>;
  recheckDevice(): Promise<DesktopAuthSession | null>;
  openExternalHelp(): Promise<void>;
  // Stage 2: Time tracking, breaks, tasks, offline sync & timeline
  getActiveState(): Promise<ActiveDesktopState>;
  clockIn(workMode: WorkMode): Promise<ActiveDesktopState>;
  clockOut(note?: string): Promise<ActiveDesktopState>;
  startBreak(breakType: string): Promise<ActiveDesktopState>;
  endBreak(): Promise<ActiveDesktopState>;
  listTasks(): Promise<DesktopTaskSummary[]>;
  createTask(input: {
    title: string;
    description?: string | null;
    project_id?: string | null;
    priority: TaskPriority;
    estimate_minutes?: number | null;
    due_at?: string | null;
  }): Promise<DesktopTaskSummary>;
  updateTask(input: {
    task_id: string;
    title?: string;
    description?: string | null;
    priority?: TaskPriority;
    status?: TaskStatus;
    blocked_reason?: string | null;
    completion_note?: string | null;
  }): Promise<DesktopTaskSummary>;
  startTaskTimer(taskId: string, forceSwitch?: boolean): Promise<ActiveDesktopState>;
  pauseTaskTimer(reason?: string): Promise<ActiveDesktopState>;
  stopTaskTimer(markCompleted?: boolean, completionNote?: string): Promise<ActiveDesktopState>;
  getDailyTimeline(dateIso?: string): Promise<DesktopTimelineItem[]>;
  syncNow(): Promise<{ syncedCount: number; pendingCount: number }>;
  // Stage 3: Screenshot monitoring (visible & consent-acknowledged)
  getMonitoringStatus(): Promise<DesktopMonitoringStatus>;
  listDisplays(): Promise<DisplaySourceInfo[]>;
  selectDisplay(displayId: string): Promise<DesktopMonitoringStatus>;
  acknowledgeMonitoringNotice(policyVersionId: string, noticeVersion: string): Promise<DesktopMonitoringStatus>;
  startSensitivePause(minutes: 5 | 10 | 15, reason: string): Promise<DesktopMonitoringStatus>;
  endSensitivePause(): Promise<DesktopMonitoringStatus>;
  listMyEvidenceStatus(): Promise<EvidenceRecord[]>;
  // Stage 4: Consent-gated still-image webcam verification
  getWebcamStatus(): Promise<DesktopWebcamStatus>;
  respondWebcamConsent(
    action: 'accept' | 'decline' | 'withdraw',
    policyVersionId: string,
    noticeVersion: string
  ): Promise<DesktopWebcamStatus>;
  reportOsCameraPermission(status: OsCameraPermissionStatus): Promise<DesktopWebcamStatus>;
  uploadWebcamSnapshot(jpegBase64: string): Promise<DesktopWebcamStatus>;
  recordWebcamUnavailable(reason: string): Promise<DesktopWebcamStatus>;
  onWebcamCaptureRequested(cb: () => void): () => void;
  disputeVerification(evidenceId: string, reason: string): Promise<void>;
  // Stage 5: Employee timesheets & correction requests
  listMyTimesheets(): Promise<TimesheetApproval[]>;
  submitTimesheet(periodStart: string, periodEnd: string): Promise<TimesheetApproval>;
  listMyCorrectionRequests(): Promise<CorrectionRequest[]>;
  submitCorrectionRequest(input: {
    session_id?: string | null;
    timesheet_id?: string | null;
    request_type: CorrectionRequestType;
    requested_payload: Record<string, unknown>;
    reason: string;
  }): Promise<CorrectionRequest>;
}

export type WebcamConsentState = ConsentStatus | 'pending';
