import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canAccessAdminDashboard,
  canManageUsersInUi,
  getVisibleNavItems,
} from '../src/lib/rbac.js';

describe('@wfm/admin-web RBAC & security checks', () => {
  it('blocks employee role from Admin Dashboard access', () => {
    expect(canAccessAdminDashboard('employee')).toBe(false);
    expect(canAccessAdminDashboard('team_lead')).toBe(true);
    expect(canAccessAdminDashboard('admin')).toBe(true);
    expect(canAccessAdminDashboard('super_admin')).toBe(true);
  });

  it('restricts Admin & Roles and Audit Logs navigation to super_admin', () => {
    const adminKeys = getVisibleNavItems('admin').map((i) => i.key);
    const leadKeys = getVisibleNavItems('team_lead').map((i) => i.key);
    const superKeys = getVisibleNavItems('super_admin').map((i) => i.key);

    expect(adminKeys).not.toContain('roles_grants');
    expect(adminKeys).not.toContain('audit_logs');
    expect(leadKeys).not.toContain('roles_grants');
    expect(superKeys).toContain('roles_grants');
    expect(superKeys).toContain('audit_logs');
  });

  it('requires active can_manage_employees grant for admin user management', () => {
    expect(canManageUsersInUi('admin', [])).toBe(false);
    expect(
      canManageUsersInUi('admin', [
        {
          id: '1',
          user_id: '2',
          scope_type: 'all_employees',
          team_id: null,
          can_view_screenshots: false,
          can_view_webcam: false,
          can_manage_employees: true,
          can_approve_timesheets: true,
          can_export_reports: true,
          granted_by: '3',
          created_at: '2026-12-04T00:00:00Z',
          revoked_at: null,
        },
      ])
    ).toBe(true);
  });

  it('contains zero service_role references anywhere in admin-web/src', () => {
    function walk(dir: string): string[] {
      const entries = readdirSync(dir, { withFileTypes: true });
      return entries.flatMap((entry) =>
        entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
      );
    }
    const files = walk(join(process.cwd(), 'src'));
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/service_role/i);
      expect(content).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
    }
  });
});
