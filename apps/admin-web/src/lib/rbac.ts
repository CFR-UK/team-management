import type { AdminGrant, UserRole } from '@wfm/shared-types';

export type AdminRouteKey =
  | 'overview'
  | 'live_monitor'
  | 'employees'
  | 'teams'
  | 'tasks_projects'
  | 'attendance'
  | 'timesheets'
  | 'screenshots'
  | 'webcam_verification'
  | 'reports'
  | 'schedules'
  | 'roles_grants'
  | 'monitoring_policies'
  | 'audit_logs'
  | 'settings';

export interface NavItem {
  key: AdminRouteKey;
  label: string;
  roles: readonly UserRole[];
  requiresScreenshotGrant?: boolean;
  requiresWebcamGrant?: boolean;
}

export const STAGE1_NAV_ITEMS: readonly NavItem[] = [
  { key: 'overview', label: 'Overview', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'live_monitor', label: 'Live Monitor', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'employees', label: 'Employees', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'teams', label: 'Teams', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'tasks_projects', label: 'Tasks & Projects', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'attendance', label: 'Attendance & Timeline', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'timesheets', label: 'Timesheets & Approvals', roles: ['super_admin', 'admin', 'team_lead'] },
  {
    key: 'screenshots',
    label: 'Screenshots',
    roles: ['super_admin', 'admin', 'team_lead'],
    requiresScreenshotGrant: true,
  },
  {
    key: 'webcam_verification',
    label: 'Webcam Verification',
    roles: ['super_admin', 'admin', 'team_lead'],
    requiresWebcamGrant: true,
  },
  { key: 'reports', label: 'Reports & CSV', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'schedules', label: 'Schedules & Holidays', roles: ['super_admin', 'admin', 'team_lead'] },
  { key: 'roles_grants', label: 'Admin & Roles', roles: ['super_admin'] },
  { key: 'monitoring_policies', label: 'Monitoring Policies', roles: ['super_admin'] },
  { key: 'audit_logs', label: 'Audit Logs', roles: ['super_admin'] },
  { key: 'settings', label: 'Settings', roles: ['super_admin', 'admin', 'team_lead'] },
];

export function canAccessAdminDashboard(role: UserRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'team_lead';
}

export function getVisibleNavItems(role: UserRole, grants: AdminGrant[] = []): NavItem[] {
  const canViewScreenshots =
    role === 'super_admin' ||
    grants.some((g) => g.revoked_at === null && g.can_view_screenshots);
  const canViewWebcam =
    role === 'super_admin' ||
    grants.some((g) => g.revoked_at === null && g.can_view_webcam);
  return STAGE1_NAV_ITEMS.filter(
    (item) =>
      item.roles.includes(role) &&
      (!item.requiresScreenshotGrant || canViewScreenshots) &&
      (!item.requiresWebcamGrant || canViewWebcam)
  );
}

export function canManageUsersInUi(role: UserRole, grants: AdminGrant[]): boolean {
  if (role === 'super_admin') return true;
  if (role === 'admin') {
    return grants.some((g) => g.revoked_at === null && g.can_manage_employees);
  }
  return false;
}
