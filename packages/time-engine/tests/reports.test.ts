import { describe, expect, it } from 'vitest';
import {
  buildMvpReportRows,
  reconcileEmployeePeriodTotals,
  serializeReportCsv,
} from '../src/reports.js';

describe('@wfm/time-engine Stage 5 reconciliation & MVP CSV reports', () => {
  it('reconciles flexible targets, unpaid breaks, and append-only admin_adjustment events', () => {
    const totals = reconcileEmployeePeriodTotals({
      periodStart: '2026-12-01',
      periodEnd: '2026-12-02',
      employeeTeamId: 'team-1',
      sessions: [
        {
          id: 's1',
          employee_id: 'emp-1',
          device_id: 'dev-1',
          work_mode: 'office',
          clock_in_at: '2026-12-01T04:00:00Z',
          clock_out_at: '2026-12-01T12:00:00Z', // 8h = 28800s
          status: 'closed',
          clock_out_note: null,
          last_heartbeat_at: '2026-12-01T12:00:00Z',
          created_at: '2026-12-01T04:00:00Z',
          updated_at: '2026-12-01T12:00:00Z',
        },
      ],
      breaks: [
        {
          id: 'b1',
          employee_id: 'emp-1',
          session_id: 's1',
          break_type: 'meal',
          started_at: '2026-12-01T08:00:00Z',
          ended_at: '2026-12-01T08:30:00Z',
          duration_seconds: 1800,
          created_at: '2026-12-01T08:00:00Z',
        },
      ],
      taskEntries: [],
      events: [
        {
          id: 'e1',
          employee_id: 'emp-1',
          session_id: 's1',
          device_id: 'dev-1',
          event_type: 'admin_adjustment',
          occurred_at_client: '2026-12-01T12:30:00Z',
          received_at_server: '2026-12-01T12:30:00Z',
          metadata: { delta_seconds: 1800, reason: 'Forgot clock out credit' },
          idempotency_key: 'k1',
          anomaly_flags: [],
          created_at: '2026-12-01T12:30:00Z',
        },
      ],
      assignments: [
        {
          id: 'a1',
          employee_id: 'emp-1',
          schedule_template_id: 'tpl-1',
          effective_from: '2026-12-01',
          effective_to: null,
          assigned_by: 'sa-1',
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
      templates: [
        {
          id: 'tpl-1',
          name: '40h Flex',
          timezone: 'Asia/Karachi',
          work_days: [1, 2, 3, 4, 5],
          target_minutes_per_day: 480,
          target_minutes_per_week: 2400,
          core_hours_start: null,
          core_hours_end: null,
          break_policy_id: 'bp-1',
          effective_from: '2026-12-01',
          effective_to: null,
          created_by: 'sa-1',
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
      holidays: [{ id: 'h1', holiday_date: '2026-12-02', label: 'Holiday', team_id: null, created_by: 'sa-1', created_at: '2026-12-01T00:00:00Z' }],
    });

    expect(totals.recordedWorkSeconds).toBe(28800 - 1800 + 1800);
    expect(totals.recordedBreakSeconds).toBe(1800);
    expect(totals.adjustmentSeconds).toBe(1800);
    // Dec 1 = 480m, Dec 2 = Holiday (0m) -> 28800s
    expect(totals.targetWorkSeconds).toBe(28800);
  });

  it('builds CSV reports with explicit timezone, date range, and RFC4180 escaping', () => {
    const rows = buildMvpReportRows('project_tracked_time', {
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      timezone: 'Asia/Karachi',
      profiles: [],
      sessions: [],
      breaks: [],
      events: [],
      tasks: [
        {
          id: 't1',
          title: 'Build API',
          description: null,
          employee_id: 'emp-1',
          project_id: 'p1',
          priority: 'normal',
          status: 'completed',
          source: 'employee_created',
          assigned_by: null,
          created_by: 'emp-1',
          estimate_minutes: 60,
          due_at: null,
          blocked_reason: null,
          completion_note: null,
          completed_at: null,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      projects: [
        {
          id: 'p1',
          name: 'Core, Platform',
          client_name: 'CFR "UK"',
          is_active: true,
          created_by: 'sa-1',
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      taskEntries: [
        {
          id: 'te1',
          task_id: 't1',
          employee_id: 'emp-1',
          session_id: 's1',
          started_at: '2026-12-01T05:00:00Z',
          ended_at: '2026-12-01T06:30:00Z',
          duration_seconds: 5400,
          stop_reason: 'completed',
          is_locked: false,
          created_at: '2026-12-01T05:00:00Z',
        },
      ],
      evidence: [],
      timesheets: [],
      assignments: [],
      templates: [],
      holidays: [],
    });

    const csv = serializeReportCsv({
      reportType: 'project_tracked_time',
      timezone: 'Asia/Karachi',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      rows,
    });

    expect(csv).toContain('# Report,project_tracked_time');
    expect(csv).toContain('# Timezone,Asia/Karachi');
    expect(csv).toContain('# Date Range,2026-12-01 to 2026-12-07');
    expect(csv).toContain('"Core, Platform"');
    expect(csv).toContain('"CFR ""UK"""');
    expect(csv).toContain('1.5');
  });
});
