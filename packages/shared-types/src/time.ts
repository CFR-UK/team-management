import type { SessionStatus, TaskPriority, TaskSource, TaskStatus, WorkMode } from './domain.js';

export const EVENT_TYPES = [
  'clock_in',
  'clock_out',
  'work_mode_changed',
  'break_start',
  'break_end',
  'task_start',
  'task_pause',
  'task_stop',
  'heartbeat',
  'heartbeat_missed',
  'app_offline',
  'app_online',
  'screen_locked',
  'screen_unlocked',
  'sensitive_pause_start',
  'sensitive_pause_end',
  'admin_adjustment',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export interface BreakPolicy {
  id: string;
  name: string;
  min_break_minutes: number;
  max_break_minutes: number;
  counts_toward_work_target: boolean;
  allowed_break_types: string[];
  created_by: string;
  created_at: string;
}

export interface WorkScheduleTemplate {
  id: string;
  name: string;
  timezone: string;
  work_days: number[];
  target_minutes_per_day: number | null;
  target_minutes_per_week: number;
  core_hours_start: string | null;
  core_hours_end: string | null;
  break_policy_id: string;
  effective_from: string;
  effective_to: string | null;
  created_by: string;
  created_at: string;
}

export interface EmployeeScheduleAssignment {
  id: string;
  employee_id: string;
  schedule_template_id: string;
  effective_from: string;
  effective_to: string | null;
  assigned_by: string;
  created_at: string;
}

export interface Holiday {
  id: string;
  holiday_date: string;
  label: string;
  team_id: string | null;
  created_by: string;
  created_at: string;
}

export interface WorkSession {
  id: string;
  employee_id: string;
  device_id: string;
  work_mode: WorkMode;
  clock_in_at: string;
  clock_out_at: string | null;
  status: SessionStatus;
  clock_out_note: string | null;
  last_heartbeat_at: string;
  created_at: string;
  updated_at: string;
}

export interface TimeEvent {
  id: string;
  employee_id: string;
  session_id: string | null;
  device_id: string;
  event_type: EventType;
  occurred_at_client: string;
  received_at_server: string;
  metadata: Record<string, unknown>;
  idempotency_key: string;
  anomaly_flags: string[];
  created_at: string;
}

export interface BreakRecord {
  id: string;
  employee_id: string;
  session_id: string;
  break_type: string;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  created_at: string;
}

export interface Project {
  id: string;
  name: string;
  client_name: string | null;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  employee_id: string;
  project_id: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  source: TaskSource;
  assigned_by: string | null;
  created_by: string;
  estimate_minutes: number | null;
  due_at: string | null;
  blocked_reason: string | null;
  completion_note: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskTimeEntry {
  id: string;
  task_id: string;
  employee_id: string;
  session_id: string;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  stop_reason: string | null;
  is_locked: boolean;
  created_at: string;
}

export interface SyncEventInput {
  idempotency_key: string;
  event_type: EventType;
  occurred_at_client: string;
  device_id: string;
  session_id?: string | null;
  metadata?: Record<string, unknown>;
}

export interface SyncEventsRequest {
  events: SyncEventInput[];
}

export interface SyncEventReceipt {
  idempotency_key: string;
  event_id: string;
  session_id: string | null;
  received_at_server: string;
  duplicate: boolean;
  anomaly_flags: string[];
}

export interface SyncEventsResponse {
  receipts: SyncEventReceipt[];
  open_session: WorkSession | null;
  active_break: BreakRecord | null;
  active_task_entry: TaskTimeEntry | null;
}
