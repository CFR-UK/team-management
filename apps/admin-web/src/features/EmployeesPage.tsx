import type { Profile, Team, UserRole } from '@wfm/shared-types';
import { Alert, Button, Card, RoleBadge, StatusPill, TextField } from '@wfm/ui';
import { CreateUserSchema } from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { canManageUsersInUi } from '../lib/rbac.js';
import { getSupabaseClient } from '../lib/supabase.js';
import { EmployeeDetailPage } from './EmployeeDetailPage.js';

export function EmployeesPage() {
  const { profile: currentUser, grants } = useAuth();
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<Profile | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('employee');
  const [teamId, setTeamId] = useState<string>('');
  const [jobTitle, setJobTitle] = useState('');

  const canManage = currentUser ? canManageUsersInUi(currentUser.role, grants) : false;

  async function fetchRoster() {
    setLoading(true);
    const supabase = getSupabaseClient();
    const [{ data: empRows, error: empErr }, { data: teamRows }] = await Promise.all([
      supabase.from('profiles').select('*').order('full_name'),
      supabase.from('teams').select('*').order('name'),
    ]);
    if (empErr) {
      setError(empErr.message);
    } else {
      setEmployees((empRows ?? []) as Profile[]);
      setTeams((teamRows ?? []) as Team[]);
      setError(null);
    }
    setLoading(false);
  }

  useEffect(() => {
    void fetchRoster();
  }, []);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateUserSchema.safeParse({
      action: 'create_user',
      full_name: fullName,
      email,
      password,
      role,
      team_id: teamId ? teamId : null,
      job_title: jobTitle ? jobTitle : null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid employee input');
      return;
    }

    const supabase = getSupabaseClient();
    const { error: fnErr } = await supabase.functions.invoke('manage-user', {
      body: parsed.data,
    });
    if (fnErr) {
      setError(fnErr.message);
      return;
    }
    setShowCreate(false);
    setFullName('');
    setEmail('');
    setPassword('');
    setJobTitle('');
    await fetchRoster();
  }

  const teamMap = new Map(teams.map((t) => [t.id, t.name]));

  if (selectedEmployee) {
    return (
      <EmployeeDetailPage
        employee={selectedEmployee}
        onBack={() => setSelectedEmployee(null)}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: '20px' }}>Employees</h1>
        {canManage && (
          <Button onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? 'Close Form' : '+ Add User'}
          </Button>
        )}
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      {showCreate && canManage && (
        <Card
          title="Create Employee / Manager Account"
          subtitle="Executed securely via the manage-user Edge Function and logged to audit_logs."
        >
          <form
            onSubmit={handleCreateUser}
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}
          >
            <TextField
              id="new-name"
              label="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
            <TextField
              id="new-email"
              label="Work Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <TextField
              id="new-password"
              label="Temporary Password (min 10 chars)"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <TextField
              id="new-title"
              label="Job Title"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label htmlFor="new-role" style={{ fontSize: '13px', fontWeight: 600 }}>
                Role
              </label>
              <select
                id="new-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                style={{ padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
              >
                <option value="employee">Employee</option>
                <option value="team_lead">Team Lead</option>
                {currentUser?.role === 'super_admin' && <option value="admin">Admin</option>}
                {currentUser?.role === 'super_admin' && (
                  <option value="super_admin">Super Admin</option>
                )}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label htmlFor="new-team" style={{ fontSize: '13px', fontWeight: 600 }}>
                Team
              </label>
              <select
                id="new-team"
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                style={{ padding: '8px 11px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
              >
                <option value="">Unassigned</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="submit">Create Account</Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        {loading ? (
          <p style={{ margin: 0, color: '#64748b' }}>Loading roster...</p>
        ) : employees.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No accessible employee records found.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                <th style={{ padding: '8px' }}>Name</th>
                <th style={{ padding: '8px' }}>Email</th>
                <th style={{ padding: '8px' }}>Role</th>
                <th style={{ padding: '8px' }}>Team</th>
                <th style={{ padding: '8px' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => (
                <tr key={emp.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 8px', fontWeight: 600 }}>
                    <button
                      type="button"
                      onClick={() => setSelectedEmployee(emp)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: '#1d4ed8',
                        fontWeight: 600,
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      {emp.full_name}
                    </button>
                  </td>
                  <td style={{ padding: '10px 8px' }}>{emp.email}</td>
                  <td style={{ padding: '10px 8px' }}>
                    <RoleBadge role={emp.role} />
                  </td>
                  <td style={{ padding: '10px 8px' }}>
                    {emp.team_id ? (teamMap.get(emp.team_id) ?? emp.team_id) : '—'}
                  </td>
                  <td style={{ padding: '10px 8px' }}>
                    <StatusPill
                      label={emp.is_active ? 'Active' : 'Inactive'}
                      tone={emp.is_active ? 'success' : 'neutral'}
                    />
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
