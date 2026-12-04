import type {
  EmployeeScheduleAssignment,
  EvidenceRecord,
  Holiday,
  Profile,
  Task,
  TimesheetApproval,
  WorkScheduleTemplate,
  WorkSession,
} from '@wfm/shared-types';
import { calculatePeriodSummary, formatDurationHms, resolveDailyTargetMinutes } from '@wfm/time-engine';
import { Alert, Card } from '@wfm/ui';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

export function OverviewPage() {
  const { organization } = useAuth();
  const [metrics, setMetrics] = useState({
    scheduledToday: 0,
    clockedIn: 0,
    notClockedIn: 0,
    onBreak: 0,
    activeTasks: 0,
    completedToday: 0,
    recordedWorkSeconds: 0,
    awaitingApproval: 0,
    captureFailures: 0,
    officeCount: 0,
    remoteCount: 0,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    const supabase = getSupabaseClient();
    void Promise.all([
      supabase.from('profiles').select('*').eq('is_active', true),
      supabase
        .from('work_sessions')
        .select('*')
        .gte('clock_in_at', `${today}T00:00:00Z`),
      supabase.from('tasks').select('*'),
      supabase.from('timesheet_approvals').select('*').eq('status', 'submitted'),
      supabase
        .from('evidence')
        .select('*')
        .eq('upload_status', 'failed')
        .gte('captured_at', `${today}T00:00:00Z`),
      supabase.from('employee_schedule_assignments').select('*'),
      supabase.from('work_schedule_templates').select('*'),
      supabase.from('holidays_and_non_working_days').select('*'),
    ]).then(([pRes, sRes, tRes, tsRes, evRes, aRes, tplRes, hRes]) => {
      if (pRes.error || sRes.error || tRes.error) {
        setError(pRes.error?.message ?? sRes.error?.message ?? tRes.error?.message ?? 'Load failed');
        return;
      }
      const profiles = (pRes.data ?? []) as Profile[];
      const sessions = (sRes.data ?? []) as WorkSession[];
      const tasks = (tRes.data ?? []) as Task[];
      const timesheets = (tsRes.data ?? []) as TimesheetApproval[];
      const failures = (evRes.data ?? []) as EvidenceRecord[];
      const assignments = (aRes.data ?? []) as EmployeeScheduleAssignment[];
      const templates = (tplRes.data ?? []) as WorkScheduleTemplate[];
      const holidays = (hRes.data ?? []) as Holiday[];

      const scheduledCount = profiles.filter((p) => {
        const empAssign = assignments.filter((a) => a.employee_id === p.id);
        return (
          resolveDailyTargetMinutes({
            dateStr: today,
            employeeTeamId: p.team_id,
            assignments: empAssign,
            templates,
            holidays,
          }) > 0
        );
      }).length;

      const openSessions = sessions.filter((s) => s.status === 'active' || s.status === 'on_break');
      const activeEmpIds = new Set(sessions.map((s) => s.employee_id));
      const summary = calculatePeriodSummary({ sessions, breaks: [] });

      setMetrics({
        scheduledToday: scheduledCount,
        clockedIn: openSessions.filter((s) => s.status === 'active').length,
        onBreak: openSessions.filter((s) => s.status === 'on_break').length,
        notClockedIn: Math.max(0, scheduledCount - activeEmpIds.size),
        activeTasks: tasks.filter((t) => t.status === 'in_progress').length,
        completedToday: tasks.filter(
          (t) => t.status === 'completed' && t.completed_at?.startsWith(today)
        ).length,
        recordedWorkSeconds: summary.totalSessionSpanSeconds,
        awaitingApproval: timesheets.length,
        captureFailures: failures.length,
        officeCount: openSessions.filter((s) => s.work_mode === 'office').length,
        remoteCount: openSessions.filter((s) => s.work_mode === 'remote').length,
      });
    });
  }, []);

  const cards = [
    ['Scheduled Today', metrics.scheduledToday],
    ['Clocked In', metrics.clockedIn],
    ['Not Clocked In (Scheduled)', metrics.notClockedIn],
    ['On Break', metrics.onBreak],
    ['Active Tasks', metrics.activeTasks],
    ['Completed Today', metrics.completedToday],
    ['Recorded Span Today', formatDurationHms(metrics.recordedWorkSeconds)],
    ['Timesheets Awaiting Approval', metrics.awaitingApproval],
    ['Capture Failures Today', metrics.captureFailures],
  ] as const;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>
        Operations Overview ({organization?.timezone ?? 'Asia/Karachi'})
      </h1>
      {error && <Alert tone="danger">{error}</Alert>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '12px' }}>
        {cards.map(([label, value]) => (
          <Card key={label}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{label}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, marginTop: '6px' }}>{value}</div>
          </Card>
        ))}
      </div>

      <Card title="Hybrid Work Mode Split (Active Now)">
        <p style={{ margin: 0, fontSize: '13px', color: '#334155' }}>
          Office: <strong>{metrics.officeCount}</strong> • Remote:{' '}
          <strong>{metrics.remoteCount}</strong> • Objective source metrics only (no simplistic
          productivity percentage).
        </p>
      </Card>
    </div>
  );
}
