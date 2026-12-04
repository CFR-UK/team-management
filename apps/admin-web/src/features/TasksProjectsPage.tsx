import type { Profile, Project, Task, TaskPriority } from '@wfm/shared-types';
import { Alert, Button, Card, StatusPill, TextField } from '@wfm/ui';
import { CreateProjectSchema, CreateTaskSchema } from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { getSupabaseClient } from '../lib/supabase.js';

export function TasksProjectsPage() {
  const { profile } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [projectName, setProjectName] = useState('');
  const [clientName, setClientName] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    const supabase = getSupabaseClient();
    const [pRes, tRes, eRes] = await Promise.all([
      supabase.from('projects').select('*').order('name'),
      supabase.from('tasks').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('*').eq('is_active', true).order('full_name'),
    ]);
    if (pRes.error || tRes.error || eRes.error) {
      setError(pRes.error?.message ?? tRes.error?.message ?? eRes.error?.message ?? 'Load failed');
      return;
    }
    setProjects((pRes.data ?? []) as Project[]);
    setTasks((tRes.data ?? []) as Task[]);
    setEmployees((eRes.data ?? []) as Profile[]);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateProjectSchema.safeParse({
      name: projectName,
      client_name: clientName || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid project');
      return;
    }
    const supabase = getSupabaseClient();
    const { error: err } = await supabase.from('projects').insert({
      ...parsed.data,
      created_by: profile?.id,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setProjectName('');
    setClientName('');
    await loadAll();
  }

  async function handleAssignTask(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CreateTaskSchema.safeParse({
      title: taskTitle,
      employee_id: assigneeId,
      project_id: projectId || null,
      priority,
    });
    if (!parsed.success || !assigneeId) {
      setError(parsed.error?.issues[0]?.message ?? 'Select an assignee');
      return;
    }
    const supabase = getSupabaseClient();
    const { error: err } = await supabase.from('tasks').insert({
      title: parsed.data.title,
      employee_id: assigneeId,
      project_id: parsed.data.project_id ?? null,
      priority: parsed.data.priority,
      source: 'manager_assigned',
      created_by: profile?.id,
      assigned_by: profile?.id,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setTaskTitle('');
    await loadAll();
  }

  const empMap = new Map(employees.map((e) => [e.id, e.full_name]));
  const projMap = new Map(projects.map((p) => [p.id, p.name]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h1 style={{ margin: 0, fontSize: '20px' }}>Tasks &amp; Projects</h1>
      {error && <Alert tone="danger">{error}</Alert>}

      {(profile?.role === 'super_admin' || profile?.role === 'admin') && (
        <Card title="Create Project">
          <form
            onSubmit={handleCreateProject}
            style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}
          >
            <TextField
              id="proj-name"
              label="Project Name"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              required
            />
            <TextField
              id="proj-client"
              label="Client (optional)"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
            />
            <Button type="submit">Add Project</Button>
          </form>
        </Card>
      )}

      <Card title="Assign Task">
        <form
          onSubmit={handleAssignTask}
          style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr auto', gap: '10px', alignItems: 'flex-end' }}
        >
          <TextField
            id="assign-title"
            label="Task Title"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            required
          />
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            required
            style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
          >
            <option value="">Assignee</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.full_name}
              </option>
            ))}
          </select>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
          >
            <option value="">No Project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
          >
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <Button type="submit">Assign</Button>
        </form>
      </Card>

      <Card title="Team Tasks">
        {tasks.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b' }}>No tasks found.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '8px' }}>Title</th>
                <th style={{ padding: '8px' }}>Assignee</th>
                <th style={{ padding: '8px' }}>Project</th>
                <th style={{ padding: '8px' }}>Priority</th>
                <th style={{ padding: '8px' }}>Source</th>
                <th style={{ padding: '8px' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '8px', fontWeight: 600 }}>{t.title}</td>
                  <td style={{ padding: '8px' }}>{empMap.get(t.employee_id) ?? t.employee_id}</td>
                  <td style={{ padding: '8px' }}>
                    {t.project_id ? (projMap.get(t.project_id) ?? '—') : '—'}
                  </td>
                  <td style={{ padding: '8px' }}>{t.priority}</td>
                  <td style={{ padding: '8px' }}>{t.source}</td>
                  <td style={{ padding: '8px' }}>
                    <StatusPill label={t.status} tone={t.status === 'blocked' ? 'danger' : 'info'} />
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
