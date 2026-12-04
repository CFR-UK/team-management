import { createServiceClient, writeAuditLog } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const adminClient = createServiceClient();
    const nowIso = new Date().toISOString();

    const { data: expired, error: queryErr } = await adminClient
      .from('evidence')
      .select('id, storage_bucket, storage_path, evidence_type')
      .lte('delete_after', nowIso)
      .is('deleted_at', null)
      .limit(200);

    if (queryErr) {
      return jsonResponse({ error: queryErr.message }, 500);
    }

    let purgedCount = 0;
    for (const row of expired ?? []) {
      if (row.storage_path) {
        const { error: rmErr } = await adminClient.storage
          .from(row.storage_bucket)
          .remove([row.storage_path]);
        if (rmErr) {
          continue;
        }
      }
      const { error: updErr } = await adminClient
        .from('evidence')
        .update({ deleted_at: nowIso })
        .eq('id', row.id);
      if (!updErr) {
        purgedCount += 1;
      }
    }

    await writeAuditLog(adminClient, {
      actor_user_id: null,
      action: 'evidence_retention_cleanup',
      target_type: 'evidence',
      target_id: null,
      details: { scanned: expired?.length ?? 0, purged: purgedCount, run_at: nowIso },
    });

    return jsonResponse({ scanned: expired?.length ?? 0, purged: purgedCount });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
