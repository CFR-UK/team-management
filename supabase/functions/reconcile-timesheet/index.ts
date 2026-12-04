import { reconcileEmployeePeriodTotals } from '../../../packages/time-engine/src/reports.ts';
import { ReconcileTimesheetActionSchema } from '../../../packages/validation/src/index.ts';
import {
  createServiceClient,
  requireAuthenticatedCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeTimesheetAction } from './policy.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const adminClient = createServiceClient();
    const caller = await requireAuthenticatedCaller(req, adminClient);

    const parsed = ReconcileTimesheetActionSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    const input = parsed.data;
    const { data: grant } = await adminClient
      .from('admin_grants')
      .select('scope_type, team_id, can_approve_timesheets')
      .eq('user_id', caller.userId)
      .is('revoked_at', null)
      .maybeSingle();

    if (input.action === 'submit') {
      const [{ data: org }, { data: targetProfile }, { data: sessions }, { data: breaks }, { data: events }, { data: taskEntries }, { data: assignments }, { data: templates }, { data: holidays }] =
        await Promise.all([
          adminClient.from('organizations').select('timezone').limit(1).single(),
          adminClient.from('profiles').select('team_id').eq('id', caller.userId).single(),
          adminClient
            .from('work_sessions')
            .select('*')
            .eq('employee_id', caller.userId)
            .gte('clock_in_at', `${input.period_start}T00:00:00Z`)
            .lte('clock_in_at', `${input.period_end}T23:59:59Z`),
          adminClient
            .from('breaks')
            .select('*')
            .eq('employee_id', caller.userId)
            .gte('started_at', `${input.period_start}T00:00:00Z`)
            .lte('started_at', `${input.period_end}T23:59:59Z`),
          adminClient
            .from('time_events')
            .select('*')
            .eq('employee_id', caller.userId)
            .gte('received_at_server', `${input.period_start}T00:00:00Z`)
            .lte('received_at_server', `${input.period_end}T23:59:59Z`),
          adminClient
            .from('task_time_entries')
            .select('*')
            .eq('employee_id', caller.userId)
            .gte('started_at', `${input.period_start}T00:00:00Z`)
            .lte('started_at', `${input.period_end}T23:59:59Z`),
          adminClient.from('employee_schedule_assignments').select('*').eq('employee_id', caller.userId),
          adminClient.from('work_schedule_templates').select('*'),
          adminClient.from('holidays_and_non_working_days').select('*'),
        ]);

      const totals = reconcileEmployeePeriodTotals({
        periodStart: input.period_start,
        periodEnd: input.period_end,
        employeeTeamId: targetProfile?.team_id ?? null,
        sessions: sessions ?? [],
        breaks: breaks ?? [],
        taskEntries: taskEntries ?? [],
        events: events ?? [],
        assignments: assignments ?? [],
        templates: templates ?? [],
        holidays: holidays ?? [],
      });

      const { data: upserted, error: upsErr } = await adminClient
        .from('timesheet_approvals')
        .upsert(
          {
            employee_id: caller.userId,
            period_start: input.period_start,
            period_end: input.period_end,
            timezone: org?.timezone ?? 'Asia/Karachi',
            recorded_work_seconds: totals.recordedWorkSeconds,
            recorded_break_seconds: totals.recordedBreakSeconds,
            target_work_seconds: totals.targetWorkSeconds,
            submitted_at: new Date().toISOString(),
            status: 'submitted',
          },
          { onConflict: 'employee_id,period_start,period_end' }
        )
        .select('*')
        .single();

      if (upsErr) return jsonResponse({ error: upsErr.message }, 400);

      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'timesheet_submitted',
        target_type: 'timesheet_approvals',
        target_id: upserted.id,
        details: { period_start: input.period_start, period_end: input.period_end },
      });

      return jsonResponse({ timesheet: upserted }, 200);
    }

    if (input.action === 'approve' || input.action === 'reject') {
      const { data: ts } = await adminClient
        .from('timesheet_approvals')
        .select('*')
        .eq('id', input.timesheet_id)
        .single();
      if (!ts) return jsonResponse({ error: 'Timesheet not found' }, 404);

      const { data: targetProfile } = await adminClient
        .from('profiles')
        .select('id, team_id, teams!profiles_team_id_fkey(lead_user_id)')
        .eq('id', ts.employee_id)
        .single();
      const teamInfo = (targetProfile?.teams as { lead_user_id?: string | null } | null) ?? null;

      const authz = authorizeTimesheetAction({
        callerId: caller.userId,
        callerRole: caller.role,
        targetEmployeeId: ts.employee_id,
        targetEmployeeTeamId: targetProfile?.team_id ?? null,
        callerTeamId: caller.teamId,
        targetTeamLeadId: teamInfo?.lead_user_id ?? null,
        action: input.action,
        grant,
      });
      if (!authz.allowed) return jsonResponse({ error: authz.reason }, 403);

      const nextStatus = input.action === 'approve' ? 'approved' : 'rejected';
      const { data: updated, error: updErr } = await adminClient
        .from('timesheet_approvals')
        .update({
          status: nextStatus,
          reviewed_by: caller.userId,
          reviewed_at: new Date().toISOString(),
          review_note: input.review_note ?? null,
        })
        .eq('id', ts.id)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      if (nextStatus === 'approved') {
        await adminClient
          .from('task_time_entries')
          .update({ is_locked: true })
          .eq('employee_id', ts.employee_id)
          .gte('started_at', `${ts.period_start}T00:00:00Z`)
          .lte('started_at', `${ts.period_end}T23:59:59Z`);
      }

      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: `timesheet_${nextStatus}`,
        target_type: 'timesheet_approvals',
        target_id: ts.id,
        details: { employee_id: ts.employee_id, review_note: input.review_note ?? null },
      });

      await adminClient.from('notifications').insert({
        recipient_user_id: ts.employee_id,
        notification_type: `timesheet_${nextStatus}`,
        title: `Timesheet ${nextStatus}`,
        body: `Your timesheet (${ts.period_start} to ${ts.period_end}) was ${nextStatus}.`,
        metadata: { timesheet_id: ts.id },
      });

      return jsonResponse({ timesheet: updated }, 200);
    }

    // approve_correction / reject_correction
    const { data: corr } = await adminClient
      .from('correction_requests')
      .select('*')
      .eq('id', input.correction_id)
      .single();
    if (!corr) return jsonResponse({ error: 'Correction request not found' }, 404);

    const { data: targetProfile } = await adminClient
      .from('profiles')
      .select('id, team_id, teams!profiles_team_id_fkey(lead_user_id)')
      .eq('id', corr.employee_id)
      .single();
    const teamInfo = (targetProfile?.teams as { lead_user_id?: string | null } | null) ?? null;

    const authz = authorizeTimesheetAction({
      callerId: caller.userId,
      callerRole: caller.role,
      targetEmployeeId: corr.employee_id,
      targetEmployeeTeamId: targetProfile?.team_id ?? null,
      callerTeamId: caller.teamId,
      targetTeamLeadId: teamInfo?.lead_user_id ?? null,
      action: input.action,
      grant,
    });
    if (!authz.allowed) return jsonResponse({ error: authz.reason }, 403);

    if (input.action === 'reject_correction') {
      const { data: rejected, error: rejErr } = await adminClient
        .from('correction_requests')
        .update({
          status: 'rejected',
          reviewed_by: caller.userId,
          reviewed_at: new Date().toISOString(),
          review_note: input.review_note,
        })
        .eq('id', corr.id)
        .select('*')
        .single();
      if (rejErr) return jsonResponse({ error: rejErr.message }, 400);

      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'correction_rejected',
        target_type: 'correction_requests',
        target_id: corr.id,
        details: { review_note: input.review_note },
      });
      return jsonResponse({ correction: rejected }, 200);
    }

    // approve_correction -> append immutable admin_adjustment event; never overwrite original ledger events
    const { data: dev } = await adminClient
      .from('devices')
      .select('id')
      .eq('employee_id', corr.employee_id)
      .limit(1)
      .single();

    if (!dev) {
      return jsonResponse({ error: 'No device found for employee adjustment event' }, 400);
    }

    const nowIso = new Date().toISOString();
    const { data: adjEvent, error: adjErr } = await adminClient
      .from('time_events')
      .insert({
        employee_id: corr.employee_id,
        session_id: corr.session_id,
        device_id: dev.id,
        event_type: 'admin_adjustment',
        occurred_at_client: nowIso,
        received_at_server: nowIso,
        idempotency_key: crypto.randomUUID(),
        metadata: {
          correction_request_id: corr.id,
          delta_seconds: input.adjustment_delta_seconds,
          approved_by: caller.userId,
          note: input.review_note,
        },
      })
      .select('id')
      .single();

    if (adjErr) return jsonResponse({ error: adjErr.message }, 400);

    if (corr.session_id && input.resolved_clock_out_at) {
      await adminClient
        .from('work_sessions')
        .update({ clock_out_at: input.resolved_clock_out_at, status: 'closed' })
        .eq('id', corr.session_id);
    }

    const { data: approved, error: appErr } = await adminClient
      .from('correction_requests')
      .update({
        status: 'approved',
        reviewed_by: caller.userId,
        reviewed_at: nowIso,
        review_note: input.review_note,
        resulting_event_id: adjEvent.id,
      })
      .eq('id', corr.id)
      .select('*')
      .single();

    if (appErr) return jsonResponse({ error: appErr.message }, 400);

    await writeAuditLog(adminClient, {
      actor_user_id: caller.userId,
      action: 'correction_approved_admin_adjustment',
      target_type: 'correction_requests',
      target_id: corr.id,
      details: {
        resulting_event_id: adjEvent.id,
        delta_seconds: input.adjustment_delta_seconds,
        review_note: input.review_note,
      },
    });

    return jsonResponse({ correction: approved, resulting_event_id: adjEvent.id }, 200);
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
