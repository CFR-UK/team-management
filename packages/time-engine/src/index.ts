import type {
  BreakPolicy,
  BreakRecord,
  EmployeeScheduleAssignment,
  Holiday,
  TaskTimeEntry,
  TimeEvent,
  WorkMode,
  WorkScheduleTemplate,
  WorkSession,
} from '@wfm/shared-types';

export interface PeriodWorkSummary {
  totalSessionSpanSeconds: number;
  breakSeconds: number;
  unpaidBreakSeconds: number;
  netWorkSeconds: number;
  gapSeconds: number;
  taskTrackedSeconds: number;
  workModeSeconds: Record<WorkMode, number>;
  anomalyCount: number;
}

export function diffSeconds(startIso: string, endIso: string): number {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return 0;
  }
  return Math.floor((endMs - startMs) / 1000);
}

/**
 * Computes deterministic work, break, gap, and work-mode totals from server-reconciled records.
 * Never invents active work time during app closure, sleep, or heartbeat gaps.
 */
export function calculatePeriodSummary(params: {
  sessions: Pick<WorkSession, 'id' | 'work_mode' | 'clock_in_at' | 'clock_out_at' | 'status'>[];
  breaks: Pick<BreakRecord, 'session_id' | 'started_at' | 'ended_at' | 'duration_seconds'>[];
  taskEntries?: Pick<TaskTimeEntry, 'started_at' | 'ended_at' | 'duration_seconds'>[];
  events?: Pick<TimeEvent, 'event_type' | 'received_at_server' | 'metadata' | 'anomaly_flags'>[];
  breakPolicy?: Pick<BreakPolicy, 'counts_toward_work_target'> | null;
  nowIso?: string;
}): PeriodWorkSummary {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const countsBreakAsWork = params.breakPolicy?.counts_toward_work_target ?? false;

  const workModeSeconds: Record<WorkMode, number> = {
    office: 0,
    remote: 0,
    other: 0,
  };

  let totalSessionSpanSeconds = 0;
  for (const s of params.sessions) {
    // Do not extrapolate active time for unclosed sessions marked needs_review
    if (s.status === 'needs_review' && !s.clock_out_at) {
      continue;
    }
    const end = s.clock_out_at ?? nowIso;
    const span = diffSeconds(s.clock_in_at, end);
    totalSessionSpanSeconds += span;
    workModeSeconds[s.work_mode] += span;
  }

  let breakSeconds = 0;
  for (const b of params.breaks) {
    const dur =
      b.duration_seconds !== null && b.duration_seconds !== undefined
        ? b.duration_seconds
        : diffSeconds(b.started_at, b.ended_at ?? nowIso);
    breakSeconds += Math.max(0, dur);
  }

  const unpaidBreakSeconds = countsBreakAsWork ? 0 : breakSeconds;

  let gapSeconds = 0;
  let anomalyCount = 0;
  for (const ev of params.events ?? []) {
    if (ev.anomaly_flags.length > 0) {
      anomalyCount += 1;
    }
    if (ev.event_type === 'heartbeat_missed' && typeof ev.metadata.gap_seconds === 'number') {
      gapSeconds += Math.max(0, Math.floor(ev.metadata.gap_seconds));
    }
  }

  // Subtract unpaid breaks and recorded offline/sleep gaps from net work seconds
  const netWorkSeconds = Math.max(0, totalSessionSpanSeconds - unpaidBreakSeconds - gapSeconds);

  let taskTrackedSeconds = 0;
  for (const t of params.taskEntries ?? []) {
    const dur =
      t.duration_seconds !== null && t.duration_seconds !== undefined
        ? t.duration_seconds
        : diffSeconds(t.started_at, t.ended_at ?? nowIso);
    taskTrackedSeconds += Math.max(0, dur);
  }

  return {
    totalSessionSpanSeconds,
    breakSeconds,
    unpaidBreakSeconds,
    netWorkSeconds,
    gapSeconds,
    taskTrackedSeconds,
    workModeSeconds,
    anomalyCount,
  };
}

/**
 * Returns ISO weekday 1 (Mon) .. 7 (Sun) for a YYYY-MM-DD local date string.
 */
export function getIsoWeekday(dateStr: string): number {
  const [y = 2026, m = 1, d = 1] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  return day === 0 ? 7 : day;
}

/**
 * Resolves flexible target minutes for an employee on a local organization date (YYYY-MM-DD).
 * Returns 0 on holidays or non-working days; never hardcodes a 9-to-6 shift.
 */
export function resolveDailyTargetMinutes(params: {
  dateStr: string;
  employeeTeamId: string | null;
  assignments: Pick<
    EmployeeScheduleAssignment,
    'schedule_template_id' | 'effective_from' | 'effective_to'
  >[];
  templates: Pick<
    WorkScheduleTemplate,
    'id' | 'work_days' | 'target_minutes_per_day' | 'target_minutes_per_week'
  >[];
  holidays: Pick<Holiday, 'holiday_date' | 'team_id'>[];
}): number {
  const isHoliday = params.holidays.some(
    (h) =>
      h.holiday_date === params.dateStr &&
      (h.team_id === null || h.team_id === params.employeeTeamId)
  );
  if (isHoliday) return 0;

  const assignment = params.assignments.find(
    (a) =>
      a.effective_from <= params.dateStr &&
      (a.effective_to === null || a.effective_to >= params.dateStr)
  );
  if (!assignment) return 0;

  const template = params.templates.find((t) => t.id === assignment.schedule_template_id);
  if (!template) return 0;

  const weekday = getIsoWeekday(params.dateStr);
  if (!template.work_days.includes(weekday)) return 0;

  if (template.target_minutes_per_day !== null) {
    return template.target_minutes_per_day;
  }
  return Math.round(template.target_minutes_per_week / Math.max(1, template.work_days.length));
}

export function formatDurationHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export * from './reports.js';
