import { SyncEventsRequestSchema } from '../../../packages/validation/src/index.ts';
import { createServiceClient, requireAuthenticatedCaller } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { processSyncBatch, type SyncStateStore } from './processor.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const adminClient = createServiceClient();
    const caller = await requireAuthenticatedCaller(req, adminClient);

    const parsed = SyncEventsRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    // Verify all devices in batch belong to caller and are not revoked
    const deviceIds = [...new Set(parsed.data.events.map((e) => e.device_id))];
    const { data: ownedDevices } = await adminClient
      .from('devices')
      .select('id, status')
      .eq('employee_id', caller.userId)
      .in('id', deviceIds);

    if (!ownedDevices || ownedDevices.length !== deviceIds.length) {
      return jsonResponse({ error: 'Forbidden: unknown or unauthorized device_id' }, 403);
    }
    if (ownedDevices.some((d) => d.status === 'revoked')) {
      return jsonResponse({ error: 'Device has been revoked' }, 403);
    }

    const store: SyncStateStore = {
      async findEventByIdempotency(employeeId, key) {
        const { data } = await adminClient
          .from('time_events')
          .select('id, session_id, received_at_server, anomaly_flags')
          .eq('employee_id', employeeId)
          .eq('idempotency_key', key)
          .maybeSingle();
        return data;
      },
      async getOpenSession(employeeId) {
        const { data } = await adminClient
          .from('work_sessions')
          .select('*')
          .eq('employee_id', employeeId)
          .in('status', ['active', 'on_break'])
          .maybeSingle();
        return data;
      },
      async createSession(input) {
        const { data, error } = await adminClient
          .from('work_sessions')
          .insert({ ...input, status: 'active', last_heartbeat_at: input.clock_in_at })
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return data;
      },
      async updateSession(sessionId, patch) {
        const { data, error } = await adminClient
          .from('work_sessions')
          .update(patch)
          .eq('id', sessionId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return data;
      },
      async getOpenBreak(sessionId) {
        const { data } = await adminClient
          .from('breaks')
          .select('*')
          .eq('session_id', sessionId)
          .is('ended_at', null)
          .maybeSingle();
        return data;
      },
      async createBreak(input) {
        const { data, error } = await adminClient
          .from('breaks')
          .insert(input)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return data;
      },
      async closeBreak(breakId, endedAt, durationSeconds) {
        const { error } = await adminClient
          .from('breaks')
          .update({ ended_at: endedAt, duration_seconds: durationSeconds })
          .eq('id', breakId);
        if (error) throw new Error(error.message);
      },
      async getOpenTaskEntry(employeeId) {
        const { data } = await adminClient
          .from('task_time_entries')
          .select('*')
          .eq('employee_id', employeeId)
          .is('ended_at', null)
          .maybeSingle();
        return data;
      },
      async createTaskEntry(input) {
        const { data, error } = await adminClient
          .from('task_time_entries')
          .insert(input)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return data;
      },
      async closeTaskEntry(entryId, endedAt, durationSeconds, reason) {
        const { error } = await adminClient
          .from('task_time_entries')
          .update({ ended_at: endedAt, duration_seconds: durationSeconds, stop_reason: reason })
          .eq('id', entryId);
        if (error) throw new Error(error.message);
      },
      async insertTimeEvent(input) {
        const { data, error } = await adminClient
          .from('time_events')
          .insert(input)
          .select('id')
          .single();
        if (error) throw new Error(error.message);
        return data;
      },
    };

    const result = await processSyncBatch({
      employeeId: caller.userId,
      events: parsed.data.events,
      store,
    });

    return jsonResponse({
      receipts: result.receipts,
      open_session: result.openSession,
      active_break: result.activeBreak,
      active_task_entry: result.activeTaskEntry,
    });
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
