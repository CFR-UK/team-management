import type { Profile, WorkSession } from '@wfm/shared-types';
import { Alert, Card, StatusPill } from '@wfm/ui';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

export function LiveMonitorPage() {
  const { organization } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function loadLive() {
    const supabase = getSupabaseClient();
    const [{ data: profs, error: pErr }, { data: sess, error: sErr }] = await Promise.all([
      supabase.from('profiles').select('*').eq('is_active', true).order('full_name'),
      supabase.from('work_sessions').select('*').in('status', ['active', 'on_break']),
    ]);
    if (pErr || sErr) {
      setError(pErr?.message ?? sErr?.message ?? 'Failed to load live monitor');
      return;
    }
    setProfiles((profs ?? []) as Profile[]);
    setSessions((sess ?? []) as WorkSession[]);
  }

  useEffect(() => {
    void loadLive();
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel('live-work-sessions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_sessions' }, () => {
        void loadLive();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  const gapThresholdMs = (organization?.heartbeat_gap_threshold_seconds ?? 300) * 1000;
  const nowMs = Date.now();
  const sessionByEmp = new Map(sessions.map((s) => [s.employee_id, s]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Live Monitor</h1>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card
        title="Active Team Presence"
        subtitle={`Timezone: ${organization?.timezone ?? 'Asia/Karachi'} • Realtime updates via RLS-enforced subscription`}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead>
            <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
              <th style={{ padding: '8px' }}>Employee</th>
              <th style={{ padding: '8px' }}>Status</th>
              <th style={{ padding: '8px' }}>Work Mode</th>
              <th style={{ padding: '8px' }}>Clock In</th>
              <th style={{ padding: '8px' }}>Last Heartbeat</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((emp) => {
              const s = sessionByEmp.get(emp.id);
              const hbMissing =
                s && nowMs - Date.parse(s.last_heartbeat_at) > gapThresholdMs;
              return (
                <tr key={emp.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 8px', fontWeight: 600 }}>{emp.full_name}</td>
                  <td style={{ padding: '10px 8px' }}>
                    {!s ? (
                      <StatusPill label="clocked_out" tone="neutral" />
                    ) : hbMissing ? (
                      <StatusPill label="offline / heartbeat_missing" tone="danger" />
                    ) : s.status === 'on_break' ? (
                      <StatusPill label="on_break" tone="warning" />
                    ) : (
                      <StatusPill label="clocked_in" tone="success" />
                    )}
                  </td>
                  <td style={{ padding: '10px 8px' }}>{s ? s.work_mode : '—'}</td>
                  <td style={{ padding: '10px 8px' }}>{s ? s.clock_in_at : '—'}</td>
                  <td style={{ padding: '10px 8px' }}>{s ? s.last_heartbeat_at : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
