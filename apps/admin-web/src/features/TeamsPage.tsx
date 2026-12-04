import type { AuditLogEntry, Team } from '@wfm/shared-types';
import { Alert, Button, Card, TextField } from '@wfm/ui';
import { CreateTeamSchema } from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

export function TeamsPage() {
  const { profile } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function loadTeams() {
    const supabase = getSupabaseClient();
    const { data, error: err } = await supabase.from('teams').select('*').order('name');
    if (err) setError(err.message);
    else setTeams((data ?? []) as Team[]);
  }

  useEffect(() => {
    void loadTeams();
  }, []);

  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateTeamSchema.safeParse({ name, lead_user_id: null });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid team name');
      return;
    }
    const supabase = getSupabaseClient();
    const { error: err } = await supabase.from('teams').insert(parsed.data);
    if (err) {
      setError(err.message);
      return;
    }
    setName('');
    await loadTeams();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Teams</h1>
      {error && <Alert tone="danger">{error}</Alert>}
      {profile?.role === 'super_admin' && (
        <Card title="Create Team">
          <form
            onSubmit={handleCreateTeam}
            style={{ display: 'flex', gap: '12px', alignItems: 'flex-end' }}
          >
            <div style={{ flex: 1 }}>
              <TextField
                id="team-name"
                label="Team Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Core Engineering"
                required
              />
            </div>
            <Button type="submit">Create Team</Button>
          </form>
        </Card>
      )}
      <Card>
        {teams.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No teams visible for your role scope.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '18px', lineHeight: 1.8 }}>
            {teams.map((t) => (
              <li key={t.id}>
                <strong>{t.name}</strong> ({t.is_active ? 'Active' : 'Archived'})
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    void supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        else setLogs((data ?? []) as AuditLogEntry[]);
      });
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Audit Logs (Immutable)</h1>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card>
        {logs.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No audit entries recorded yet.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '8px' }}>Timestamp (UTC)</th>
                <th style={{ padding: '8px' }}>Action</th>
                <th style={{ padding: '8px' }}>Target</th>
                <th style={{ padding: '8px' }}>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((row) => (
                <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '8px' }}>{row.created_at}</td>
                  <td style={{ padding: '8px', fontWeight: 600 }}>{row.action}</td>
                  <td style={{ padding: '8px' }}>
                    {row.target_type} {row.target_id ? `(${row.target_id.slice(0, 8)}...)` : ''}
                  </td>
                  <td style={{ padding: '8px', fontFamily: 'monospace' }}>
                    {JSON.stringify(row.details)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
