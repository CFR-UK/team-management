import { SubmitVerificationReviewSchema } from '../../../packages/validation/src/index.ts';
import {
  createServiceClient,
  requireAuthenticatedCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeVerificationReviewAction } from './policy.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const adminClient = createServiceClient();
    const caller = await requireAuthenticatedCaller(req, adminClient);

    const parsed = SubmitVerificationReviewSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    const input = parsed.data;
    const { data: ev, error: evErr } = await adminClient
      .from('evidence')
      .select('id, employee_id, evidence_type')
      .eq('id', input.evidence_id)
      .single();

    if (evErr || !ev) {
      return jsonResponse({ error: 'Evidence record not found' }, 404);
    }

    const [{ data: targetProfile }, { data: grant }] = await Promise.all([
      adminClient
        .from('profiles')
        .select('id, team_id, teams!profiles_team_id_fkey(lead_user_id)')
        .eq('id', ev.employee_id)
        .single(),
      adminClient
        .from('admin_grants')
        .select('scope_type, team_id, can_view_screenshots, can_view_webcam')
        .eq('user_id', caller.userId)
        .is('revoked_at', null)
        .maybeSingle(),
    ]);

    const teamInfo = (targetProfile?.teams as { lead_user_id?: string | null } | null) ?? null;
    const authz = authorizeVerificationReviewAction({
      callerId: caller.userId,
      callerRole: caller.role,
      targetEmployeeId: ev.employee_id,
      targetEmployeeTeamId: targetProfile?.team_id ?? null,
      targetTeamLeadId: teamInfo?.lead_user_id ?? null,
      evidenceType: ev.evidence_type,
      requestedStatus: input.status,
      grant,
    });

    if (!authz.allowed) {
      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'verification_review_denied',
        target_type: 'evidence',
        target_id: ev.id,
        details: { reason: authz.reason, requested_status: input.status },
      });
      return jsonResponse({ error: authz.reason }, 403);
    }

    const { data: review, error: insErr } = await adminClient
      .from('verification_reviews')
      .insert({
        evidence_id: ev.id,
        reviewer_id: caller.userId,
        status: input.status,
        reason: input.reason ?? null,
      })
      .select('*')
      .single();

    if (insErr) {
      return jsonResponse({ error: insErr.message }, 400);
    }

    await writeAuditLog(adminClient, {
      actor_user_id: caller.userId,
      action:
        input.status === 'employee_disputed'
          ? 'verification_disputed_by_employee'
          : 'verification_reviewed',
      target_type: 'evidence',
      target_id: ev.id,
      details: { status: input.status, reason: input.reason ?? null },
    });

    return jsonResponse({ review }, 201);
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
