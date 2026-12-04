import type {
  CaptureScope,
  MonitoringPolicyVersion,
  ScreenshotMode,
} from '@wfm/shared-types';
import { Alert, Button, Card, StatusPill, TextField } from '@wfm/ui';
import { PublishPolicySchema } from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabase.js';

export function MonitoringPoliciesPage() {
  const [versions, setVersions] = useState<MonitoringPolicyVersion[]>([]);
  const [name, setName] = useState('Standard Hybrid Monitoring Policy');
  const [noticeVersion, setNoticeVersion] = useState('v1.0-draft');
  const [screenshotEnabled, setScreenshotEnabled] = useState(true);
  const [mode, setMode] = useState<ScreenshotMode>('fixed');
  const [fixedMinutes, setFixedMinutes] = useState('30');
  const [randMin, setRandMin] = useState('25');
  const [randMax, setRandMax] = useState('35');
  const [scope, setScope] = useState<CaptureScope>('selected_display');
  const [retentionDays, setRetentionDays] = useState('30');
  const [webcamEnabled, setWebcamEnabled] = useState(false);
  const [webcamInterval, setWebcamInterval] = useState('60');
  const [webcamRetentionDays, setWebcamRetentionDays] = useState('7');
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 16));
  const [error, setError] = useState<string | null>(null);

  async function loadPolicies() {
    const supabase = getSupabaseClient();
    const { data, error: err } = await supabase
      .from('monitoring_policy_versions')
      .select('*')
      .order('version', { ascending: false });
    if (err) setError(err.message);
    else setVersions((data ?? []) as MonitoringPolicyVersion[]);
  }

  useEffect(() => {
    void loadPolicies();
  }, []);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = PublishPolicySchema.safeParse({
      name,
      notice_version: noticeVersion,
      screenshot_enabled: screenshotEnabled,
      screenshot_mode: mode,
      screenshot_interval_minutes: mode === 'fixed' ? Number.parseInt(fixedMinutes, 10) : null,
      random_min_interval_minutes: mode === 'randomized' ? Number.parseInt(randMin, 10) : null,
      random_max_interval_minutes: mode === 'randomized' ? Number.parseInt(randMax, 10) : null,
      capture_scope: scope,
      webcam_enabled: webcamEnabled,
      webcam_interval_minutes: webcamEnabled ? Number.parseInt(webcamInterval, 10) || 60 : null,
      screenshot_retention_days: Number.parseInt(retentionDays, 10) || 30,
      webcam_retention_days: Number.parseInt(webcamRetentionDays, 10) || 7,
      effective_from: new Date(effectiveFrom).toISOString(),
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid policy configuration');
      return;
    }

    const supabase = getSupabaseClient();
    const { error: fnErr } = await supabase.functions.invoke('publish-policy', {
      body: parsed.data,
    });
    if (fnErr) {
      setError(fnErr.message);
      return;
    }
    await loadPolicies();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Monitoring Policies (Super Admin)</h1>
      {error && <Alert tone="danger">{error}</Alert>}

      <Card
        title="Publish Immutable Policy Version"
        subtitle="Changes never retroactively alter historical sessions or prior evidence retention."
      >
        <form onSubmit={handlePublish} style={{ display: 'grid', gap: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <TextField id="pol-name" label="Policy Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <TextField id="pol-notice" label="Written Notice Version" value={noticeVersion} onChange={(e) => setNoticeVersion(e.target.value)} required />
          </div>

          <label style={{ fontSize: '13px', fontWeight: 600 }}>
            <input type="checkbox" checked={screenshotEnabled} onChange={(e) => setScreenshotEnabled(e.target.checked)} />{' '}
            Enable Screenshot Monitoring (active non-break sessions only)
          </label>

          <div style={{ display: 'flex', gap: '16px', fontSize: '13px', alignItems: 'center', flexWrap: 'wrap' }}>
            <label>
              <input type="radio" name="sc-mode" checked={mode === 'fixed'} onChange={() => setMode('fixed')} /> Fixed Interval
            </label>
            <label>
              <input type="radio" name="sc-mode" checked={mode === 'randomized'} onChange={() => setMode('randomized')} /> Randomized Window
            </label>

            {mode === 'fixed' ? (
              <TextField id="fixed-m" label="Every (min)" type="number" value={fixedMinutes} onChange={(e) => setFixedMinutes(e.target.value)} />
            ) : (
              <>
                <TextField id="rand-min" label="Min (min)" type="number" value={randMin} onChange={(e) => setRandMin(e.target.value)} />
                <TextField id="rand-max" label="Max (min)" type="number" value={randMax} onChange={(e) => setRandMax(e.target.value)} />
              </>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label htmlFor="cap-scope" style={{ fontSize: '13px', fontWeight: 600 }}>Capture Scope</label>
              <select
                id="cap-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as CaptureScope)}
                style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
              >
                <option value="selected_display">Employee-Selected Work Display</option>
                <option value="all_displays">All Displays</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <TextField id="ret-days" label="Screenshot Retention (days)" type="number" value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} required />
            <TextField id="eff-from" label="Effective From (Local)" type="datetime-local" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} required />
          </div>

          <div style={{ paddingTop: '8px', borderTop: '1px solid #e2e8f0', display: 'grid', gap: '10px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600 }}>
              <input type="checkbox" checked={webcamEnabled} onChange={(e) => setWebcamEnabled(e.target.checked)} />{' '}
              Enable Consent-Gated Still-Image Webcam Verification (requires approved notice &amp; OS permission)
            </label>
            {webcamEnabled && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <TextField id="cam-int" label="Webcam Interval (min, >= 15)" type="number" value={webcamInterval} onChange={(e) => setWebcamInterval(e.target.value)} required />
                <TextField id="cam-ret" label="Webcam Retention (days, <= 90)" type="number" value={webcamRetentionDays} onChange={(e) => setWebcamRetentionDays(e.target.value)} required />
              </div>
            )}
          </div>

          <Alert tone="info">
            Invariants enforced in PostgreSQL: <code>capture_during_breaks = false</code> and{' '}
            <code>capture_outside_active_session = false</code>.
          </Alert>

          <div>
            <Button type="submit">Publish Policy Version</Button>
          </div>
        </form>
      </Card>

      <Card title="Policy Version History">
        {versions.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No policy versions published yet.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', lineHeight: 1.8 }}>
            {versions.map((v) => (
              <li key={v.id}>
                <strong>v{v.version} — {v.name}</strong>{' '}
                <StatusPill label={v.screenshot_enabled ? v.screenshot_mode : 'disabled'} tone={v.screenshot_enabled ? 'info' : 'neutral'} />{' '}
                | Effective: <code>{v.effective_from}</code> | Retention: {v.screenshot_retention_days}d
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
