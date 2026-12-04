import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

export interface AuthenticatedCaller {
  userId: string;
  role: 'super_admin' | 'admin' | 'team_lead' | 'employee';
  teamId: string | null;
  isActive: boolean;
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Server misconfigured: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function requireAuthenticatedCaller(
  req: Request,
  adminClient: SupabaseClient
): Promise<AuthenticatedCaller> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Response(JSON.stringify({ error: 'Missing bearer token' }), { status: 401 });
  }
  const token = authHeader.slice('Bearer '.length).trim();

  const {
    data: { user },
    error: authError,
  } = await adminClient.auth.getUser(token);

  if (authError || !user) {
    throw new Response(JSON.stringify({ error: 'Invalid or expired token' }), { status: 401 });
  }

  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('id, role, team_id, is_active')
    .eq('id', user.id)
    .single();

  if (profileError || !profile || !profile.is_active) {
    throw new Response(JSON.stringify({ error: 'Account inactive or profile missing' }), {
      status: 403,
    });
  }

  return {
    userId: profile.id,
    role: profile.role,
    teamId: profile.team_id,
    isActive: profile.is_active,
  };
}

export async function writeAuditLog(
  adminClient: SupabaseClient,
  entry: {
    actor_user_id: string | null;
    action: string;
    target_type: string;
    target_id: string | null;
    details: Record<string, unknown>;
  }
): Promise<void> {
  const { error } = await adminClient.from('audit_logs').insert(entry);
  if (error) {
    throw new Error(`Failed to persist audit log: ${error.message}`);
  }
}
