import {
  buildMvpReportRows,
  serializeReportCsv,
} from '../../../packages/time-engine/src/reports.ts';
import { ExportReportRequestSchema } from '../../../packages/validation/src/index.ts';
import {
  createServiceClient,
  requireAuthenticatedCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const adminClient = createServiceClient();
    const caller = await requireAuthenticatedCaller(req, adminClient);

    if (caller.role === 'employee') {
      return jsonResponse({ error: 'Forbidden: employees cannot export org reports' }, 403);
    }

    if (caller.role !== 'super_admin') {
      const { data: grant } = await adminClient
        .from('admin_grants')
        .select('can_export_reports')
        .eq('user_id', caller.userId)
        .is('revoked_at', null)
        .maybeSingle();
      if (grant && !grant.can_export_reports) {
        return jsonResponse({ error: 'Forbidden: missing export grant' }, 403);
      }
    }

    const parsed = ExportReportRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }
    const input = parsed.data;

    let profQuery = adminClient.from('profiles').select('*').order('full_name');
    if (input.team_id) profQuery = profQuery.eq('team_id', input.team_id);
    if (caller.role === 'team_lead' && caller.teamId) {
      profQuery = profQuery.eq('team_id', caller.teamId);
    }

    const { data: profiles } = await profQuery;
    const empIds = (profiles ?? []).map((p) => p.id);

    const [
      { data: sessions },
      { data: breaks },
      { data: events },
      { data: tasks },
      { data: projects },
      { data: taskEntries },
      { data: evidence },
      { data: timesheets },
      { data: assignments },
      { data: templates },
      { data: holidays },
    ] = await Promise.all([
      adminClient
        .from('work_sessions')
        .select('*')
        .in('employee_id', empIds)
        .gte('clock_in_at', `${input.period_start}T00:00:00Z`)
        .lte('clock_in_at', `${input.period_end}T23:59:59Z`),
      adminClient
        .from('breaks')
        .select('*')
        .in('employee_id', empIds)
        .gte('started_at', `${input.period_start}T00:00:00Z`)
        .lte('started_at', `${input.period_end}T23:59:59Z`),
      adminClient
        .from('time_events')
        .select('*')
        .in('employee_id', empIds)
        .gte('received_at_server', `${input.period_start}T00:00:00Z`)
        .lte('received_at_server', `${input.period_end}T23:59:59Z`),
      adminClient.from('tasks').select('*').in('employee_id', empIds),
      adminClient.from('projects').select('*'),
      adminClient.from('task_time_entries').select('*').in('employee_id', empIds),
      adminClient
        .from('evidence')
        .select('*')
        .in('employee_id', empIds)
        .gte('captured_at', `${input.period_start}T00:00:00Z`)
        .lte('captured_at', `${input.period_end}T23:59:59Z`),
      adminClient
        .from('timesheet_approvals')
        .select('*')
        .in('employee_id', empIds)
        .gte('period_start', input.period_start)
        .lte('period_end', input.period_end),
      adminClient.from('employee_schedule_assignments').select('*').in('employee_id', empIds),
      adminClient.from('work_schedule_templates').select('*'),
      adminClient.from('holidays_and_non_working_days').select('*'),
    ]);

    const rows = buildMvpReportRows(input.report_type, {
      periodStart: input.period_start,
      periodEnd: input.period_end,
      timezone: input.timezone,
      profiles: profiles ?? [],
      sessions: sessions ?? [],
      breaks: breaks ?? [],
      events: events ?? [],
      tasks: tasks ?? [],
      projects: projects ?? [],
      taskEntries: taskEntries ?? [],
      evidence: evidence ?? [],
      timesheets: timesheets ?? [],
      assignments: assignments ?? [],
      templates: templates ?? [],
      holidays: holidays ?? [],
    });

    const csv = serializeReportCsv({
      reportType: input.report_type,
      timezone: input.timezone,
      periodStart: input.period_start,
      periodEnd: input.period_end,
      rows,
    });

    await writeAuditLog(adminClient, {
      actor_user_id: caller.userId,
      action: 'report_exported_csv',
      target_type: 'reports',
      target_id: null,
      details: {
        report_type: input.report_type,
        period_start: input.period_start,
        period_end: input.period_end,
        timezone: input.timezone,
        row_count: rows.length,
      },
    });

    return jsonResponse({ csv, row_count: rows.length, rows }, 200);
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
