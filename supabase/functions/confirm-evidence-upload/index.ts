import { ConfirmEvidenceUploadSchema } from '../../../packages/validation/src/index.ts';
import { createServiceClient, requireAuthenticatedCaller } from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const adminClient = createServiceClient();
    const caller = await requireAuthenticatedCaller(req, adminClient);

    const parsed = ConfirmEvidenceUploadSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    const input = parsed.data;
    const { data: row, error: rowErr } = await adminClient
      .from('evidence')
      .select('*')
      .eq('id', input.evidence_id)
      .single();

    if (rowErr || !row) {
      return jsonResponse({ error: 'Evidence record not found' }, 404);
    }
    if (row.employee_id !== caller.userId) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    if (input.upload_status !== 'uploaded') {
      const { data: updated, error: updErr } = await adminClient
        .from('evidence')
        .update({
          upload_status: input.upload_status,
          failure_reason: input.failure_reason ?? input.upload_status,
        })
        .eq('id', row.id)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 400);
      return jsonResponse({ evidence: updated }, 200);
    }

    // Verify object actually exists in private Storage and obeys size/MIME limits
    const dir = row.storage_path?.split('/').slice(0, -1).join('/') ?? '';
    const fileName = row.storage_path?.split('/').pop() ?? '';
    const { data: objects, error: listErr } = await adminClient.storage
      .from(row.storage_bucket)
      .list(dir, { search: fileName });

    const obj = (objects ?? []).find((o) => o.name === fileName);
    const metaSize = Number((obj?.metadata as { size?: number } | undefined)?.size ?? 0);
    const metaMime = String((obj?.metadata as { mimetype?: string } | undefined)?.mimetype ?? '');

    if (
      listErr ||
      !obj ||
      metaSize <= 0 ||
      metaSize > MAX_IMAGE_BYTES ||
      (metaMime !== 'image/webp' && metaMime !== 'image/jpeg')
    ) {
      await adminClient
        .from('evidence')
        .update({
          upload_status: 'failed',
          failure_reason: 'storage_object_missing_or_invalid',
        })
        .eq('id', row.id);
      return jsonResponse({ error: 'Uploaded object failed server validation' }, 400);
    }

    const { data: confirmed, error: confErr } = await adminClient
      .from('evidence')
      .update({
        upload_status: 'uploaded',
        byte_size: metaSize,
        mime_type: metaMime,
        failure_reason: null,
      })
      .eq('id', row.id)
      .select('*')
      .single();

    if (confErr) return jsonResponse({ error: confErr.message }, 400);
    return jsonResponse({ evidence: confirmed }, 200);
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
