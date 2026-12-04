import type { CorrectionRequest, Profile, TimesheetApproval } from '@wfm/shared-types';
import { formatDurationHms } from '@wfm/time-engine';
import { Alert, Button, Card, StatusPill } from '@wfm/ui';
import React, { useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabase.js';

export function TimesheetsPage() {
  const [timesheets, setTimesheets] = useState<TimesheetApproval[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    const supabase = getSupabaseClient();
    const [tsRes, cRes, pRes] = await Promise.all([
      supabase.from('timesheet_approvals').select('*').order('period_start', { ascending: false }),
      supabase.from('correction_requests').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('*'),
    ]);
    if (tsRes.error || cRes.error || pRes.error) {
      setError(
        tsRes.error?.message ?? cRes.error?.message ?? pRes.error?.message ?? 'Load failed'
      );
      return;
    }
    setTimesheets((tsRes.data ?? []) as TimesheetApproval[]);
    setCorrections((cRes.data ?? []) as CorrectionRequest[]);
    setProfiles((pRes.data ?? []) as Profile[]);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleTimesheetDecision(ts: TimesheetApproval, action: 'approve' | 'reject') {
    setError(null);
    const note =
      action === 'reject'
        ? window.prompt('Enter rejection reason (required):') ?? ''
        : window.prompt('Optional approval note:') ?? '';
    if (action === 'reject' && note.trim().length < 3) return;

    const supabase = getSupabaseClient();
    const { error: fnErr } = await supabase.functions.invoke('reconcile-timesheet', {
      body: {
        action,
        timesheet_id: ts.id,
        review_note: note.trim() || null,
      },
    });
    if (fnErr) setError(fnErr.message);
    else await loadAll();
  }

  async function handleCorrectionDecision(
    corr: CorrectionRequest,
    action: 'approve_correction' | 'reject_correction'
  ) {
    setError(null);
    const note = window.prompt('Enter review note (required):') ?? '';
    if (note.trim().length < 2) return;

    let delta = 0;
    if (action === 'approve_correction') {
      const rawMins =
        window.prompt('Net work time delta in minutes (e.g. +60 or -30, 0 if note-only):', '0') ??
        '0';
      delta = (Number.parseInt(rawMins, 10) || 0) * 60;
    }

    const supabase = getSupabaseClient();
    const { error: fnErr } = await supabase.functions.invoke('reconcile-timesheet', {
      body:
        action === 'approve_correction'
          ? {
              action,
              correction_id: corr.id,
              adjustment_delta_seconds: delta,
              review_note: note.trim(),
            }
          : {
              action,
              correction_id: corr.id,
              review_note: note.trim(),
            },
    });
    if (fnErr) setError(fnErr.message);
    else await loadAll();
  }

  const empMap = new Map(profiles.map((p) => [p.id, p.full_name]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Timesheets &amp; Correction Approvals</h1>
      {error && <Alert tone="danger">{error}</Alert>}

      <Card title="Timesheet Submissions">
        {timesheets.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No timesheets submitted yet.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '8px' }}>Employee</th>
                <th style={{ padding: '8px' }}>Period</th>
                <th style={{ padding: '8px' }}>TZ</th>
                <th style={{ padding: '8px' }}>Tracked</th>
                <th style={{ padding: '8px' }}>Target</th>
                <th style={{ padding: '8px' }}>Status</th>
                <th style={{ padding: '8px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {timesheets.map((ts) => (
                <tr key={ts.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '8px', fontWeight: 600 }}>
                    {empMap.get(ts.employee_id) ?? ts.employee_id}
                  </td>
                  <td style={{ padding: '8px' }}>
                    {ts.period_start} .. {ts.period_end}
                  </td>
                  <td style={{ padding: '8px' }}>{ts.timezone}</td>
                  <td style={{ padding: '8px' }}>{formatDurationHms(ts.recorded_work_seconds)}</td>
                  <td style={{ padding: '8px' }}>{formatDurationHms(ts.target_work_seconds)}</td>
                  <td style={{ padding: '8px' }}>
                    <StatusPill
                      label={ts.status}
                      tone={ts.status === 'approved' ? 'success' : ts.status === 'rejected' ? 'danger' : 'info'}
                    />
                  </td>
                  <td style={{ padding: '8px', display: 'flex', gap: '6px' }}>
                    {ts.status === 'submitted' && (
                      <>
                        <Button onClick={() => void handleTimesheetDecision(ts, 'approve')}>
                          Approve
                        </Button>
                        <Button variant="danger" onClick={() => void handleTimesheetDecision(ts, 'reject')}>
                          Reject
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card
        title="Correction Requests"
        subtitle="Approving appends an auditable admin_adjustment event; original time_events are never overwritten."
      >
        {corrections.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No correction requests submitted.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '8px' }}>Employee</th>
                <th style={{ padding: '8px' }}>Type</th>
                <th style={{ padding: '8px' }}>Reason &amp; Details</th>
                <th style={{ padding: '8px' }}>Status</th>
                <th style={{ padding: '8px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {corrections.map((c) => (
                <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '8px', fontWeight: 600 }}>
                    {empMap.get(c.employee_id) ?? c.employee_id}
                  </td>
                  <td style={{ padding: '8px' }}>{c.request_type}</td>
                  <td style={{ padding: '8px' }}>
                    {c.reason} <code>{JSON.stringify(c.requested_payload)}</code>
                  </td>
                  <td style={{ padding: '8px' }}>
                    <StatusPill
                      label={c.status}
                      tone={c.status === 'approved' ? 'success' : c.status === 'rejected' ? 'danger' : 'warning'}
                    />
                  </td>
                  <td style={{ padding: '8px', display: 'flex', gap: '6px' }}>
                    {c.status === 'pending' && (
                      <>
                        <Button onClick={() => void handleCorrectionDecision(c, 'approve_correction')}>
                          Approve (+Event)
                        </Button>
                        <Button variant="danger" onClick={() => void handleCorrectionDecision(c, 'reject_correction')}>
                          Reject
                        </Button>
                      </>
                    )}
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
