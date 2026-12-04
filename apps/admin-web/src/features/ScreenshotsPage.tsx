import type { EvidenceRecord, Profile } from '@wfm/shared-types';
import { Alert, Button, Card, StatusPill } from '@wfm/ui';
import React, { useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabase.js';

export function ScreenshotsPage() {
  const [records, setRecords] = useState<EvidenceRecord[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [viewedRecord, setViewedRecord] = useState<EvidenceRecord | null>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    void Promise.all([
      supabase
        .from('evidence')
        .select('*')
        .eq('evidence_type', 'screenshot')
        .is('deleted_at', null)
        .order('captured_at', { ascending: false })
        .limit(60),
      supabase.from('profiles').select('*').order('full_name'),
    ]).then(([eRes, pRes]) => {
      if (eRes.error || pRes.error) {
        setError(eRes.error?.message ?? pRes.error?.message ?? 'Failed to load screenshots');
        return;
      }
      setRecords((eRes.data ?? []) as EvidenceRecord[]);
      setProfiles((pRes.data ?? []) as Profile[]);
    });
  }, []);

  async function openAuditedViewer(record: EvidenceRecord, action: 'view' | 'download' = 'view') {
    setError(null);
    const supabase = getSupabaseClient();
    const { data, error: fnErr } = await supabase.functions.invoke<{
      signed_url: string;
      expires_in_seconds: number;
    }>('get-evidence-view-url', {
      body: { evidence_id: record.id, action },
    });
    if (fnErr || !data) {
      setError(fnErr?.message ?? 'Access denied or failed to generate audited URL.');
      return;
    }
    if (action === 'download') {
      window.open(data.signed_url, '_blank', 'noopener,noreferrer');
      return;
    }
    setViewedRecord(record);
    setSignedUrl(data.signed_url);
  }

  const empMap = new Map(profiles.map((p) => [p.id, p.full_name]));
  const filtered = employeeFilter
    ? records.filter((r) => r.employee_id === employeeFilter)
    : records;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: '20px' }}>Screenshots (Audited Private Viewer)</h1>
        <select
          value={employeeFilter}
          onChange={(e) => setEmployeeFilter(e.target.value)}
          style={{ padding: '7px 10px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
        >
          <option value="">All Permitted Employees</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name}
            </option>
          ))}
        </select>
      </div>

      <Alert tone="warning" title="Mandatory Audit Logging">
        Viewing or downloading any employee screenshot issues a 60-second signed URL via{' '}
        <code>get-evidence-view-url</code> and writes an immutable entry to <code>audit_logs</code>.
      </Alert>

      {error && <Alert tone="danger">{error}</Alert>}

      {viewedRecord && signedUrl && (
        <Card
          title={`Screenshot — ${empMap.get(viewedRecord.employee_id) ?? viewedRecord.employee_id}`}
          subtitle={`Captured: ${viewedRecord.captured_at} (Signed URL expires in 60s)`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <img
              src={signedUrl}
              alt="Audited employee screenshot"
              style={{ maxWidth: '100%', maxHeight: '480px', borderRadius: '8px', border: '1px solid #cbd5e1', objectFit: 'contain' }}
            />
            <div style={{ display: 'flex', gap: '10px' }}>
              <Button variant="secondary" onClick={() => void openAuditedViewer(viewedRecord, 'download')}>
                Download (Audited)
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setViewedRecord(null);
                  setSignedUrl(null);
                }}
              >
                Close Viewer
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card title="Captured Evidence Metadata">
        {filtered.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No screenshot records match the current filter.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '8px' }}>Employee</th>
                <th style={{ padding: '8px' }}>Captured At (UTC)</th>
                <th style={{ padding: '8px' }}>Upload Status</th>
                <th style={{ padding: '8px' }}>Delete After</th>
                <th style={{ padding: '8px' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((rec) => (
                <tr key={rec.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '8px', fontWeight: 600 }}>
                    {empMap.get(rec.employee_id) ?? rec.employee_id}
                  </td>
                  <td style={{ padding: '8px' }}>{rec.captured_at}</td>
                  <td style={{ padding: '8px' }}>
                    <StatusPill
                      label={rec.failure_reason ? `${rec.upload_status} (${rec.failure_reason})` : rec.upload_status}
                      tone={rec.upload_status === 'uploaded' ? 'success' : rec.upload_status === 'failed' ? 'danger' : 'warning'}
                    />
                  </td>
                  <td style={{ padding: '8px' }}>{rec.delete_after.slice(0, 10)}</td>
                  <td style={{ padding: '8px' }}>
                    {rec.upload_status === 'uploaded' ? (
                      <Button variant="secondary" onClick={() => void openAuditedViewer(rec, 'view')}>
                        View (Audited)
                      </Button>
                    ) : (
                      <span style={{ color: '#64748b', fontSize: '12px' }}>Unavailable</span>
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
