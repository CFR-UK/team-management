import type {
  BreakRecord,
  EventType,
  SyncEventInput,
  SyncEventReceipt,
  TaskTimeEntry,
  WorkMode,
  WorkSession,
} from '../../../packages/shared-types/src/index.ts';

export interface SyncStateStore {
  findEventByIdempotency(employeeId: string, key: string): Promise<{
    id: string;
    session_id: string | null;
    received_at_server: string;
    anomaly_flags: string[];
  } | null>;
  getOpenSession(employeeId: string): Promise<WorkSession | null>;
  createSession(input: {
    employee_id: string;
    device_id: string;
    work_mode: WorkMode;
    clock_in_at: string;
  }): Promise<WorkSession>;
  updateSession(
    sessionId: string,
    patch: Partial<Pick<WorkSession, 'status' | 'clock_out_at' | 'clock_out_note' | 'last_heartbeat_at' | 'work_mode'>>
  ): Promise<WorkSession>;
  getOpenBreak(sessionId: string): Promise<BreakRecord | null>;
  createBreak(input: {
    employee_id: string;
    session_id: string;
    break_type: string;
    started_at: string;
  }): Promise<BreakRecord>;
  closeBreak(breakId: string, endedAt: string, durationSeconds: number): Promise<void>;
  getOpenTaskEntry(employeeId: string): Promise<TaskTimeEntry | null>;
  createTaskEntry(input: {
    task_id: string;
    employee_id: string;
    session_id: string;
    started_at: string;
  }): Promise<TaskTimeEntry>;
  closeTaskEntry(entryId: string, endedAt: string, durationSeconds: number, reason: string): Promise<void>;
  insertTimeEvent(input: {
    employee_id: string;
    session_id: string | null;
    device_id: string;
    event_type: EventType;
    occurred_at_client: string;
    received_at_server: string;
    metadata: Record<string, unknown>;
    idempotency_key: string;
    anomaly_flags: string[];
  }): Promise<{ id: string }>;
}

function secondsBetween(startIso: string, endIso: string): number {
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return 0;
  return Math.floor((e - s) / 1000);
}

export function detectEventAnomalies(occurredClientIso: string, serverIso: string): string[] {
  const flags: string[] = [];
  const clientMs = Date.parse(occurredClientIso);
  const serverMs = Date.parse(serverIso);
  if (Number.isNaN(clientMs) || Number.isNaN(serverMs)) return flags;

  const diffSec = Math.abs(serverMs - clientMs) / 1000;
  if (clientMs - serverMs > 120_000) {
    flags.push('client_clock_ahead_gt_120s');
  } else if (diffSec > 900) {
    flags.push('offline_delayed_sync_gt_15m');
  }
  return flags;
}

/**
 * Processes an ordered batch of employee time events idempotently.
 * Authoritative timestamps come from serverNow(), while occurred_at_client is preserved verbatim.
 */
export async function processSyncBatch(params: {
  employeeId: string;
  events: SyncEventInput[];
  store: SyncStateStore;
  serverNow?: () => string;
}): Promise<{
  receipts: SyncEventReceipt[];
  openSession: WorkSession | null;
  activeBreak: BreakRecord | null;
  activeTaskEntry: TaskTimeEntry | null;
}> {
  const nowFn = params.serverNow ?? (() => new Date().toISOString());
  const ordered = [...params.events].sort((a, b) =>
    a.occurred_at_client.localeCompare(b.occurred_at_client)
  );

  const receipts: SyncEventReceipt[] = [];

  for (const ev of ordered) {
    const existing = await params.store.findEventByIdempotency(
      params.employeeId,
      ev.idempotency_key
    );
    if (existing) {
      receipts.push({
        idempotency_key: ev.idempotency_key,
        event_id: existing.id,
        session_id: existing.session_id,
        received_at_server: existing.received_at_server,
        duplicate: true,
        anomaly_flags: existing.anomaly_flags,
      });
      continue;
    }

    const receivedAt = nowFn();
    const anomalyFlags = detectEventAnomalies(ev.occurred_at_client, receivedAt);
    const metadata = ev.metadata ?? {};
    let openSession = await params.store.getOpenSession(params.employeeId);
    let targetSessionId: string | null = openSession?.id ?? ev.session_id ?? null;

    if (ev.event_type === 'clock_in') {
      if (!openSession) {
        const workMode =
          metadata.work_mode === 'office' ||
          metadata.work_mode === 'remote' ||
          metadata.work_mode === 'other'
            ? metadata.work_mode
            : 'office';
        openSession = await params.store.createSession({
          employee_id: params.employeeId,
          device_id: ev.device_id,
          work_mode: workMode,
          clock_in_at: receivedAt,
        });
        targetSessionId = openSession.id;
      } else {
        anomalyFlags.push('duplicate_clock_in_ignored');
        targetSessionId = openSession.id;
      }
    } else if (ev.event_type === 'clock_out') {
      if (openSession) {
        const activeBreak = await params.store.getOpenBreak(openSession.id);
        if (activeBreak) {
          await params.store.closeBreak(
            activeBreak.id,
            receivedAt,
            secondsBetween(activeBreak.started_at, receivedAt)
          );
          anomalyFlags.push('auto_closed_break_on_clock_out');
        }
        const activeTask = await params.store.getOpenTaskEntry(params.employeeId);
        if (activeTask) {
          await params.store.closeTaskEntry(
            activeTask.id,
            receivedAt,
            secondsBetween(activeTask.started_at, receivedAt),
            'clock_out'
          );
        }
        const note = typeof metadata.note === 'string' ? metadata.note : null;
        openSession = await params.store.updateSession(openSession.id, {
          status: 'closed',
          clock_out_at: receivedAt,
          clock_out_note: note,
          last_heartbeat_at: receivedAt,
        });
        targetSessionId = openSession.id;
      }
    } else if (ev.event_type === 'break_start') {
      if (openSession && openSession.status === 'active') {
        const activeTask = await params.store.getOpenTaskEntry(params.employeeId);
        if (activeTask) {
          await params.store.closeTaskEntry(
            activeTask.id,
            receivedAt,
            secondsBetween(activeTask.started_at, receivedAt),
            'break_started'
          );
        }
        const existingBreak = await params.store.getOpenBreak(openSession.id);
        if (!existingBreak) {
          const breakType =
            typeof metadata.break_type === 'string' ? metadata.break_type : 'short_rest';
          await params.store.createBreak({
            employee_id: params.employeeId,
            session_id: openSession.id,
            break_type: breakType,
            started_at: receivedAt,
          });
        }
        openSession = await params.store.updateSession(openSession.id, {
          status: 'on_break',
          last_heartbeat_at: receivedAt,
        });
        targetSessionId = openSession.id;
      }
    } else if (ev.event_type === 'break_end') {
      if (openSession && openSession.status === 'on_break') {
        const existingBreak = await params.store.getOpenBreak(openSession.id);
        if (existingBreak) {
          await params.store.closeBreak(
            existingBreak.id,
            receivedAt,
            secondsBetween(existingBreak.started_at, receivedAt)
          );
        }
        openSession = await params.store.updateSession(openSession.id, {
          status: 'active',
          last_heartbeat_at: receivedAt,
        });
        targetSessionId = openSession.id;
      }
    } else if (ev.event_type === 'task_start') {
      const taskId = typeof metadata.task_id === 'string' ? metadata.task_id : null;
      if (openSession && openSession.status === 'active' && taskId) {
        const activeTask = await params.store.getOpenTaskEntry(params.employeeId);
        if (activeTask && activeTask.task_id !== taskId) {
          await params.store.closeTaskEntry(
            activeTask.id,
            receivedAt,
            secondsBetween(activeTask.started_at, receivedAt),
            'switched_task'
          );
          anomalyFlags.push('auto_paused_previous_task_timer');
        }
        if (!activeTask || activeTask.task_id !== taskId) {
          await params.store.createTaskEntry({
            task_id: taskId,
            employee_id: params.employeeId,
            session_id: openSession.id,
            started_at: receivedAt,
          });
        }
        targetSessionId = openSession.id;
      }
    } else if (ev.event_type === 'task_pause' || ev.event_type === 'task_stop') {
      const activeTask = await params.store.getOpenTaskEntry(params.employeeId);
      if (activeTask) {
        const reason =
          typeof metadata.reason === 'string'
            ? metadata.reason
            : ev.event_type === 'task_pause'
              ? 'paused'
              : 'stopped';
        await params.store.closeTaskEntry(
          activeTask.id,
          receivedAt,
          secondsBetween(activeTask.started_at, receivedAt),
          reason
        );
      }
    } else if (ev.event_type === 'heartbeat' || ev.event_type === 'app_online') {
      if (openSession) {
        await params.store.updateSession(openSession.id, {
          last_heartbeat_at: receivedAt,
        });
        targetSessionId = openSession.id;
      }
    }

    const inserted = await params.store.insertTimeEvent({
      employee_id: params.employeeId,
      session_id: targetSessionId,
      device_id: ev.device_id,
      event_type: ev.event_type,
      occurred_at_client: ev.occurred_at_client,
      received_at_server: receivedAt,
      metadata,
      idempotency_key: ev.idempotency_key,
      anomaly_flags: anomalyFlags,
    });

    receipts.push({
      idempotency_key: ev.idempotency_key,
      event_id: inserted.id,
      session_id: targetSessionId,
      received_at_server: receivedAt,
      duplicate: false,
      anomaly_flags: anomalyFlags,
    });
  }

  const finalOpenSession = await params.store.getOpenSession(params.employeeId);
  const finalBreak = finalOpenSession
    ? await params.store.getOpenBreak(finalOpenSession.id)
    : null;
  const finalTaskEntry = await params.store.getOpenTaskEntry(params.employeeId);

  return {
    receipts,
    openSession: finalOpenSession,
    activeBreak: finalBreak,
    activeTaskEntry: finalTaskEntry,
  };
}
