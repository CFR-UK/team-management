import type {
  BreakPolicy,
  BreakRecord,
  EmployeeScheduleAssignment,
  EvidenceRecord,
  Holiday,
  MvpReportType,
  Profile,
  Project,
  Task,
  TaskTimeEntry,
  TimeEvent,
  TimesheetApproval,
  WorkScheduleTemplate,
  WorkSession,
} from '@wfm/shared-types';
import {
  calculatePeriodSummary,
  resolveDailyTargetMinutes,
} from './index.js';

export interface ReconciledTimesheetTotals {
  recordedWorkSeconds: number;
  recordedBreakSeconds: number;
  gapSeconds: number;
  adjustmentSeconds: number;
  targetWorkSeconds: number;
}

export function enumerateDateRange(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return result;
  }
  const cursor = new Date(start);
  while (cursor <= end && result.length < 400) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

export function reconcileEmployeePeriodTotals(params: {
  periodStart: string;
  periodEnd: string;
  employeeTeamId: string | null;
  sessions: WorkSession[];
  breaks: BreakRecord[];
  taskEntries: TaskTimeEntry[];
  events: TimeEvent[];
  assignments: EmployeeScheduleAssignment[];
  templates: WorkScheduleTemplate[];
  holidays: Holiday[];
  breakPolicy?: Pick<BreakPolicy, 'counts_toward_work_target'> | null;
}): ReconciledTimesheetTotals {
  const summary = calculatePeriodSummary({
    sessions: params.sessions,
    breaks: params.breaks,
    taskEntries: params.taskEntries,
    events: params.events,
    breakPolicy: params.breakPolicy ?? null,
  });

  let adjustmentSeconds = 0;
  for (const ev of params.events) {
    if (
      ev.event_type === 'admin_adjustment' &&
      typeof ev.metadata.delta_seconds === 'number'
    ) {
      adjustmentSeconds += Math.trunc(ev.metadata.delta_seconds);
    }
  }

  let targetMinutes = 0;
  for (const d of enumerateDateRange(params.periodStart, params.periodEnd)) {
    targetMinutes += resolveDailyTargetMinutes({
      dateStr: d,
      employeeTeamId: params.employeeTeamId,
      assignments: params.assignments,
      templates: params.templates,
      holidays: params.holidays,
    });
  }

  return {
    recordedWorkSeconds: Math.max(0, summary.netWorkSeconds + adjustmentSeconds),
    recordedBreakSeconds: summary.breakSeconds,
    gapSeconds: summary.gapSeconds,
    adjustmentSeconds,
    targetWorkSeconds: targetMinutes * 60,
  };
}

export interface ReportDataset {
  periodStart: string;
  periodEnd: string;
  timezone: string;
  profiles: Profile[];
  sessions: WorkSession[];
  breaks: BreakRecord[];
  events: TimeEvent[];
  tasks: Task[];
  projects: Project[];
  taskEntries: TaskTimeEntry[];
  evidence: EvidenceRecord[];
  timesheets: TimesheetApproval[];
  assignments: EmployeeScheduleAssignment[];
  templates: WorkScheduleTemplate[];
  holidays: Holiday[];
}

export type ReportRow = Record<string, string | number | boolean | null>;

export function buildMvpReportRows(
  reportType: MvpReportType,
  data: ReportDataset
): ReportRow[] {
  const empMap = new Map(data.profiles.map((p) => [p.id, p]));
  const projMap = new Map(data.projects.map((p) => [p.id, p]));

  switch (reportType) {
    case 'daily_attendance': {
      return data.sessions.map((s) => {
        const emp = empMap.get(s.employee_id);
        const sessBreaks = data.breaks.filter((b) => b.session_id === s.id);
        const sum = calculatePeriodSummary({ sessions: [s], breaks: sessBreaks });
        return {
          employee: emp?.full_name ?? s.employee_id,
          email: emp?.email ?? '',
          date_utc: s.clock_in_at.slice(0, 10),
          work_mode: s.work_mode,
          clock_in_utc: s.clock_in_at,
          clock_out_utc: s.clock_out_at ?? 'OPEN',
          break_minutes: Math.round(sum.breakSeconds / 60),
          net_work_minutes: Math.round(sum.netWorkSeconds / 60),
          status: s.status,
        };
      });
    }

    case 'weekly_monthly_timesheet':
    case 'working_hours_summary': {
      return data.profiles.map((emp) => {
        const empSess = data.sessions.filter((s) => s.employee_id === emp.id);
        const empBrk = data.breaks.filter((b) => b.employee_id === emp.id);
        const empEv = data.events.filter((e) => e.employee_id === emp.id);
        const empAssign = data.assignments.filter((a) => a.employee_id === emp.id);
        const totals = reconcileEmployeePeriodTotals({
          periodStart: data.periodStart,
          periodEnd: data.periodEnd,
          employeeTeamId: emp.team_id,
          sessions: empSess,
          breaks: empBrk,
          taskEntries: data.taskEntries.filter((t) => t.employee_id === emp.id),
          events: empEv,
          assignments: empAssign,
          templates: data.templates,
          holidays: data.holidays,
        });
        return {
          employee: emp.full_name,
          period_start: data.periodStart,
          period_end: data.periodEnd,
          timezone: data.timezone,
          actual_work_hours: Number((totals.recordedWorkSeconds / 3600).toFixed(2)),
          target_work_hours: Number((totals.targetWorkSeconds / 3600).toFixed(2)),
          break_minutes: Math.round(totals.recordedBreakSeconds / 60),
          gap_minutes: Math.round(totals.gapSeconds / 60),
          adjustment_minutes: Math.round(totals.adjustmentSeconds / 60),
        };
      });
    }

    case 'break_duration': {
      return data.breaks.map((b) => ({
        employee: empMap.get(b.employee_id)?.full_name ?? b.employee_id,
        break_type: b.break_type,
        started_at_utc: b.started_at,
        ended_at_utc: b.ended_at ?? 'ACTIVE',
        duration_minutes: Math.round((b.duration_seconds ?? 0) / 60),
      }));
    }

    case 'task_completion_overdue': {
      const nowMs = Date.now();
      return data.tasks.map((t) => {
        const overdue =
          t.status !== 'completed' && t.due_at !== null && Date.parse(t.due_at) < nowMs;
        return {
          title: t.title,
          assignee: empMap.get(t.employee_id)?.full_name ?? t.employee_id,
          project: t.project_id ? (projMap.get(t.project_id)?.name ?? '') : 'Unassigned',
          priority: t.priority,
          status: t.status,
          source: t.source,
          due_at_utc: t.due_at ?? '',
          overdue,
        };
      });
    }

    case 'project_tracked_time': {
      const taskProj = new Map(data.tasks.map((t) => [t.id, t.project_id]));
      const totals = new Map<string, number>();
      for (const entry of data.taskEntries) {
        const pid = taskProj.get(entry.task_id) ?? 'unassigned';
        totals.set(pid, (totals.get(pid) ?? 0) + (entry.duration_seconds ?? 0));
      }
      return Array.from(totals.entries()).map(([pid, secs]) => ({
        project: pid === 'unassigned' ? 'Unassigned' : (projMap.get(pid)?.name ?? pid),
        client: pid === 'unassigned' ? '' : (projMap.get(pid)?.client_name ?? ''),
        tracked_hours: Number((secs / 3600).toFixed(2)),
        tracked_minutes: Math.round(secs / 60),
      }));
    }

    case 'missing_clockout_gaps': {
      const rows: ReportRow[] = [];
      for (const s of data.sessions) {
        if (s.status === 'needs_review' || !s.clock_out_at) {
          rows.push({
            employee: empMap.get(s.employee_id)?.full_name ?? s.employee_id,
            issue_type: 'missing_clock_out',
            session_id: s.id,
            timestamp_utc: s.clock_in_at,
            details: `Session status=${s.status}`,
          });
        }
      }
      for (const ev of data.events) {
        if (ev.event_type === 'heartbeat_missed' || ev.anomaly_flags.length > 0) {
          rows.push({
            employee: empMap.get(ev.employee_id)?.full_name ?? ev.employee_id,
            issue_type: ev.event_type,
            session_id: ev.session_id ?? '',
            timestamp_utc: ev.received_at_server,
            details: ev.anomaly_flags.join('; ') || JSON.stringify(ev.metadata),
          });
        }
      }
      return rows;
    }

    case 'screenshot_capture_status': {
      return data.evidence
        .filter((e) => e.evidence_type === 'screenshot')
        .map((e) => ({
          employee: empMap.get(e.employee_id)?.full_name ?? e.employee_id,
          captured_at_utc: e.captured_at,
          upload_status: e.upload_status,
          failure_reason: e.failure_reason ?? '',
          byte_size: e.byte_size ?? 0,
        }));
    }

    case 'timesheet_approval_status': {
      return data.timesheets.map((ts) => ({
        employee: empMap.get(ts.employee_id)?.full_name ?? ts.employee_id,
        period_start: ts.period_start,
        period_end: ts.period_end,
        timezone: ts.timezone,
        status: ts.status,
        recorded_work_hours: Number((ts.recorded_work_seconds / 3600).toFixed(2)),
        target_work_hours: Number((ts.target_work_seconds / 3600).toFixed(2)),
        submitted_at: ts.submitted_at ?? '',
        reviewed_at: ts.reviewed_at ?? '',
        review_note: ts.review_note ?? '',
      }));
    }
  }
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function serializeReportCsv(params: {
  reportType: MvpReportType;
  timezone: string;
  periodStart: string;
  periodEnd: string;
  rows: ReportRow[];
}): string {
  const metaLines = [
    `# Report,${escapeCsvCell(params.reportType)}`,
    `# Timezone,${escapeCsvCell(params.timezone)}`,
    `# Date Range,${escapeCsvCell(`${params.periodStart} to ${params.periodEnd}`)}`,
  ];

  if (params.rows.length === 0) {
    return `${metaLines.join('\r\n')}\r\nNo records for selected period.\r\n`;
  }

  const headers = Object.keys(params.rows[0]!);
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = params.rows.map((row) =>
    headers.map((h) => escapeCsvCell(row[h])).join(',')
  );
  return `${[...metaLines, headerLine, ...dataLines].join('\r\n')}\r\n`;
}
