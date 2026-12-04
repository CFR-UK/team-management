import { GetEvidenceViewUrlSchema } from '../../../packages/validation/src/index.ts';
import {
  createServiceClient,
  requireAuthenticatedCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeEvidenceView } from './policy.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const adminClient = createServiceClient();
    const caller = await requireAuthenticatedCaller(req, adminClient);

    const parsed = GetEvidenceViewUrlSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    const input = parsed.data;
    const { data: ev, error: evErr } = await adminClient
      .from('evidence')
      .select('*')
      .eq('id', input.evidence_id)
      .single();

    if (evErr || !ev || ev.deleted_at || !ev.storage_path) {
      return jsonResponse({ error: 'Evidence not found or expired' }, 404);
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
    const authz = authorizeEvidenceView({
      callerId: caller.userId,
      callerRole: caller.role,
      targetEmployeeId: ev.employee_id,
      targetEmployeeTeamId: targetProfile?.team_id ?? null,
      targetTeamLeadId: teamInfo?.lead_user_id ?? null,
      evidenceType: ev.evidence_type,
      grant,
    });

    if (!authz.allowed) {
      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'evidence_access_denied',
        target_type: 'evidence',
        target_id: ev.id,
        details: { reason: authz.reason, evidence_type: ev.evidence_type },
      });
      return jsonResponse({ error: authz.reason }, 403);
    }

    const { data: signed, error: signErr } = await adminClient.storage
      .from(ev.storage_bucket)
      .createSignedUrl(ev.storage_path, 60);

    if (signErr || !signed) {
      return jsonResponse({ error: signErr?.message ?? 'Failed to sign evidence URL' }, 500);
    }

    await writeAuditLog(adminClient, {
      actor_user_id: caller.userId,
      action: input.action === 'download' ? 'evidence_downloaded' : 'evidence_viewed',
      target_type: 'evidence',
      target_id: ev.id,
      details: {
        employee_id: ev.employee_id,
        evidence_type: ev.evidence_type,
        ttl_seconds: 60,
      },
    });

    return jsonResponse({
      signed_url: signed.signedUrl,
      expires_in_seconds: 60,
    });
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
