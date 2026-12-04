import type { EvidenceRecord, Profile, VerificationReviewStatus } from '@wfm/shared-types';
import { Alert, Button, Card, StatusPill, TextField } from '@wfm/ui';
import { SubmitVerificationReviewSchema } from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabase.js';

export function WebcamVerificationPage() {
  const [records, setRecords] = useState<EvidenceRecord[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('pending');
  const [activeRecord, setActiveRecord] = useState<EvidenceRecord | null>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'verified' | 'not_clear' | 'not_available'>('verified');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function loadQueue() {
    const supabase = getSupabaseClient();
    const [eRes, pRes] = await Promise.all([
      supabase
        .from('evidence')
        .select('*')
        .eq('evidence_type', 'webcam_verification')
        .is('deleted_at', null)
        .order('captured_at', { ascending: false })
        .limit(60),
      supabase.from('profiles').select('*').order('full_name'),
    ]);
    if (eRes.error || pRes.error) {
      setError(eRes.error?.message ?? pRes.error?.message ?? 'Failed to load verification queue');
      return;
    }
    setRecords((eRes.data ?? []) as EvidenceRecord[]);
    setProfiles((pRes.data ?? []) as Profile[]);
  }

  useEffect(() => {
    void loadQueue();
  }, []);

  async function openReviewViewer(rec: EvidenceRecord) {
    setError(null);
    setActiveRecord(rec);
    setSignedUrl(null);
    if (rec.upload_status !== 'uploaded') return;

    const supabase = getSupabaseClient();
    const { data, error: fnErr } = await supabase.functions.invoke<{ signed_url: string }>(
      'get-evidence-view-url',
      { body: { evidence_id: rec.id, action: 'view' } }
    );
    if (fnErr || !data) {
      setError(fnErr?.message ?? 'Access denied or failed to sign verification image URL.');
      return;
    }
    setSignedUrl(data.signed_url);
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRecord) return;
    setError(null);

    const parsed = SubmitVerificationReviewSchema.safeParse({
      evidence_id: activeRecord.id,
      status: reviewStatus,
      reason: reason.trim() || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid review submission');
      return;
    }

    const supabase = getSupabaseClient();
    const { error: fnErr } = await supabase.functions.invoke('review-verification', {
      body: parsed.data,
    });
    if (fnErr) {
      setError(fnErr.message);
      return;
    }
    setActiveRecord(null);
    setSignedUrl(null);
    setReason('');
    await loadQueue();
  }

  const empMap = new Map(profiles.map((p) => [p.id, p.full_name]));
  const filtered =
    statusFilter === 'all' ? records : records.filter((r) => r.review_status === statusFilter);

  const toneFor = (s: VerificationReviewStatus) =>
    s === 'verified'
      ? 'success'
      : s === 'not_clear' || s === 'employee_disputed'
        ? 'danger'
        : 'warning';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: '20px' }}>Webcam Verification Queue</h1>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ padding: '7px 10px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
        >
          <option value="pending">Pending Review</option>
          <option value="employee_disputed">Employee Disputed</option>
          <option value="not_clear">Not Clear</option>
          <option value="verified">Verified</option>
          <option value="all">All</option>
        </select>
      </div>

      <Alert tone="info" title="Human Review & Non-Punitive Policy">
        Manual human review only (no face recognition or biometric scoring). Missing, denied, or
        unclear images must never automatically mark an employee absent or dishonest.
      </Alert>

      {error && <Alert tone="danger">{error}</Alert>}

      {activeRecord && (
        <Card
          title={`Review Verification — ${empMap.get(activeRecord.employee_id) ?? activeRecord.employee_id}`}
          subtitle={`Captured: ${activeRecord.captured_at} • Current Status: ${activeRecord.review_status}`}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div>
              {signedUrl ? (
                <img
                  src={signedUrl}
                  alt="Webcam verification still"
                  style={{ width: '100%', maxHeight: '320px', borderRadius: '8px', border: '1px solid #cbd5e1', objectFit: 'contain' }}
                />
              ) : (
                <p style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>
                  No uploaded image available ({activeRecord.failure_reason ?? activeRecord.upload_status}).
                </p>
              )}
            </div>
            <form onSubmit={submitReview} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                <label>
                  <input type="radio" name="rev-status" checked={reviewStatus === 'verified'} onChange={() => setReviewStatus('verified')} /> Verified
                </label>
                <label>
                  <input type="radio" name="rev-status" checked={reviewStatus === 'not_clear'} onChange={() => setReviewStatus('not_clear')} /> Not Clear (reason required)
                </label>
                <label>
                  <input type="radio" name="rev-status" checked={reviewStatus === 'not_available'} onChange={() => setReviewStatus('not_available')} /> Not Available
                </label>
              </div>
              <TextField
                id="rev-reason"
                label={reviewStatus === 'not_clear' ? 'Reason (required)' : 'Reviewer Note (optional)'}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div style={{ display: 'flex', gap: '10px' }}>
                <Button type="submit">Save Review (Audited)</Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setActiveRecord(null);
                    setSignedUrl(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </Card>
      )}

      <Card title="Verification Records">
        {filtered.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No verification records in this queue.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '8px' }}>Employee</th>
                <th style={{ padding: '8px' }}>Captured At</th>
                <th style={{ padding: '8px' }}>Upload</th>
                <th style={{ padding: '8px' }}>Review Status</th>
                <th style={{ padding: '8px' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((rec) => (
                <tr key={rec.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '8px', fontWeight: 600 }}>{empMap.get(rec.employee_id) ?? rec.employee_id}</td>
                  <td style={{ padding: '8px' }}>{rec.captured_at}</td>
                  <td style={{ padding: '8px' }}>{rec.upload_status}</td>
                  <td style={{ padding: '8px' }}>
                    <StatusPill label={rec.review_status} tone={toneFor(rec.review_status)} />
                  </td>
                  <td style={{ padding: '8px' }}>
                    <Button variant="secondary" onClick={() => void openReviewViewer(rec)}>
                      Review (Audited)
                    </Button>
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
