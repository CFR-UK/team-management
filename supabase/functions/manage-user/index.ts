import { ManageUserSchema } from '../../../packages/validation/src/index.ts';
import {
  createServiceClient,
  requireAuthenticatedCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { authorizeManageUser, type Role } from './policy.ts';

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

    const body = await req.json();
    const parsed = ManageUserSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ error: 'Validation error', details: parsed.error.flatten() }, 400);
    }

    const input = parsed.data;

    // Fetch active admin grant if caller is an admin
    let grant: {
      can_manage_employees: boolean;
      scope_type: 'all_employees' | 'specific_team' | 'assigned_team';
      team_id: string | null;
    } | null = null;

    if (caller.role === 'admin') {
      const { data } = await adminClient
        .from('admin_grants')
        .select('can_manage_employees, scope_type, team_id')
        .eq('user_id', caller.userId)
        .is('revoked_at', null)
        .maybeSingle();
      grant = data;
    }

    if (input.action === 'create_user') {
      const authz = authorizeManageUser({
        callerId: caller.userId,
        callerRole: caller.role,
        callerCanManageEmployees: grant?.can_manage_employees ?? false,
        callerScopeType: grant?.scope_type ?? null,
        callerGrantedTeamId: grant?.team_id ?? null,
        action: 'create_user',
        requestedRole: input.role,
        requestedTeamId: input.team_id,
      });

      if (!authz.allowed) {
        await writeAuditLog(adminClient, {
          actor_user_id: caller.userId,
          action: 'manage_user_denied',
          target_type: 'profiles',
          target_id: null,
          details: { reason: authz.reason, requested_role: input.role },
        });
        return jsonResponse({ error: authz.reason }, 403);
      }

      const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
        email: input.email,
        password: input.password,
        email_confirm: true,
        app_metadata: { role: input.role },
      });

      if (authErr || !createdAuth.user) {
        return jsonResponse({ error: authErr?.message ?? 'Failed to create auth user' }, 400);
      }

      const { data: profile, error: profErr } = await adminClient
        .from('profiles')
        .insert({
          id: createdAuth.user.id,
          email: input.email,
          full_name: input.full_name,
          role: input.role,
          team_id: input.team_id,
          job_title: input.job_title,
          is_active: true,
        })
        .select('*')
        .single();

      if (profErr) {
        await adminClient.auth.admin.deleteUser(createdAuth.user.id);
        return jsonResponse({ error: profErr.message }, 400);
      }

      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'user_created',
        target_type: 'profiles',
        target_id: profile.id,
        details: { role: profile.role, team_id: profile.team_id },
      });

      return jsonResponse({ profile }, 201);
    }

    // update_user
    const { data: targetProfile, error: targetErr } = await adminClient
      .from('profiles')
      .select('*')
      .eq('id', input.user_id)
      .single();

    if (targetErr || !targetProfile) {
      return jsonResponse({ error: 'Target user not found' }, 404);
    }

    const authz = authorizeManageUser({
      callerId: caller.userId,
      callerRole: caller.role,
      callerCanManageEmployees: grant?.can_manage_employees ?? false,
      callerScopeType: grant?.scope_type ?? null,
      callerGrantedTeamId: grant?.team_id ?? null,
      action: 'update_user',
      targetUserId: targetProfile.id,
      targetCurrentRole: targetProfile.role as Role,
      targetCurrentTeamId: targetProfile.team_id,
      requestedRole: input.role,
      requestedTeamId: input.team_id,
    });

    if (!authz.allowed) {
      await writeAuditLog(adminClient, {
        actor_user_id: caller.userId,
        action: 'manage_user_denied',
        target_type: 'profiles',
        target_id: targetProfile.id,
        details: { reason: authz.reason, requested_role: input.role },
      });
      return jsonResponse({ error: authz.reason }, 403);
    }

    const patch: Record<string, unknown> = {};
    if (input.full_name !== undefined) patch.full_name = input.full_name;
    if (input.role !== undefined) patch.role = input.role;
    if (input.team_id !== undefined) patch.team_id = input.team_id;
    if (input.job_title !== undefined) patch.job_title = input.job_title;
    if (input.is_active !== undefined) patch.is_active = input.is_active;

    const { data: updated, error: updErr } = await adminClient
      .from('profiles')
      .update(patch)
      .eq('id', input.user_id)
      .select('*')
      .single();

    if (updErr) {
      return jsonResponse({ error: updErr.message }, 400);
    }

    if (input.role !== undefined) {
      await adminClient.auth.admin.updateUserById(input.user_id, {
        app_metadata: { role: input.role },
      });
    }

    await writeAuditLog(adminClient, {
      actor_user_id: caller.userId,
      action: 'user_updated',
      target_type: 'profiles',
      target_id: updated.id,
      details: {
        old: {
          role: targetProfile.role,
          team_id: targetProfile.team_id,
          is_active: targetProfile.is_active,
        },
        new: {
          role: updated.role,
          team_id: updated.team_id,
          is_active: updated.is_active,
        },
      },
    });

    return jsonResponse({ profile: updated }, 200);
  } catch (err) {
    if (err instanceof Response) return err;
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
});
