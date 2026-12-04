import { RegisterDeviceSchema } from '../../../packages/validation/src/index.ts';
import {
  createServiceClient,
  requireAuthenticatedCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { evaluateDeviceGate } from './policy.ts';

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

    const parsed = RegisterDeviceSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    const input = parsed.data;
    const { data: org } = await adminClient
      .from('organizations')
      .select('timezone, min_supported_desktop_version')
      .limit(1)
      .single();

    const minSupported = org?.min_supported_desktop_version ?? '0.1.0';
    const timezone = org?.timezone ?? 'Asia/Karachi';

    const { data: existing } = await adminClient
      .from('devices')
      .select('*')
      .eq('employee_id', caller.userId)
      .eq('device_fingerprint_hash', input.device_fingerprint_hash)
      .maybeSingle();

    let device = existing;
    if (!existing) {
      const { data: inserted, error: insErr } = await adminClient
        .from('devices')
        .insert({
          employee_id: caller.userId,
          device_fingerprint_hash: input.device_fingerprint_hash,
          device_name: input.device_name,
          platform: input.platform,
          os_version: input.os_version,
          app_version: input.app_version,
          status: 'active',
        })
        .select('*')
        .single();

      if (insErr) {
        return jsonResponse({ error: insErr.message }, 400);
      }
      device = inserted;

      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'device_registered',
        target_type: 'devices',
        target_id: device.id,
        details: { device_name: device.device_name, app_version: device.app_version },
      });
    } else {
      const { data: updated, error: updErr } = await adminClient
        .from('devices')
        .update({
          device_name: input.device_name,
          os_version: input.os_version,
          app_version: input.app_version,
          last_seen_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select('*')
        .single();

      if (updErr) {
        return jsonResponse({ error: updErr.message }, 400);
      }
      device = updated;
    }

    const gate = evaluateDeviceGate({
      accountActive: caller.isActive,
      deviceStatus: device.status,
      appVersion: input.app_version,
      minSupportedVersion: minSupported,
    });

    return jsonResponse({
      device_id: device.id,
      status: device.status,
      update_required: gate.updateRequired,
      min_supported_desktop_version: minSupported,
      organization_timezone: timezone,
      account_active: caller.isActive,
    });
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
