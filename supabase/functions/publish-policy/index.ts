import { PublishPolicySchema } from '../../../packages/validation/src/index.ts';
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

    if (caller.role !== 'super_admin') {
      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'policy_publish_denied',
        target_type: 'monitoring_policy_versions',
        target_id: null,
        details: { caller_role: caller.role },
      });
      return jsonResponse({ error: 'Only Super Admin can publish monitoring policies.' }, 403);
    }

    const parsed = PublishPolicySchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    const input = parsed.data;

    const { data: latest } = await adminClient
      .from('monitoring_policy_versions')
      .select('*')
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVersion = (latest?.version ?? 0) + 1;

    if (latest && !latest.superseded_at) {
      await adminClient
        .from('monitoring_policy_versions')
        .update({ superseded_at: input.effective_from })
        .eq('id', latest.id);
    }

    const { data: created, error: insErr } = await adminClient
      .from('monitoring_policy_versions')
      .insert({
        ...input,
        version: nextVersion,
        capture_during_breaks: false,
        capture_outside_active_session: false,
        created_by: caller.userId,
      })
      .select('*')
      .single();

    if (insErr) {
      return jsonResponse({ error: insErr.message }, 400);
    }

    await writeAuditLog(adminClient, {
      actor_user_id: caller.userId,
      action: 'policy_published',
      target_type: 'monitoring_policy_versions',
      target_id: created.id,
      details: {
        old_version: latest?.version ?? null,
        new_version: created.version,
        effective_from: created.effective_from,
        screenshot_enabled: created.screenshot_enabled,
        screenshot_mode: created.screenshot_mode,
      },
    });

    return jsonResponse({ policy: created }, 201);
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
