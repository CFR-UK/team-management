import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActiveDesktopState,
  CorrectionRequest,
  CorrectionRequestType,
  DesktopTaskSummary,
  DesktopTimelineItem,
  EventType,
  SyncEventsResponse,
  TaskPriority,
  TaskStatus,
  TimesheetApproval,
  WorkMode,
} from '@wfm/shared-types';
import { SignedOfflineQueue } from '../storage/offlineQueue.js';

export class DesktopTimeCoordinator {
  private readonly getClient: () => SupabaseClient;
  private readonly getSessionMeta: () => {
    userId: string;
    deviceId: string | null;
    teamId: string | null;
  } | null;
  private readonly queue: SignedOfflineQueue;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private cachedState: ActiveDesktopState = {
    session: null,
    activeBreak: null,
    activeTaskEntry: null,
    pendingSyncCount: 0,
    isOnline: true,
    todayWorkSeconds: 0,
    todayBreakSeconds: 0,
    todayTargetMinutes: null,
    weeklyWorkSeconds: 0,
    weeklyTargetMinutes: null,
  };

  constructor(params: {
    getClient: () => SupabaseClient;
    getSessionMeta: () => { userId: string; deviceId: string | null; teamId: string | null } | null;
    queue: SignedOfflineQueue;
  }) {
    this.getClient = params.getClient;
    this.getSessionMeta = params.getSessionMeta;
    this.queue = params.queue;
  }

  startBackgroundLoops(): void {
    this.stopBackgroundLoops();
    this.heartbeatTimer = setInterval(() => {
      if (this.cachedState.session) {
        void this.emitEvent('heartbeat', {});
      }
    }, 60_000);
    this.syncTimer = setInterval(() => {
      if (this.queue.getPending().length > 0) {
        void this.syncNow();
      }
    }, 15_000);
  }

  stopBackgroundLoops(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  async handlePowerSignal(eventType: 'screen_locked' | 'screen_unlocked' | 'app_offline' | 'app_online'): Promise<void> {
    if (!this.getSessionMeta()?.deviceId || !this.cachedState.session) return;
    await this.emitEvent(eventType, {});
  }

  async getActiveState(): Promise<ActiveDesktopState> {
    const meta = this.getSessionMeta();
    if (!meta) return this.cachedState;

    try {
      const client = this.getClient();
      const [{ data: openSess }, { data: openTask }] = await Promise.all([
        client
          .from('work_sessions')
          .select('id, work_mode, clock_in_at, status, last_heartbeat_at')
          .eq('employee_id', meta.userId)
          .in('status', ['active', 'on_break'])
          .maybeSingle(),
        client
          .from('task_time_entries')
          .select('id, task_id, started_at, tasks(title)')
          .eq('employee_id', meta.userId)
          .is('ended_at', null)
          .maybeSingle(),
      ]);

      let activeBreak: ActiveDesktopState['activeBreak'] = null;
      if (openSess && openSess.status === 'on_break') {
        const { data: brk } = await client
          .from('breaks')
          .select('id, break_type, started_at')
          .eq('session_id', openSess.id)
          .is('ended_at', null)
          .maybeSingle();
        if (brk) activeBreak = brk;
      }

      const taskRow = openTask as
        | { id: string; task_id: string; started_at: string; tasks?: { title?: string } | null }
        | null;

      this.cachedState = {
        ...this.cachedState,
        session: openSess
          ? {
              id: openSess.id,
              work_mode: openSess.work_mode as WorkMode,
              clock_in_at: openSess.clock_in_at,
              status: openSess.status as 'active' | 'on_break',
              last_heartbeat_at: openSess.last_heartbeat_at,
            }
          : null,
        activeBreak,
        activeTaskEntry: taskRow
          ? {
              id: taskRow.id,
              task_id: taskRow.task_id,
              task_title: taskRow.tasks?.title ?? 'Active Task',
              started_at: taskRow.started_at,
            }
          : null,
        pendingSyncCount: this.queue.getPending().length,
        isOnline: true,
      };
    } catch {
      this.cachedState = {
        ...this.cachedState,
        pendingSyncCount: this.queue.getPending().length,
        isOnline: false,
      };
    }
    return this.cachedState;
  }

  async clockIn(workMode: WorkMode): Promise<ActiveDesktopState> {
    if (this.cachedState.session) {
      return this.cachedState;
    }
    await this.emitEvent('clock_in', { work_mode: workMode });
    return this.getActiveState();
  }

  async clockOut(note?: string): Promise<ActiveDesktopState> {
    if (this.cachedState.activeTaskEntry && (!note || note.trim().length === 0)) {
      throw new Error('Please enter a brief note when clocking out with an active task.');
    }
    await this.emitEvent('clock_out', note ? { note: note.trim() } : {});
    return this.getActiveState();
  }

  async startBreak(breakType: string): Promise<ActiveDesktopState> {
    await this.emitEvent('break_start', { break_type: breakType });
    return this.getActiveState();
  }

  async endBreak(): Promise<ActiveDesktopState> {
    await this.emitEvent('break_end', {});
    return this.getActiveState();
  }

  async startTaskTimer(taskId: string, forceSwitch = false): Promise<ActiveDesktopState> {
    if (
      this.cachedState.activeTaskEntry &&
      this.cachedState.activeTaskEntry.task_id !== taskId &&
      !forceSwitch
    ) {
      throw new Error(
        `TASK_TIMER_CONFLICT:${this.cachedState.activeTaskEntry.task_title}`
      );
    }
    await this.emitEvent('task_start', { task_id: taskId });
    return this.getActiveState();
  }

  async pauseTaskTimer(reason = 'paused'): Promise<ActiveDesktopState> {
    await this.emitEvent('task_pause', { reason });
    return this.getActiveState();
  }

  async stopTaskTimer(markCompleted = false, completionNote?: string): Promise<ActiveDesktopState> {
    const active = this.cachedState.activeTaskEntry;
    await this.emitEvent('task_stop', { reason: markCompleted ? 'completed' : 'stopped' });
    if (markCompleted && active) {
      await this.updateTask({
        task_id: active.task_id,
        status: 'completed',
        completion_note: completionNote ?? null,
      });
    }
    return this.getActiveState();
  }

  async listTasks(): Promise<DesktopTaskSummary[]> {
    const meta = this.getSessionMeta();
    if (!meta) return [];
    const client = this.getClient();
    const { data, error } = await client
      .from('tasks')
      .select('*, projects(name)')
      .eq('employee_id', meta.userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);

    const { data: entries } = await client
      .from('task_time_entries')
      .select('task_id, duration_seconds')
      .eq('employee_id', meta.userId);

    const totals = new Map<string, number>();
    for (const row of entries ?? []) {
      totals.set(row.task_id, (totals.get(row.task_id) ?? 0) + (row.duration_seconds ?? 0));
    }

    return (data ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      project_id: t.project_id,
      project_name: (t.projects as { name?: string } | null)?.name ?? null,
      priority: t.priority as TaskPriority,
      status: t.status as TaskStatus,
      source: t.source,
      estimate_minutes: t.estimate_minutes,
      due_at: t.due_at,
      blocked_reason: t.blocked_reason,
      completion_note: t.completion_note,
      tracked_seconds: totals.get(t.id) ?? 0,
    }));
  }

  async createTask(input: {
    title: string;
    description?: string | null | undefined;
    project_id?: string | null | undefined;
    priority: TaskPriority;
    estimate_minutes?: number | null | undefined;
    due_at?: string | null | undefined;
  }): Promise<DesktopTaskSummary> {
    const meta = this.getSessionMeta();
    if (!meta) throw new Error('Not authenticated');
    const client = this.getClient();
    const { data, error } = await client
      .from('tasks')
      .insert({
        title: input.title,
        description: input.description ?? null,
        project_id: input.project_id ?? null,
        priority: input.priority,
        estimate_minutes: input.estimate_minutes ?? null,
        due_at: input.due_at ?? null,
        employee_id: meta.userId,
        created_by: meta.userId,
        assigned_by: null,
        source: 'employee_created',
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      project_name: null,
      tracked_seconds: 0,
    } as DesktopTaskSummary;
  }

  async updateTask(input: {
    task_id: string;
    title?: string | undefined;
    description?: string | null | undefined;
    priority?: TaskPriority | undefined;
    status?: TaskStatus | undefined;
    blocked_reason?: string | null | undefined;
    completion_note?: string | null | undefined;
  }): Promise<DesktopTaskSummary> {
    const client = this.getClient();
    const patch: Record<string, unknown> = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.description !== undefined) patch.description = input.description;
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.status !== undefined) {
      patch.status = input.status;
      if (input.status === 'completed') {
        patch.completed_at = new Date().toISOString();
      }
    }
    if (input.blocked_reason !== undefined) patch.blocked_reason = input.blocked_reason;
    if (input.completion_note !== undefined) patch.completion_note = input.completion_note;

    const { data, error } = await client
      .from('tasks')
      .update(patch)
      .eq('id', input.task_id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      project_name: null,
      tracked_seconds: 0,
    } as DesktopTaskSummary;
  }

  async getDailyTimeline(dateIso?: string): Promise<DesktopTimelineItem[]> {
    const meta = this.getSessionMeta();
    if (!meta) return [];
    const targetDay = (dateIso ?? new Date().toISOString()).slice(0, 10);
    const localPending = this.queue
      .getPending()
      .filter((e) => e.occurred_at_client.startsWith(targetDay))
      .map<DesktopTimelineItem>((e) => ({
        id: e.idempotency_key,
        event_type: e.event_type,
        occurred_at_client: e.occurred_at_client,
        received_at_server: null,
        synced: false,
        label: e.event_type.replace(/_/g, ' '),
        details: JSON.stringify(e.metadata),
      }));

    try {
      const client = this.getClient();
      const { data } = await client
        .from('time_events')
        .select('id, event_type, occurred_at_client, received_at_server, metadata')
        .eq('employee_id', meta.userId)
        .gte('received_at_server', `${targetDay}T00:00:00Z`)
        .lte('received_at_server', `${targetDay}T23:59:59Z`)
        .order('received_at_server', { ascending: false });

      const remoteItems: DesktopTimelineItem[] = (data ?? []).map((row) => ({
        id: row.id,
        event_type: row.event_type,
        occurred_at_client: row.occurred_at_client,
        received_at_server: row.received_at_server,
        synced: true,
        label: String(row.event_type).replace(/_/g, ' '),
        details: Object.keys((row.metadata as Record<string, unknown>) ?? {}).length
          ? JSON.stringify(row.metadata)
          : null,
      }));

      return [...localPending, ...remoteItems];
    } catch {
      return localPending;
    }
  }

  async syncNow(): Promise<{ syncedCount: number; pendingCount: number }> {
    const pending = this.queue.getPending();
    if (pending.length === 0) {
      return { syncedCount: 0, pendingCount: 0 };
    }
    const client = this.getClient();
    const { data, error } = await client.functions.invoke<SyncEventsResponse>('sync-events', {
      body: {
        events: pending.slice(0, 50).map((e) => ({
          idempotency_key: e.idempotency_key,
          event_type: e.event_type,
          occurred_at_client: e.occurred_at_client,
          device_id: e.device_id,
          session_id: e.session_id,
          metadata: e.metadata,
        })),
      },
    });
    if (error || !data) {
      this.cachedState.isOnline = false;
      this.cachedState.pendingSyncCount = this.queue.getPending().length;
      return { syncedCount: 0, pendingCount: this.cachedState.pendingSyncCount };
    }
    this.queue.markSynced(data.receipts);
    this.cachedState.isOnline = true;
    const remaining = this.queue.getPending().length;
    this.cachedState.pendingSyncCount = remaining;
    return { syncedCount: data.receipts.length, pendingCount: remaining };
  }

  async emitCustomEvent(
    eventType: EventType,
    metadata: Record<string, unknown>
  ): Promise<void> {
    return this.emitEvent(eventType, metadata);
  }

  async listMyTimesheets(): Promise<TimesheetApproval[]> {
    const meta = this.getSessionMeta();
    if (!meta) return [];
    const client = this.getClient();
    const { data, error } = await client
      .from('timesheet_approvals')
      .select('*')
      .eq('employee_id', meta.userId)
      .order('period_start', { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return (data ?? []) as TimesheetApproval[];
  }

  async submitTimesheet(periodStart: string, periodEnd: string): Promise<TimesheetApproval> {
    const client = this.getClient();
    const { data, error } = await client.functions.invoke<{ timesheet: TimesheetApproval }>(
      'reconcile-timesheet',
      { body: { action: 'submit', period_start: periodStart, period_end: periodEnd } }
    );
    if (error || !data) throw new Error(error?.message ?? 'Failed to submit timesheet');
    return data.timesheet;
  }

  async listMyCorrectionRequests(): Promise<CorrectionRequest[]> {
    const meta = this.getSessionMeta();
    if (!meta) return [];
    const client = this.getClient();
    const { data, error } = await client
      .from('correction_requests')
      .select('*')
      .eq('employee_id', meta.userId)
      .order('created_at', { ascending: false })
      .limit(25);
    if (error) throw new Error(error.message);
    return (data ?? []) as CorrectionRequest[];
  }

  async submitCorrectionRequest(input: {
    session_id?: string | null | undefined;
    timesheet_id?: string | null | undefined;
    request_type: CorrectionRequestType;
    requested_payload: Record<string, unknown>;
    reason: string;
  }): Promise<CorrectionRequest> {
    const meta = this.getSessionMeta();
    if (!meta) throw new Error('Not authenticated');
    const client = this.getClient();
    const { data, error } = await client
      .from('correction_requests')
      .insert({
        employee_id: meta.userId,
        session_id: input.session_id ?? null,
        timesheet_id: input.timesheet_id ?? null,
        request_type: input.request_type,
        requested_payload: input.requested_payload,
        reason: input.reason,
        status: 'pending',
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as CorrectionRequest;
  }

  private async emitEvent(
    eventType: EventType,
    metadata: Record<string, unknown>
  ): Promise<void> {
    const meta = this.getSessionMeta();
    if (!meta || !meta.deviceId) {
      throw new Error('Cannot record time event without registered device.');
    }
    this.queue.enqueue({
      idempotency_key: randomUUID(),
      event_type: eventType,
      occurred_at_client: new Date().toISOString(),
      device_id: meta.deviceId,
      session_id: this.cachedState.session?.id ?? null,
      metadata,
    });
    await this.syncNow();
  }
}
