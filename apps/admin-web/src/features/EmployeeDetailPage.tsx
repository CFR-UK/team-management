import type {
  EvidenceRecord,
  Profile,
  Task,
  TimeEvent,
  TimesheetApproval,
  WorkSession,
} from '@wfm/shared-types';
import { Button, Card, RoleBadge, StatusPill } from '@wfm/ui';
import React, { useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabase.js';

type DetailTab =
  | 'profile'
  | 'timeline'
  | 'sessions'
  | 'tasks'
  | 'timesheets'
  | 'screenshots'
  | 'verification'
  | 'notes';

export function EmployeeDetailPage({
  employee,
  onBack,
}: {
  employee: Profile;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<DetailTab>('profile');
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [events, setEvents] = useState<TimeEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [timesheets, setTimesheets] = useState<TimesheetApproval[]>([]);
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    void Promise.all([
      supabase.from('work_sessions').select('*').eq('employee_id', employee.id).order('clock_in_at', { ascending: false }).limit(25),
      supabase.from('time_events').select('*').eq('employee_id', employee.id).order('received_at_server', { ascending: false }).limit(50),
      supabase.from('tasks').select('*').eq('employee_id', employee.id).order('created_at', { ascending: false }),
      supabase.from('timesheet_approvals').select('*').eq('employee_id', employee.id).order('period_start', { ascending: false }),
      supabase.from('evidence').select('*').eq('employee_id', employee.id).order('captured_at', { ascending: false }).limit(30),
    ]).then(([s, e, t, ts, ev]) => {
      setSessions((s.data ?? []) as WorkSession[]);
      setEvents((e.data ?? []) as TimeEvent[]);
      setTasks((t.data ?? []) as Task[]);
      setTimesheets((ts.data ?? []) as TimesheetApproval[]);
      setEvidence((ev.data ?? []) as EvidenceRecord[]);
    });
  }, [employee.id]);

  const tabs: Array<[DetailTab, string]> = [
    ['profile', 'Profile & Team'],
    ['timeline', "Today's Timeline"],
    ['sessions', 'Attendance / Sessions'],
    ['tasks', 'Tasks'],
    ['timesheets', 'Timesheets'],
    ['screenshots', 'Screenshots'],
    ['verification', 'Verification'],
    ['notes', 'Notes / Review History'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Button variant="secondary" onClick={onBack}>
          &larr; Back to Employees
        </Button>
        <h1 style={{ margin: 0, fontSize: '20px' }}>{employee.full_name}</h1>
        <RoleBadge role={employee.role} />
      </div>

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {tabs.map(([key, label]) => (
          <Button
            key={key}
            variant={tab === key ? 'primary' : 'secondary'}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === 'profile' && (
        <Card title="Profile & Team">
          <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.8 }}>
            Email: <strong>{employee.email}</strong> | Job Title:{' '}
            <strong>{employee.job_title ?? '—'}</strong> | Status:{' '}
            <strong>{employee.is_active ? 'Active' : 'Inactive'}</strong>
          </p>
        </Card>
      )}
      {tab === 'timeline' && (
        <Card title="Recent Event Timeline">
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
            {events.map((ev) => (
              <li key={ev.id}>
                <strong>{ev.event_type}</strong> — {ev.received_at_server}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {tab === 'sessions' && (
        <Card title="Attendance & Sessions">
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
            {sessions.map((s) => (
              <li key={s.id}>
                {s.clock_in_at} &rarr; {s.clock_out_at ?? 'OPEN'} ({s.work_mode}, {s.status})
              </li>
            ))}
          </ul>
        </Card>
      )}
      {tab === 'tasks' && (
        <Card title="Assigned & Personal Tasks">
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
            {tasks.map((t) => (
              <li key={t.id}>
                <strong>{t.title}</strong> — <StatusPill label={t.status} tone="info" />
              </li>
            ))}
          </ul>
        </Card>
      )}
      {tab === 'timesheets' && (
        <Card title="Timesheets">
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
            {timesheets.map((ts) => (
              <li key={ts.id}>
                {ts.period_start}..{ts.period_end} — {ts.status}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {tab === 'screenshots' && (
        <Card title="Screenshots">
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
            {evidence
              .filter((e) => e.evidence_type === 'screenshot')
              .map((e) => (
                <li key={e.id}>
                  {e.captured_at} — {e.upload_status}
                </li>
              ))}
          </ul>
        </Card>
      )}
      {tab === 'verification' && (
        <Card title="Webcam Verification">
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
            {evidence
              .filter((e) => e.evidence_type === 'webcam_verification')
              .map((e) => (
                <li key={e.id}>
                  {e.captured_at} — {e.review_status}
                </li>
              ))}
          </ul>
        </Card>
      )}
      {tab === 'notes' && (
        <Card title="Notes & Review History">
          <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
            {timesheets
              .filter((ts) => ts.review_note)
              .map((ts) => (
                <li key={ts.id}>
                  Timesheet {ts.period_start}: {ts.review_note}
                </li>
              ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
