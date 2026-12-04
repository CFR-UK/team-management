import { RequestUploadUrlSchema } from '../../../packages/validation/src/index.ts';
import { createServiceClient, requireAuthenticatedCaller } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeEvidenceUploadRequest, computeDeleteAfterIso } from './policy.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const adminClient = createServiceClient();
    const caller = await requireAuthenticatedCaller(req, adminClient);

    const parsed = RequestUploadUrlSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }
    const input = parsed.data;
    const nowIso = new Date().toISOString();

    const [{ data: session }, { data: policy }, { data: consents }] = await Promise.all([
      adminClient
        .from('work_sessions')
        .select('id, employee_id, status')
        .eq('id', input.session_id)
        .maybeSingle(),
      adminClient
        .from('monitoring_policy_versions')
        .select('*')
        .eq('id', input.policy_version_id)
        .maybeSingle(),
      adminClient
        .from('consent_records')
        .select('consent_type, status')
        .eq('employee_id', caller.userId)
        .eq('policy_version_id', input.policy_version_id)
        .order('created_at', { ascending: false }),
    ]);

    const noticeAccepted = (consents ?? []).some(
      (c) => c.consent_type === 'monitoring_notice' && c.status === 'accepted'
    );
    const webcamAccepted = (consents ?? []).some(
      (c) => c.consent_type === 'webcam_verification' && c.status === 'accepted'
    );

    const authz = authorizeEvidenceUploadRequest({
      sessionStatus: session?.status ?? null,
      sessionEmployeeId: session?.employee_id ?? null,
      callerId: caller.userId,
      evidenceType: input.evidence_type,
      policyEnabledForType:
        input.evidence_type === 'screenshot'
          ? Boolean(policy?.screenshot_enabled)
          : Boolean(policy?.webcam_enabled),
      policyEffectiveFromIso: policy?.effective_from ?? '9999-12-31T00:00:00Z',
      nowIso,
      noticeAccepted,
      webcamConsentAccepted: webcamAccepted,
    });

    if (!authz.allowed || !policy) {
      return jsonResponse({ error: authz.reason ?? 'Policy not found' }, 403);
    }

    const bucket =
      input.evidence_type === 'screenshot' ? 'evidence-screenshots' : 'evidence-webcam';
    const retentionDays =
      input.evidence_type === 'screenshot'
        ? policy.screenshot_retention_days
        : policy.webcam_retention_days;
    const ext = input.mime_type === 'image/webp' ? 'webp' : 'jpg';
    const evidenceId = crypto.randomUUID();
    const storagePath = `${caller.userId}/${input.session_id}/${evidenceId}.${ext}`;

    const { error: insErr } = await adminClient.from('evidence').insert({
      id: evidenceId,
      employee_id: caller.userId,
      session_id: input.session_id,
      device_id: input.device_id,
      evidence_type: input.evidence_type,
      storage_bucket: bucket,
      storage_path: storagePath,
      mime_type: input.mime_type,
      captured_at: input.captured_at,
      upload_status: 'pending',
      policy_version_id: input.policy_version_id,
      review_status: 'pending',
      delete_after: computeDeleteAfterIso(input.captured_at, retentionDays),
    });

    if (insErr) {
      return jsonResponse({ error: insErr.message }, 400);
    }

    const { data: signed, error: signErr } = await adminClient.storage
      .from(bucket)
      .createSignedUploadUrl(storagePath);

    if (signErr || !signed) {
      await adminClient
        .from('evidence')
        .update({ upload_status: 'failed', failure_reason: 'signed_upload_url_error' })
        .eq('id', evidenceId);
      return jsonResponse({ error: signErr?.message ?? 'Failed to issue upload URL' }, 500);
    }

    return jsonResponse({
      evidence_id: evidenceId,
      storage_bucket: bucket,
      storage_path: storagePath,
      signed_upload_url: signed.signedUrl,
      token: signed.token,
    });
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
