import type { AdminGrant, Profile, ScopeType, Team } from '@wfm/shared-types';
import { Alert, Button, Card, RoleBadge } from '@wfm/ui';
import { AdminGrantSchema } from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

export function RolesGrantsPage() {
  const { profile } = useAuth();
  const [grants, setGrants] = useState<AdminGrant[]>([]);
  const [managers, setManagers] = useState<Profile[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [scopeType, setScopeType] = useState<ScopeType>('assigned_team');
  const [teamId, setTeamId] = useState('');
  const [canManageEmployees, setCanManageEmployees] = useState(false);
  const [canViewScreenshots, setCanViewScreenshots] = useState(false);
  const [canViewWebcam, setCanViewWebcam] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    const supabase = getSupabaseClient();
    const [{ data: grantRows, error: gErr }, { data: profRows }, { data: teamRows }] =
      await Promise.all([
        supabase.from('admin_grants').select('*').is('revoked_at', null),
        supabase.from('profiles').select('*').in('role', ['admin', 'team_lead']),
        supabase.from('teams').select('*').order('name'),
      ]);
    if (gErr) setError(gErr.message);
    else {
      setGrants((grantRows ?? []) as AdminGrant[]);
      setManagers((profRows ?? []) as Profile[]);
      setTeams((teamRows ?? []) as Team[]);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function handleGrantSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = AdminGrantSchema.safeParse({
      user_id: selectedUserId,
      scope_type: scopeType,
      team_id: scopeType === 'specific_team' ? teamId || null : null,
      can_view_screenshots: canViewScreenshots,
      can_view_webcam: canViewWebcam,
      can_manage_employees: canManageEmployees,
      can_approve_timesheets: true,
      can_export_reports: true,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid grant configuration');
      return;
    }

    const supabase = getSupabaseClient();
    const { error: insErr } = await supabase.from('admin_grants').insert({
      ...parsed.data,
      granted_by: profile?.id,
    });
    if (insErr) {
      setError(insErr.message);
      return;
    }
    await loadData();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Admin &amp; Roles (Scoped Grants)</h1>
      {error && <Alert tone="danger">{error}</Alert>}

      <Card
        title="Grant Scoped Permissions"
        subtitle="Only Super Admin can assign scoped data or evidence access grants."
      >
        <form onSubmit={handleGrantSubmit} style={{ display: 'grid', gap: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              required
              style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
            >
              <option value="">Select Admin or Team Lead</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} ({m.role})
                </option>
              ))}
            </select>

            <select
              value={scopeType}
              onChange={(e) => setScopeType(e.target.value as ScopeType)}
              style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
            >
              <option value="assigned_team">Assigned Team</option>
              <option value="specific_team">Specific Team</option>
              <option value="all_employees">All Employees (Admin only)</option>
            </select>

            {scopeType === 'specific_team' && (
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                required
                style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
              >
                <option value="">Choose Team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '13px' }}>
            <label>
              <input
                type="checkbox"
                checked={canManageEmployees}
                onChange={(e) => setCanManageEmployees(e.target.checked)}
              />{' '}
              Manage Employees
            </label>
            <label>
              <input
                type="checkbox"
                checked={canViewScreenshots}
                onChange={(e) => setCanViewScreenshots(e.target.checked)}
              />{' '}
              View Screenshots (Stage 3)
            </label>
            <label>
              <input
                type="checkbox"
                checked={canViewWebcam}
                onChange={(e) => setCanViewWebcam(e.target.checked)}
              />{' '}
              View Webcam Verification (Stage 4)
            </label>
          </div>

          <div>
            <Button type="submit">Save Grant</Button>
          </div>
        </form>
      </Card>

      <Card title="Active Grants">
        {grants.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No active scoped grants configured yet.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', lineHeight: 1.8 }}>
            {grants.map((g) => {
              const mgr = managers.find((m) => m.id === g.user_id);
              return (
                <li key={g.id}>
                  <strong>{mgr?.full_name ?? g.user_id}</strong>{' '}
                  {mgr && <RoleBadge role={mgr.role} />} — Scope: <code>{g.scope_type}</code> |
                  Manage Employees: {String(g.can_manage_employees)} | Screenshots:{' '}
                  {String(g.can_view_screenshots)} | Webcam: {String(g.can_view_webcam)}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
