import type {
  BreakPolicy,
  Holiday,
  Profile,
  WorkScheduleTemplate,
} from '@wfm/shared-types';
import { Alert, Button, Card, TextField } from '@wfm/ui';
import {
  AssignScheduleSchema,
  CreateBreakPolicySchema,
  CreateHolidaySchema,
  CreateScheduleTemplateSchema,
} from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

export function SchedulesPage() {
  const { profile, organization } = useAuth();
  const [breakPolicies, setBreakPolicies] = useState<BreakPolicy[]>([]);
  const [templates, setTemplates] = useState<WorkScheduleTemplate[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [bpName, setBpName] = useState('Standard Unpaid Break');
  const [tplName, setTplName] = useState('40h Flexible Hybrid');
  const [weeklyMinutes, setWeeklyMinutes] = useState('2400');
  const [bpId, setBpId] = useState('');
  const [assignEmpId, setAssignEmpId] = useState('');
  const [assignTplId, setAssignTplId] = useState('');
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayLabel, setHolidayLabel] = useState('');

  async function loadAll() {
    const supabase = getSupabaseClient();
    const [bpRes, tRes, hRes, eRes] = await Promise.all([
      supabase.from('break_policies').select('*').order('created_at', { ascending: false }),
      supabase.from('work_schedule_templates').select('*').order('created_at', { ascending: false }),
      supabase.from('holidays_and_non_working_days').select('*').order('holiday_date'),
      supabase.from('profiles').select('*').eq('is_active', true).order('full_name'),
    ]);
    if (bpRes.error || tRes.error || hRes.error || eRes.error) {
      setError(
        bpRes.error?.message ??
          tRes.error?.message ??
          hRes.error?.message ??
          eRes.error?.message ??
          'Failed loading schedules'
      );
      return;
    }
    setBreakPolicies((bpRes.data ?? []) as BreakPolicy[]);
    setTemplates((tRes.data ?? []) as WorkScheduleTemplate[]);
    setHolidays((hRes.data ?? []) as Holiday[]);
    setEmployees((eRes.data ?? []) as Profile[]);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleCreateBreakPolicy(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateBreakPolicySchema.safeParse({
      name: bpName,
      min_break_minutes: 0,
      max_break_minutes: 60,
      counts_toward_work_target: false,
      allowed_break_types: ['meal', 'short_rest', 'prayer', 'personal'],
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid break policy');
      return;
    }
    const supabase = getSupabaseClient();
    const { error: err } = await supabase
      .from('break_policies')
      .insert({ ...parsed.data, created_by: profile?.id });
    if (err) setError(err.message);
    else await loadAll();
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateScheduleTemplateSchema.safeParse({
      name: tplName,
      timezone: organization?.timezone ?? 'Asia/Karachi',
      work_days: [1, 2, 3, 4, 5],
      target_minutes_per_day: null,
      target_minutes_per_week: Number.parseInt(weeklyMinutes, 10) || 2400,
      break_policy_id: bpId,
      effective_from: new Date().toISOString().slice(0, 10),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid schedule template');
      return;
    }
    const supabase = getSupabaseClient();
    const { error: err } = await supabase
      .from('work_schedule_templates')
      .insert({ ...parsed.data, created_by: profile?.id });
    if (err) setError(err.message);
    else await loadAll();
  }

  async function handleAssignSchedule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = AssignScheduleSchema.safeParse({
      employee_id: assignEmpId,
      schedule_template_id: assignTplId,
      effective_from: new Date().toISOString().slice(0, 10),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid assignment');
      return;
    }
    const supabase = getSupabaseClient();
    const { error: err } = await supabase
      .from('employee_schedule_assignments')
      .insert({ ...parsed.data, assigned_by: profile?.id });
    if (err) setError(err.message);
    else await loadAll();
  }

  async function handleAddHoliday(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateHolidaySchema.safeParse({
      holiday_date: holidayDate,
      label: holidayLabel,
      team_id: null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid holiday');
      return;
    }
    const supabase = getSupabaseClient();
    const { error: err } = await supabase
      .from('holidays_and_non_working_days')
      .insert({ ...parsed.data, created_by: profile?.id });
    if (err) setError(err.message);
    else {
      setHolidayDate('');
      setHolidayLabel('');
      await loadAll();
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Flexible Schedules &amp; Holidays</h1>
      {error && <Alert tone="danger">{error}</Alert>}

      {profile?.role === 'super_admin' && (
        <>
          <Card title="1. Break Policy">
            <form onSubmit={handleCreateBreakPolicy} style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
              <TextField id="bp-name" label="Policy Name" value={bpName} onChange={(e) => setBpName(e.target.value)} required />
              <Button type="submit">Create Break Policy</Button>
            </form>
          </Card>

          <Card title="2. Flexible Work Schedule Template">
            <form onSubmit={handleCreateTemplate} style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <TextField id="tpl-name" label="Template Name" value={tplName} onChange={(e) => setTplName(e.target.value)} required />
              <TextField id="tpl-mins" label="Weekly Target (min)" type="number" value={weeklyMinutes} onChange={(e) => setWeeklyMinutes(e.target.value)} required />
              <select value={bpId} onChange={(e) => setBpId(e.target.value)} required style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}>
                <option value="">Select Break Policy</option>
                {breakPolicies.map((bp) => (
                  <option key={bp.id} value={bp.id}>{bp.name}</option>
                ))}
              </select>
              <Button type="submit">Create Template</Button>
            </form>
          </Card>

          <Card title="3. Assign Schedule to Employee">
            <form onSubmit={handleAssignSchedule} style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <select value={assignEmpId} onChange={(e) => setAssignEmpId(e.target.value)} required style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}>
                <option value="">Employee</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>{emp.full_name}</option>
                ))}
              </select>
              <select value={assignTplId} onChange={(e) => setAssignTplId(e.target.value)} required style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}>
                <option value="">Schedule Template</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.target_minutes_per_week}m/wk)</option>
                ))}
              </select>
              <Button type="submit">Assign Schedule</Button>
            </form>
          </Card>

          <Card title="4. Organization Holidays">
            <form onSubmit={handleAddHoliday} style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <TextField id="hol-date" label="Date" type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} required />
              <TextField id="hol-label" label="Holiday Label" value={holidayLabel} onChange={(e) => setHolidayLabel(e.target.value)} required />
              <Button type="submit">Add Holiday</Button>
            </form>
          </Card>
        </>
      )}

      <Card title="Configured Templates & Holidays">
        <p style={{ margin: '0 0 8px', fontSize: '13px' }}>
          <strong>Schedule Templates ({templates.length}):</strong>{' '}
          {templates.map((t) => `${t.name} [${t.target_minutes_per_week}m/wk]`).join(', ') || 'None'}
        </p>
        <p style={{ margin: 0, fontSize: '13px' }}>
          <strong>Holidays ({holidays.length}):</strong>{' '}
          {holidays.map((h) => `${h.holiday_date}: ${h.label}`).join(', ') || 'None'}
        </p>
      </Card>
    </div>
  );
}
