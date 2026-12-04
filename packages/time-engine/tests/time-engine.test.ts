import { describe, expect, it } from 'vitest';
import {
  calculatePeriodSummary,
  formatDurationHms,
  resolveDailyTargetMinutes,
} from '../src/index.js';

describe('@wfm/time-engine', () => {
  it('calculates flexible net work seconds deducting unpaid breaks and heartbeat gaps', () => {
    const summary = calculatePeriodSummary({
      sessions: [
        {
          id: 's1',
          work_mode: 'remote',
          clock_in_at: '2026-12-04T05:00:00Z',
          clock_out_at: '2026-12-04T13:30:00Z', // 8.5h = 30600s
          status: 'closed',
        },
      ],
      breaks: [
        {
          session_id: 's1',
          started_at: '2026-12-04T08:00:00Z',
          ended_at: '2026-12-04T08:30:00Z', // 30m = 1800s
          duration_seconds: 1800,
        },
      ],
      events: [
        {
          event_type: 'heartbeat_missed',
          received_at_server: '2026-12-04T10:15:00Z',
          metadata: { gap_seconds: 600 },
          anomaly_flags: [],
        },
      ],
      breakPolicy: { counts_toward_work_target: false },
    });

    expect(summary.totalSessionSpanSeconds).toBe(30600);
    expect(summary.unpaidBreakSeconds).toBe(1800);
    expect(summary.gapSeconds).toBe(600);
    expect(summary.netWorkSeconds).toBe(28200);
    expect(summary.workModeSeconds.remote).toBe(30600);
  });

  it('does not fabricate time for unclosed sessions marked needs_review', () => {
    const summary = calculatePeriodSummary({
      sessions: [
        {
          id: 's1',
          work_mode: 'office',
          clock_in_at: '2026-12-03T04:00:00Z',
          clock_out_at: null,
          status: 'needs_review',
        },
      ],
      breaks: [],
      nowIso: '2026-12-04T10:00:00Z',
    });

    expect(summary.totalSessionSpanSeconds).toBe(0);
    expect(summary.netWorkSeconds).toBe(0);
  });

  it('resolves flexible daily target respecting holidays and work_days', () => {
    const assignments = [
      {
        schedule_template_id: 'tpl-1',
        effective_from: '2026-12-01',
        effective_to: null,
      },
    ];
    const templates = [
      {
        id: 'tpl-1',
        work_days: [1, 2, 3, 4, 5],
        target_minutes_per_day: 480,
        target_minutes_per_week: 2400,
      },
    ];
    const holidays = [{ holiday_date: '2026-12-04', team_id: null }];

    // 2026-12-03 is Thursday -> 480m
    expect(
      resolveDailyTargetMinutes({
        dateStr: '2026-12-03',
        employeeTeamId: 't1',
        assignments,
        templates,
        holidays,
      })
    ).toBe(480);

    // 2026-12-04 is Holiday -> 0m
    expect(
      resolveDailyTargetMinutes({
        dateStr: '2026-12-04',
        employeeTeamId: 't1',
        assignments,
        templates,
        holidays,
      })
    ).toBe(0);

    // 2026-12-05 is Saturday -> 0m
    expect(
      resolveDailyTargetMinutes({
        dateStr: '2026-12-05',
        employeeTeamId: 't1',
        assignments,
        templates,
        holidays,
      })
    ).toBe(0);
  });

  it('formats durations as HH:MM:SS', () => {
    expect(formatDurationHms(3661)).toBe('01:01:01');
  });
});
