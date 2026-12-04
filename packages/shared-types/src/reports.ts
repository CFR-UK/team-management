export const TIMESHEET_STATUSES = ['draft', 'submitted', 'approved', 'rejected'] as const;
export type TimesheetStatus = (typeof TIMESHEET_STATUSES)[number];

export const CORRECTION_REQUEST_TYPES = [
  'missed_clock_out',
  'missed_clock_in',
  'break_adjustment',
  'task_time_adjustment',
  'work_mode_correction',
] as const;
export type CorrectionRequestType = (typeof CORRECTION_REQUEST_TYPES)[number];

export const CORRECTION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

export const MVP_REPORT_TYPES = [
  'daily_attendance',
  'weekly_monthly_timesheet',
  'working_hours_summary',
  'break_duration',
  'task_completion_overdue',
  'project_tracked_time',
  'missing_clockout_gaps',
  'screenshot_capture_status',
  'timesheet_approval_status',
] as const;
export type MvpReportType = (typeof MVP_REPORT_TYPES)[number];

export interface TimesheetApproval {
  id: string;
  employee_id: string;
  period_start: string;
  period_end: string;
  timezone: string;
  recorded_work_seconds: number;
  recorded_break_seconds: number;
  target_work_seconds: number;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  status: TimesheetStatus;
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CorrectionRequest {
  id: string;
  employee_id: string;
  session_id: string | null;
  timesheet_id: string | null;
  request_type: CorrectionRequestType;
  requested_payload: Record<string, unknown>;
  reason: string;
  status: CorrectionStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  resulting_event_id: string | null;
  created_at: string;
}

export interface NotificationEntry {
  id: string;
  recipient_user_id: string;
  notification_type: string;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}
