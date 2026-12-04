import type { Profile, TimeEvent, WorkSession } from '@wfm/shared-types';
import { calculatePeriodSummary, formatDurationHms } from '@wfm/time-engine';
import { Alert, Card, StatusPill } from '@wfm/ui';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

export function AttendancePage() {
  const { organization } = useAuth();
  const [dateFilter, setDateFilter] = useState(() => new Date().toISOString().slice(0, 10));
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [events, setEvents] = useState<TimeEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    void Promise.all([
      supabase.from('profiles').select('*').order('full_name'),
      supabase
        .from('work_sessions')
        .select('*')
        .gte('clock_in_at', `${dateFilter}T00:00:00Z`)
        .lte('clock_in_at', `${dateFilter}T23:59:59Z`)
        .order('clock_in_at', { ascending: false }),
    ]).then(([pRes, sRes]) => {
      if (pRes.error || sRes.error) {
        setError(pRes.error?.message ?? sRes.error?.message ?? 'Failed to load attendance');
        return;
      }
      setProfiles((pRes.data ?? []) as Profile[]);
      setSessions((sRes.data ?? []) as WorkSession[]);
      setError(null);
    });
  }, [dateFilter]);

  useEffect(() => {
    if (!selectedEmpId) {
      setEvents([]);
      return;
    }
    const supabase = getSupabaseClient();
    void supabase
      .from('time_events')
      .select('*')
      .eq('employee_id', selectedEmpId)
      .gte('received_at_server', `${dateFilter}T00:00:00Z`)
      .lte('received_at_server', `${dateFilter}T23:59:59Z`)
      .order('received_at_server', { ascending: true })
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        else setEvents((data ?? []) as TimeEvent[]);
      });
  }, [selectedEmpId, dateFilter]);

  const empMap = new Map(profiles.map((p) => [p.id, p]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: '20px' }}>Attendance &amp; Event Timeline</h1>
        <label style={{ fontSize: '13px', fontWeight: 600 }}>
          Date ({organization?.timezone ?? 'Asia/Karachi'}):{' '}
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
          />
        </label>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}

      <Card title="Recorded Sessions">
        {sessions.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No sessions recorded for {dateFilter}.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '8px' }}>Employee</th>
                <th style={{ padding: '8px' }}>Work Mode</th>
                <th style={{ padding: '8px' }}>Clock In (UTC)</th>
                <th style={{ padding: '8px' }}>Clock Out (UTC)</th>
                <th style={{ padding: '8px' }}>Span</th>
                <th style={{ padding: '8px' }}>Status</th>
                <th style={{ padding: '8px' }}>Timeline</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => {
                const summary = calculatePeriodSummary({ sessions: [s], breaks: [] });
                return (
                  <tr key={s.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '8px', fontWeight: 600 }}>
                      {empMap.get(s.employee_id)?.full_name ?? s.employee_id}
                    </td>
                    <td style={{ padding: '8px' }}>{s.work_mode}</td>
                    <td style={{ padding: '8px' }}>{s.clock_in_at}</td>
                    <td style={{ padding: '8px' }}>{s.clock_out_at ?? 'Open'}</td>
                    <td style={{ padding: '8px' }}>
                      {formatDurationHms(summary.totalSessionSpanSeconds)}
                    </td>
                    <td style={{ padding: '8px' }}>
                      <StatusPill
                        label={s.status}
                        tone={s.status === 'needs_review' ? 'danger' : 'info'}
                      />
                    </td>
                    <td style={{ padding: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedEmpId(s.employee_id)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        Inspect Events
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {selectedEmpId && (
        <Card
          title={`Event Ledger — ${empMap.get(selectedEmpId)?.full_name ?? selectedEmpId}`}
          subtitle="Immutable time_events preserving both occurred_at_client and received_at_server."
        >
          {events.length === 0 ? (
            <p style={{ margin: 0, color: '#64748b' }}>No events found.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
              {events.map((ev) => (
                <li key={ev.id}>
                  <strong>{ev.event_type}</strong> — Server: <code>{ev.received_at_server}</code> |
                  Client: <code>{ev.occurred_at_client}</code>
                  {ev.anomaly_flags.length > 0 && (
                    <>
                      {' '}
                      | Flags: <code>{ev.anomaly_flags.join(', ')}</code>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
