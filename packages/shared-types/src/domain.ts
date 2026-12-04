export const USER_ROLES = ['super_admin', 'admin', 'team_lead', 'employee'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const WORK_MODES = ['office', 'remote', 'other'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const SESSION_STATUSES = ['active', 'on_break', 'closed', 'needs_review'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const SCOPE_TYPES = ['all_employees', 'assigned_team', 'specific_team'] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

export const DEVICE_STATUSES = ['active', 'revoked'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_SOURCES = ['employee_created', 'manager_assigned'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

export interface Organization {
  id: string;
  name: string;
  timezone: string;
  min_supported_desktop_version: string;
  clock_in_grace_minutes: number;
  heartbeat_interval_seconds: number;
  heartbeat_gap_threshold_seconds: number;
  allow_mid_session_work_mode_change: boolean;
  created_at: string;
  updated_at: string;
}

export interface Team {
  id: string;
  name: string;
  lead_user_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  team_id: string | null;
  job_title: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminGrant {
  id: string;
  user_id: string;
  scope_type: ScopeType;
  team_id: string | null;
  can_view_screenshots: boolean;
  can_view_webcam: boolean;
  can_manage_employees: boolean;
  can_approve_timesheets: boolean;
  can_export_reports: boolean;
  granted_by: string;
  created_at: string;
  revoked_at: string | null;
}

export interface Device {
  id: string;
  employee_id: string;
  device_fingerprint_hash: string;
  device_name: string;
  platform: 'win32';
  os_version: string;
  app_version: string;
  last_seen_at: string;
  status: DeviceStatus;
  revoked_at: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  actor_user_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}
