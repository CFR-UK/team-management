import { describe, expect, it } from 'vitest';
import type {
  BreakRecord,
  TaskTimeEntry,
  WorkSession,
} from '../../../packages/shared-types/src/index.js';
import { processSyncBatch, type SyncStateStore } from '../../functions/sync-events/processor.js';

function createInMemoryStore(): {
  store: SyncStateStore;
  sessions: WorkSession[];
  breaks: BreakRecord[];
  taskEntries: TaskTimeEntry[];
  events: Array<{
    id: string;
    employee_id: string;
    session_id: string | null;
    event_type: string;
    occurred_at_client: string;
    received_at_server: string;
    idempotency_key: string;
    anomaly_flags: string[];
  }>;
} {
  let seq = 1;
  const sessions: WorkSession[] = [];
  const breaks: BreakRecord[] = [];
  const taskEntries: TaskTimeEntry[] = [];
  const events: Array<{
    id: string;
    employee_id: string;
    session_id: string | null;
    event_type: string;
    occurred_at_client: string;
    received_at_server: string;
    idempotency_key: string;
    anomaly_flags: string[];
  }> = [];

  const store: SyncStateStore = {
    async findEventByIdempotency(employeeId, key) {
      return (
        events.find((e) => e.employee_id === employeeId && e.idempotency_key === key) ?? null
      );
    },
    async getOpenSession(employeeId) {
      return (
        sessions.find(
          (s) => s.employee_id === employeeId && (s.status === 'active' || s.status === 'on_break')
        ) ?? null
      );
    },
    async createSession(input) {
      const s: WorkSession = {
        id: `sess-${seq++}`,
        employee_id: input.employee_id,
        device_id: input.device_id,
        work_mode: input.work_mode,
        clock_in_at: input.clock_in_at,
        clock_out_at: null,
        status: 'active',
        clock_out_note: null,
        last_heartbeat_at: input.clock_in_at,
        created_at: input.clock_in_at,
        updated_at: input.clock_in_at,
      };
      sessions.push(s);
      return s;
    },
    async updateSession(sessionId, patch) {
      const s = sessions.find((row) => row.id === sessionId)!;
      Object.assign(s, patch);
      return s;
    },
    async getOpenBreak(sessionId) {
      return breaks.find((b) => b.session_id === sessionId && b.ended_at === null) ?? null;
    },
    async createBreak(input) {
      const b: BreakRecord = {
        id: `brk-${seq++}`,
        employee_id: input.employee_id,
        session_id: input.session_id,
        break_type: input.break_type,
        started_at: input.started_at,
        ended_at: null,
        duration_seconds: null,
        created_at: input.started_at,
      };
      breaks.push(b);
      return b;
    },
    async closeBreak(breakId, endedAt, durationSeconds) {
      const b = breaks.find((row) => row.id === breakId)!;
      b.ended_at = endedAt;
      b.duration_seconds = durationSeconds;
    },
    async getOpenTaskEntry(employeeId) {
      return (
        taskEntries.find((t) => t.employee_id === employeeId && t.ended_at === null) ?? null
      );
    },
    async createTaskEntry(input) {
      const t: TaskTimeEntry = {
        id: `tte-${seq++}`,
        task_id: input.task_id,
        employee_id: input.employee_id,
        session_id: input.session_id,
        started_at: input.started_at,
        ended_at: null,
        duration_seconds: null,
        stop_reason: null,
        is_locked: false,
        created_at: input.started_at,
      };
      taskEntries.push(t);
      return t;
    },
    async closeTaskEntry(entryId, endedAt, durationSeconds, reason) {
      const t = taskEntries.find((row) => row.id === entryId)!;
      t.ended_at = endedAt;
      t.duration_seconds = durationSeconds;
      t.stop_reason = reason;
    },
    async insertTimeEvent(input) {
      const id = `ev-${seq++}`;
      events.push({
        id,
        employee_id: input.employee_id,
        session_id: input.session_id,
        event_type: input.event_type,
        occurred_at_client: input.occurred_at_client,
        received_at_server: input.received_at_server,
        idempotency_key: input.idempotency_key,
        anomaly_flags: input.anomaly_flags,
      });
      return { id };
    },
  };

  return { store, sessions, breaks, taskEntries, events };
}

describe('sync-events Edge processor acceptance tests', () => {
  it('prevents duplicate open sessions when Clock In is double-clicked', async () => {
    const { store, sessions } = createInMemoryStore();
    const res = await processSyncBatch({
      employeeId: 'emp-1',
      store,
      serverNow: () => '2026-12-04T09:00:00Z',
      events: [
        {
          idempotency_key: '11111111-1111-4111-8111-111111111111',
          event_type: 'clock_in',
          occurred_at_client: '2026-12-04T09:00:00Z',
          device_id: 'dev-1',
          metadata: { work_mode: 'remote' },
        },
        {
          idempotency_key: '22222222-2222-4222-8222-222222222222',
          event_type: 'clock_in',
          occurred_at_client: '2026-12-04T09:00:01Z',
          device_id: 'dev-1',
          metadata: { work_mode: 'remote' },
        },
      ],
    });

    expect(sessions).toHaveLength(1);
    expect(res.receipts[1]?.anomaly_flags).toContain('duplicate_clock_in_ignored');
  });

  it('closes active break and active task cleanly if Clock Out occurs while on break', async () => {
    const { store, sessions, breaks, taskEntries } = createInMemoryStore();
    let tick = 0;
    const times = [
      '2026-12-04T09:00:00Z',
      '2026-12-04T09:05:00Z',
      '2026-12-04T12:00:00Z',
      '2026-12-04T12:20:00Z',
    ];

    const res = await processSyncBatch({
      employeeId: 'emp-1',
      store,
      serverNow: () => times[tick++] ?? '2026-12-04T12:20:00Z',
      events: [
        {
          idempotency_key: '11111111-1111-4111-8111-111111111111',
          event_type: 'clock_in',
          occurred_at_client: '2026-12-04T09:00:00Z',
          device_id: 'dev-1',
          metadata: { work_mode: 'office' },
        },
        {
          idempotency_key: '22222222-2222-4222-8222-222222222222',
          event_type: 'task_start',
          occurred_at_client: '2026-12-04T09:05:00Z',
          device_id: 'dev-1',
          metadata: { task_id: 'task-1' },
        },
        {
          idempotency_key: '33333333-3333-4333-8333-333333333333',
          event_type: 'break_start',
          occurred_at_client: '2026-12-04T12:00:00Z',
          device_id: 'dev-1',
          metadata: { break_type: 'meal' },
        },
        {
          idempotency_key: '44444444-4444-4444-8444-444444444444',
          event_type: 'clock_out',
          occurred_at_client: '2026-12-04T12:20:00Z',
          device_id: 'dev-1',
          metadata: { note: 'Leaving early' },
        },
      ],
    });

    expect(sessions[0]?.status).toBe('closed');
    expect(breaks[0]?.ended_at).toBe('2026-12-04T12:20:00Z');
    expect(breaks[0]?.duration_seconds).toBe(1200);
    expect(taskEntries[0]?.ended_at).toBe('2026-12-04T12:00:00Z');
    expect(taskEntries[0]?.stop_reason).toBe('break_started');
    expect(res.openSession).toBeNull();
  });

  it('syncs offline events idempotently, preserves client/server timestamps, and enforces non-overlapping task timers', async () => {
    const { store, taskEntries, events } = createInMemoryStore();
    const batch = [
      {
        idempotency_key: '11111111-1111-4111-8111-111111111111',
        event_type: 'clock_in' as const,
        occurred_at_client: '2026-12-04T08:00:00Z',
        device_id: 'dev-1',
        metadata: { work_mode: 'remote' },
      },
      {
        idempotency_key: '22222222-2222-4222-8222-222222222222',
        event_type: 'task_start' as const,
        occurred_at_client: '2026-12-04T08:01:00Z',
        device_id: 'dev-1',
        metadata: { task_id: 'task-a' },
      },
      {
        idempotency_key: '33333333-3333-4333-8333-333333333333',
        event_type: 'task_start' as const,
        occurred_at_client: '2026-12-04T08:30:00Z',
        device_id: 'dev-1',
        metadata: { task_id: 'task-b' },
      },
    ];

    const first = await processSyncBatch({
      employeeId: 'emp-1',
      store,
      serverNow: () => '2026-12-04T09:00:00Z', // 60m delayed offline sync
      events: batch,
    });
    expect(first.receipts.every((r) => !r.duplicate)).toBe(true);
    expect(first.receipts[0]?.anomaly_flags).toContain('offline_delayed_sync_gt_15m');
    expect(events[0]?.occurred_at_client).toBe('2026-12-04T08:00:00Z');
    expect(events[0]?.received_at_server).toBe('2026-12-04T09:00:00Z');
    // Only task-b remains open
    expect(taskEntries.filter((t) => t.ended_at === null)).toHaveLength(1);
    expect(taskEntries.find((t) => t.ended_at === null)?.task_id).toBe('task-b');

    // Retry same batch -> idempotent
    const retry = await processSyncBatch({
      employeeId: 'emp-1',
      store,
      serverNow: () => '2026-12-04T09:05:00Z',
      events: batch,
    });
    expect(retry.receipts.every((r) => r.duplicate)).toBe(true);
    expect(events).toHaveLength(3);
  });
});
