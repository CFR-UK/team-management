import { MVP_REPORT_TYPES, type MvpReportType } from '@wfm/shared-types';
import type { ReportRow } from '@wfm/time-engine';
import { Alert, Button, Card, TextField } from '@wfm/ui';
import React, { useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

const REPORT_LABELS: Record<MvpReportType, string> = {
  daily_attendance: 'Daily Attendance',
  weekly_monthly_timesheet: 'Weekly / Monthly Timesheet',
  working_hours_summary: 'Employee Working-Hours Summary (vs Flexible Target)',
  break_duration: 'Break Duration',
  task_completion_overdue: 'Task Completion & Overdue Tasks',
  project_tracked_time: 'Tracked Time by Project',
  missing_clockout_gaps: 'Missing Clock-Out & Session Gaps',
  screenshot_capture_status: 'Screenshot Capture Success / Failure',
  timesheet_approval_status: 'Timesheet Approval Status',
};

export function ReportsPage() {
  const { organization } = useAuth();
  const [reportType, setReportType] = useState<MvpReportType>('daily_attendance');
  const [periodStart, setPeriodStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodEnd, setPeriodEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [csv, setCsv] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timezone = organization?.timezone ?? 'Asia/Karachi';

  async function runReport() {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { data, error: fnErr } = await supabase.functions.invoke<{
        csv: string;
        row_count: number;
        rows: ReportRow[];
      }>('export-report', {
        body: {
          report_type: reportType,
          period_start: periodStart,
          period_end: periodEnd,
          timezone,
        },
      });
      if (fnErr || !data) {
        setError(fnErr?.message ?? 'Failed to generate report');
      } else {
        setRows(data.rows);
        setCsv(data.csv);
      }
    } finally {
      setLoading(false);
    }
  }

  function downloadCsv() {
    if (!csv) return;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reportType}_${periodStart}_to_${periodEnd}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const headers = rows.length > 0 ? Object.keys(rows[0]!) : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Reports &amp; CSV Export</h1>
      {error && <Alert tone="danger">{error}</Alert>}

      <Card
        title="Configure Report"
        subtitle={`Explicit Timezone: ${timezone} • Reconciled from immutable time_events`}
      >
        <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', minWidth: '280px' }}>
            <label htmlFor="rep-type" style={{ fontSize: '13px', fontWeight: 600 }}>
              Report Type
            </label>
            <select
              id="rep-type"
              value={reportType}
              onChange={(e) => setReportType(e.target.value as MvpReportType)}
              style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
            >
              {MVP_REPORT_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {REPORT_LABELS[rt]}
                </option>
              ))}
            </select>
          </div>
          <TextField id="rep-start" label="Start Date" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
          <TextField id="rep-end" label="End Date" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
          <Button onClick={() => void runReport()} disabled={loading}>
            {loading ? 'Generating...' : 'Run Report'}
          </Button>
          {csv && (
            <Button variant="secondary" onClick={downloadCsv}>
              Export CSV (Audited)
            </Button>
          )}
        </div>
      </Card>

      <Card title={`Preview — ${REPORT_LABELS[reportType]} (${periodStart} to ${periodEnd}, ${timezone})`}>
        {rows.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>Run a report to inspect rows or export CSV.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                  {headers.map((h) => (
                    <th key={h} style={{ padding: '8px' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    {headers.map((h) => (
                      <td key={h} style={{ padding: '8px' }}>
                        {String(r[h] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
