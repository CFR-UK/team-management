import { Alert, Button, Card, RoleBadge, StatusPill } from '@wfm/ui';
import React, { useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { canAccessAdminDashboard, getVisibleNavItems, type AdminRouteKey } from '../lib/rbac.js';
import { AttendancePage } from './AttendancePage.js';
import { EmployeesPage } from './EmployeesPage.js';
import { LiveMonitorPage } from './LiveMonitorPage.js';
import { MonitoringPoliciesPage } from './MonitoringPoliciesPage.js';
import { OverviewPage } from './OverviewPage.js';
import { ReportsPage } from './ReportsPage.js';
import { RolesGrantsPage } from './RolesGrantsPage.js';
import { SchedulesPage } from './SchedulesPage.js';
import { ScreenshotsPage } from './ScreenshotsPage.js';
import { TasksProjectsPage } from './TasksProjectsPage.js';
import { AuditLogsPage, TeamsPage } from './TeamsPage.js';
import { TimesheetsPage } from './TimesheetsPage.js';
import { WebcamVerificationPage } from './WebcamVerificationPage.js';

export function DashboardShell() {
  const { profile, grants, organization, signOut } = useAuth();
  const [route, setRoute] = useState<AdminRouteKey>('overview');

  if (!profile) return null;

  if (!canAccessAdminDashboard(profile.role)) {
    return (
      <main style={{ padding: '48px', maxWidth: '520px', margin: '0 auto' }}>
        <Card title="Employee Account Boundary">
          <Alert tone="warning" title="Desktop Application Required">
            Employee accounts use the Windows Desktop App for attendance, tasks, and timelines.
            You do not have Admin Dashboard permissions.
          </Alert>
          <div style={{ marginTop: '16px' }}>
            <Button variant="secondary" onClick={() => void signOut()}>
              Sign Out
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  const navItems = getVisibleNavItems(profile.role, grants);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header
        style={{
          backgroundColor: '#0f172a',
          color: '#f8fafc',
          padding: '12px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <strong style={{ fontSize: '15px' }}>
            {organization?.name ?? 'Workforce Tracker'} — Admin
          </strong>
          <StatusPill
            label={`TZ: ${organization?.timezone ?? 'Asia/Karachi'}`}
            tone="info"
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '13px' }}>{profile.full_name}</span>
          <RoleBadge role={profile.role} />
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign Out
          </Button>
        </div>
      </header>

      <div style={{ display: 'flex', flex: 1 }}>
        <aside
          style={{
            width: '220px',
            backgroundColor: '#ffffff',
            borderRight: '1px solid #e2e8f0',
            padding: '16px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {navItems.map((item) => {
            const active = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setRoute(item.key)}
                style={{
                  textAlign: 'left',
                  padding: '9px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: active ? 700 : 500,
                  backgroundColor: active ? '#eff6ff' : 'transparent',
                  color: active ? '#1d4ed8' : '#334155',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </aside>

        <main style={{ flex: 1, padding: '24px' }}>
          {route === 'overview' && <OverviewPage />}
          {route === 'live_monitor' && <LiveMonitorPage />}
          {route === 'employees' && <EmployeesPage />}
          {route === 'teams' && <TeamsPage />}
          {route === 'tasks_projects' && <TasksProjectsPage />}
          {route === 'attendance' && <AttendancePage />}
          {route === 'timesheets' && <TimesheetsPage />}
          {route === 'screenshots' && <ScreenshotsPage />}
          {route === 'webcam_verification' && <WebcamVerificationPage />}
          {route === 'reports' && <ReportsPage />}
          {route === 'schedules' && <SchedulesPage />}
          {route === 'roles_grants' && <RolesGrantsPage />}
          {route === 'monitoring_policies' && <MonitoringPoliciesPage />}
          {route === 'audit_logs' && <AuditLogsPage />}
          {route === 'settings' && (
            <Card title="Organization Settings">
              <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>
                Timezone: <strong>{organization?.timezone ?? 'Asia/Karachi'}</strong> | Minimum
                Supported Desktop App:{' '}
                <strong>{organization?.min_supported_desktop_version ?? '0.1.0'}</strong>
              </p>
            </Card>
          )}
        </main>
      </div>
    </div>
  );
}
