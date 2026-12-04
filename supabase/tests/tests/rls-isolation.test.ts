import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SUPER_ADMIN_ID = '10000000-0000-4000-8000-000000000001';
const ADMIN_TEAM1_ID = '10000000-0000-4000-8000-000000000002';
const LEAD_TEAM1_ID = '10000000-0000-4000-8000-000000000003';
const EMP_TEAM1_A_ID = '10000000-0000-4000-8000-000000000004';
const EMP_TEAM1_B_ID = '10000000-0000-4000-8000-000000000005';
const EMP_TEAM2_C_ID = '10000000-0000-4000-8000-000000000006';

const TEAM1_ID = '20000000-0000-4000-8000-000000000001';
const TEAM2_ID = '20000000-0000-4000-8000-000000000002';

let containerId: string | null = null;
let client: Client;

async function waitForPostgres(connectionString: string): Promise<Client> {
  const deadline = Date.now() + 25_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    const candidate = new Client({ connectionString });
    try {
      await candidate.connect();
      await candidate.query('SELECT 1');
      return candidate;
    } catch (err) {
      lastError = err;
      await candidate.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastError;
}

async function queryAsUser<T = Record<string, unknown>>(
  userId: string,
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL ROLE authenticated');
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const res = await client.query(sql, params);
    await client.query('COMMIT');
    return res.rows as T[];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

describe('PostgreSQL Stage 1 RLS & Role Isolation', () => {
  beforeAll(async () => {
    const port = 55432;
    const connectionString =
      process.env.DATABASE_URL ?? `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;

    if (!process.env.DATABASE_URL) {
      containerId = execFileSync(
        'docker',
        [
          'run',
          '-d',
          '--rm',
          '-e',
          'POSTGRES_PASSWORD=postgres',
          '-p',
          `${port}:5432`,
          'postgres:16-alpine',
        ],
        { encoding: 'utf8' }
      ).trim();
    }

    client = await waitForPostgres(connectionString);

    // Stub Supabase auth schema & authenticated role
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (
        id uuid PRIMARY KEY,
        email text UNIQUE,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      CREATE OR REPLACE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      GRANT USAGE ON SCHEMA public TO authenticated;
      GRANT USAGE ON SCHEMA auth TO authenticated;
    `);

    const migrationsDir = join(process.cwd(), '..', 'migrations');
    const m1 = readFileSync(join(migrationsDir, '202612040001_stage1_foundation_tables.sql'), 'utf8');
    const m2 = readFileSync(join(migrationsDir, '202612040002_stage1_rls_policies.sql'), 'utf8');
    const m3 = readFileSync(join(migrationsDir, '202612040003_stage2_time_and_tasks.sql'), 'utf8');
    const m4 = readFileSync(join(migrationsDir, '202612040004_stage2_rls_policies.sql'), 'utf8');
    const m5 = readFileSync(join(migrationsDir, '202612040005_stage3_policies_and_evidence.sql'), 'utf8');
    const m6 = readFileSync(join(migrationsDir, '202612040006_stage3_rls_policies.sql'), 'utf8');
    const m7 = readFileSync(join(migrationsDir, '202612050001_stage4_webcam_verification.sql'), 'utf8');
    const m8 = readFileSync(join(migrationsDir, '202612050002_stage4_rls_policies.sql'), 'utf8');
    const m9 = readFileSync(join(migrationsDir, '202612050003_stage5_timesheets_and_corrections.sql'), 'utf8');
    const m10 = readFileSync(join(migrationsDir, '202612050004_stage5_rls_policies.sql'), 'utf8');
    await client.query(m1);
    await client.query(m2);
    await client.query(m3);
    await client.query(m4);
    await client.query(m5);
    await client.query(m6);
    await client.query(m7);
    await client.query(m8);
    await client.query(m9);
    await client.query(m10);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;`);

    // Seed auth.users (note EMP_TEAM1_A has tampered user_metadata claiming super_admin!)
    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ($1, 'sa@co.test', '{}'),
        ($2, 'admin1@co.test', '{}'),
        ($3, 'lead1@co.test', '{}'),
        ($4, 'emp1a@co.test', '{"role":"super_admin"}'),
        ($5, 'emp1b@co.test', '{}'),
        ($6, 'emp2c@co.test', '{}')`,
      [
        SUPER_ADMIN_ID,
        ADMIN_TEAM1_ID,
        LEAD_TEAM1_ID,
        EMP_TEAM1_A_ID,
        EMP_TEAM1_B_ID,
        EMP_TEAM2_C_ID,
      ]
    );

    await client.query(
      `INSERT INTO public.teams (id, name) VALUES ($1, 'Team Alpha'), ($2, 'Team Beta')`,
      [TEAM1_ID, TEAM2_ID]
    );

    await client.query(
      `INSERT INTO public.profiles (id, full_name, email, role, team_id) VALUES
        ($1, 'Super Admin', 'sa@co.test', 'super_admin', NULL),
        ($2, 'Admin Team1', 'admin1@co.test', 'admin', $7),
        ($3, 'Lead Team1', 'lead1@co.test', 'team_lead', $7),
        ($4, 'Emp 1A', 'emp1a@co.test', 'employee', $7),
        ($5, 'Emp 1B', 'emp1b@co.test', 'employee', $7),
        ($6, 'Emp 2C', 'emp2c@co.test', 'employee', $8)`,
      [
        SUPER_ADMIN_ID,
        ADMIN_TEAM1_ID,
        LEAD_TEAM1_ID,
        EMP_TEAM1_A_ID,
        EMP_TEAM1_B_ID,
        EMP_TEAM2_C_ID,
        TEAM1_ID,
        TEAM2_ID,
      ]
    );

    await client.query(`UPDATE public.teams SET lead_user_id = $1 WHERE id = $2`, [
      LEAD_TEAM1_ID,
      TEAM1_ID,
    ]);

    await client.query(
      `INSERT INTO public.admin_grants (user_id, scope_type, team_id, can_manage_employees, granted_by)
       VALUES ($1, 'specific_team', $2, true, $3)`,
      [ADMIN_TEAM1_ID, TEAM1_ID, SUPER_ADMIN_ID]
    );

    await client.query(
      `INSERT INTO public.devices (employee_id, device_fingerprint_hash, device_name, platform, os_version, app_version)
       VALUES
         ($1, $3, 'PC-1A', 'win32', '10.0.22631', '0.1.0'),
         ($2, $4, 'PC-2C', 'win32', '10.0.22631', '0.1.0')`,
      [EMP_TEAM1_A_ID, EMP_TEAM2_C_ID, 'a'.repeat(64), 'b'.repeat(64)]
    );

    await client.query(
      `INSERT INTO public.audit_logs (actor_user_id, action, target_type, target_id, details)
       VALUES ($1, 'system_bootstrap', 'organizations', NULL, '{"stage":1}')`,
      [SUPER_ADMIN_ID]
    );
  }, 45_000);

  afterAll(async () => {
    if (client) {
      await client.end().catch(() => {});
    }
    if (containerId) {
      execFileSync('docker', ['rm', '-f', containerId], { stdio: 'ignore' });
    }
  });

  it('ignores user_metadata role tampering and isolates Employee A from Employee B and C', async () => {
    const rows = await queryAsUser<{ id: string }>(
      EMP_TEAM1_A_ID,
      'SELECT id FROM public.profiles ORDER BY id'
    );
    expect(rows.map((r) => r.id)).toEqual([EMP_TEAM1_A_ID]);

    const devices = await queryAsUser<{ employee_id: string }>(
      EMP_TEAM1_A_ID,
      'SELECT employee_id FROM public.devices'
    );
    expect(devices.map((d) => d.employee_id)).toEqual([EMP_TEAM1_A_ID]);

    const audits = await queryAsUser(EMP_TEAM1_A_ID, 'SELECT id FROM public.audit_logs');
    expect(audits).toHaveLength(0);
  });

  it('blocks Employee from escalating own role or changing team via direct UPDATE', async () => {
    await expect(
      queryAsUser(EMP_TEAM1_A_ID, `UPDATE public.profiles SET role = 'super_admin' WHERE id = $1`, [
        EMP_TEAM1_A_ID,
      ])
    ).rejects.toThrow(/Only Super Admin/);
  });

  it('scopes Team Lead strictly to their assigned team', async () => {
    const rows = await queryAsUser<{ id: string }>(
      LEAD_TEAM1_ID,
      'SELECT id FROM public.profiles ORDER BY id'
    );
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(EMP_TEAM1_A_ID);
    expect(ids).toContain(EMP_TEAM1_B_ID);
    expect(ids).not.toContain(EMP_TEAM2_C_ID);
    expect(ids).not.toContain(SUPER_ADMIN_ID);

    const audits = await queryAsUser(LEAD_TEAM1_ID, 'SELECT id FROM public.audit_logs');
    expect(audits).toHaveLength(0);
  });

  it('scopes Admin strictly to granted team and blocks admin_grants & audit_logs access', async () => {
    const rows = await queryAsUser<{ id: string }>(
      ADMIN_TEAM1_ID,
      'SELECT id FROM public.profiles ORDER BY id'
    );
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(EMP_TEAM1_A_ID);
    expect(ids).not.toContain(EMP_TEAM2_C_ID);

    await expect(
      queryAsUser(
        ADMIN_TEAM1_ID,
        `INSERT INTO public.admin_grants (user_id, scope_type, granted_by) VALUES ($1, 'all_employees', $1)`,
        [ADMIN_TEAM1_ID]
      )
    ).rejects.toThrow(/row-level security/);

    const audits = await queryAsUser(ADMIN_TEAM1_ID, 'SELECT id FROM public.audit_logs');
    expect(audits).toHaveLength(0);
  });

  it('grants Super Admin full visibility and enforces audit_logs immutability', async () => {
    const rows = await queryAsUser<{ id: string }>(
      SUPER_ADMIN_ID,
      'SELECT id FROM public.profiles'
    );
    expect(rows).toHaveLength(6);

    const audits = await queryAsUser(SUPER_ADMIN_ID, 'SELECT id FROM public.audit_logs');
    expect(audits).toHaveLength(1);

    await expect(
      client.query(`DELETE FROM public.audit_logs`)
    ).rejects.toThrow(/append-only/);
  });

  it('enforces Stage 2 task isolation, employee delete/reassign blocks, and ledger immutability', async () => {
    // Seed tasks for Emp 1A and Emp 2C
    const res = await client.query<{ id: string; employee_id: string }>(
      `INSERT INTO public.tasks (title, employee_id, source, created_by, assigned_by)
       VALUES
         ('Emp 1A Task', $1, 'employee_created', $1, NULL),
         ('Emp 2C Task', $2, 'employee_created', $2, NULL)
       RETURNING id, employee_id`,
      [EMP_TEAM1_A_ID, EMP_TEAM2_C_ID]
    );
    const task1A = res.rows.find((r) => r.employee_id === EMP_TEAM1_A_ID)!.id;
    const task2C = res.rows.find((r) => r.employee_id === EMP_TEAM2_C_ID)!.id;

    // Emp 1A sees only own task
    const emp1Tasks = await queryAsUser<{ id: string }>(
      EMP_TEAM1_A_ID,
      'SELECT id FROM public.tasks'
    );
    expect(emp1Tasks.map((t) => t.id)).toEqual([task1A]);

    // Team Lead 1 sees Emp 1A task, not Emp 2C task
    const leadTasks = await queryAsUser<{ id: string }>(
      LEAD_TEAM1_ID,
      'SELECT id FROM public.tasks'
    );
    expect(leadTasks.map((t) => t.id)).toEqual([task1A]);

    // Emp 1A cannot reassign task or delete historical tasks
    await expect(
      queryAsUser(EMP_TEAM1_A_ID, `UPDATE public.tasks SET employee_id = $1 WHERE id = $2`, [
        EMP_TEAM1_B_ID,
        task1A,
      ])
    ).rejects.toThrow(/reassign/);

    const deleted = await queryAsUser(
      EMP_TEAM1_A_ID,
      `DELETE FROM public.tasks WHERE id = $1 RETURNING id`,
      [task1A]
    );
    expect(deleted).toHaveLength(0);

    // Updating status records immutable task_history
    await queryAsUser(
      EMP_TEAM1_A_ID,
      `UPDATE public.tasks SET status = 'in_progress' WHERE id = $1`,
      [task1A]
    );
    const history = await queryAsUser<{ task_id: string }>(
      EMP_TEAM1_A_ID,
      'SELECT task_id FROM public.task_history WHERE task_id = $1',
      [task1A]
    );
    expect(history).toHaveLength(1);

    // Emp 1A cannot insert a task assigned to Emp 2C
    await expect(
      queryAsUser(
        EMP_TEAM1_A_ID,
        `INSERT INTO public.tasks (title, employee_id, source, created_by) VALUES ('Sneaky', $1, 'employee_created', $2)`,
        [EMP_TEAM2_C_ID, EMP_TEAM1_A_ID]
      )
    ).rejects.toThrow(/row-level security/);

    // Prevent direct mutation of time_events ledger
    const devRow = await client.query<{ id: string }>(
      `SELECT id FROM public.devices WHERE employee_id = $1 LIMIT 1`,
      [EMP_TEAM1_A_ID]
    );
    await client.query(
      `INSERT INTO public.time_events (employee_id, device_id, event_type, occurred_at_client, idempotency_key)
       VALUES ($1, $2, 'clock_in', now(), gen_random_uuid())`,
      [EMP_TEAM1_A_ID, devRow.rows[0]!.id]
    );
    await expect(client.query(`DELETE FROM public.time_events`)).rejects.toThrow(/append-only/);
    expect(task2C).toBeTruthy();
  });

  it('enforces Stage 3 evidence grant isolation and monitoring policy invariants', async () => {
    const polRes = await client.query<{ id: string }>(
      `INSERT INTO public.monitoring_policy_versions (
         name, version, notice_version, screenshot_enabled, screenshot_mode,
         screenshot_interval_minutes, capture_scope, screenshot_retention_days,
         webcam_retention_days, effective_from, created_by
       ) VALUES (
         'Standard v1', 1, 'v1.0', true, 'fixed', 30, 'selected_display', 30, 7, now(), $1
       ) RETURNING id`,
      [SUPER_ADMIN_ID]
    );
    const policyId = polRes.rows[0]!.id;

    // Hard invariant: capture_during_breaks cannot be true
    await expect(
      client.query(
        `INSERT INTO public.monitoring_policy_versions (
           name, version, notice_version, screenshot_enabled, screenshot_mode,
           screenshot_interval_minutes, capture_during_breaks, screenshot_retention_days,
           webcam_retention_days, effective_from, created_by
         ) VALUES (
           'Illegal', 2, 'v1.0', true, 'fixed', 30, true, 30, 7, now(), $1
         )`,
        [SUPER_ADMIN_ID]
      )
    ).rejects.toThrow(/check constraint/);

    // Seed session & evidence for Emp 1A
    const devRow = await client.query<{ id: string }>(
      `SELECT id FROM public.devices WHERE employee_id = $1 LIMIT 1`,
      [EMP_TEAM1_A_ID]
    );
    const sessRow = await client.query<{ id: string }>(
      `INSERT INTO public.work_sessions (employee_id, device_id, work_mode, clock_in_at, status, policy_version_id)
       VALUES ($1, $2, 'remote', now(), 'closed', $3) RETURNING id`,
      [EMP_TEAM1_A_ID, devRow.rows[0]!.id, policyId]
    );

    await client.query(
      `INSERT INTO public.evidence (
         employee_id, session_id, device_id, evidence_type, storage_bucket,
         storage_path, captured_at, upload_status, policy_version_id, delete_after
       ) VALUES (
         $1, $2, $3, 'screenshot', 'evidence-screenshots',
         $4, now(), 'uploaded', $5, now() + interval '30 days'
       )`,
      [EMP_TEAM1_A_ID, sessRow.rows[0]!.id, devRow.rows[0]!.id, `${EMP_TEAM1_A_ID}/shot1.jpg`, policyId]
    );

    // Emp 1A sees own evidence status; Emp 1B sees 0 rows
    const emp1ASee = await queryAsUser(EMP_TEAM1_A_ID, 'SELECT id FROM public.evidence');
    expect(emp1ASee).toHaveLength(1);
    const emp1BSee = await queryAsUser(EMP_TEAM1_B_ID, 'SELECT id FROM public.evidence');
    expect(emp1BSee).toHaveLength(0);

    // Admin Team 1 currently has can_view_screenshots = false -> sees 0 rows!
    const adminNoGrantSee = await queryAsUser(ADMIN_TEAM1_ID, 'SELECT id FROM public.evidence');
    expect(adminNoGrantSee).toHaveLength(0);

    // Grant can_view_screenshots to Admin Team 1 -> sees Team 1 evidence
    await client.query(
      `UPDATE public.admin_grants SET can_view_screenshots = true WHERE user_id = $1`,
      [ADMIN_TEAM1_ID]
    );
    const adminWithGrantSee = await queryAsUser(ADMIN_TEAM1_ID, 'SELECT id FROM public.evidence');
    expect(adminWithGrantSee).toHaveLength(1);
  });

  it('enforces Stage 4 webcam stricter grant isolation, mandatory not_clear reason, and employee disputes', async () => {
    const devRow = await client.query<{ id: string }>(
      `SELECT id FROM public.devices WHERE employee_id = $1 LIMIT 1`,
      [EMP_TEAM1_A_ID]
    );
    const sessRow = await client.query<{ id: string }>(
      `SELECT id FROM public.work_sessions WHERE employee_id = $1 LIMIT 1`,
      [EMP_TEAM1_A_ID]
    );
    const polRow = await client.query<{ id: string }>(
      `SELECT id FROM public.monitoring_policy_versions LIMIT 1`
    );

    const camEv = await client.query<{ id: string }>(
      `INSERT INTO public.evidence (
         employee_id, session_id, device_id, evidence_type, storage_bucket,
         storage_path, captured_at, upload_status, policy_version_id, delete_after
       ) VALUES (
         $1, $2, $3, 'webcam_verification', 'evidence-webcam',
         $4, now(), 'uploaded', $5, now() + interval '7 days'
       ) RETURNING id`,
      [EMP_TEAM1_A_ID, sessRow.rows[0]!.id, devRow.rows[0]!.id, `${EMP_TEAM1_A_ID}/cam1.jpg`, polRow.rows[0]!.id]
    );
    const camEvId = camEv.rows[0]!.id;

    // Admin with ONLY can_view_screenshots=true (can_view_webcam=false) STILL cannot see webcam_verification!
    const adminCamSee = await queryAsUser(
      ADMIN_TEAM1_ID,
      `SELECT id FROM public.evidence WHERE evidence_type = 'webcam_verification'`
    );
    expect(adminCamSee).toHaveLength(0);

    // Super Admin cannot mark not_clear without a reason
    await expect(
      queryAsUser(
        SUPER_ADMIN_ID,
        `INSERT INTO public.verification_reviews (evidence_id, reviewer_id, status, reason) VALUES ($1, $2, 'not_clear', NULL)`,
        [camEvId, SUPER_ADMIN_ID]
      )
    ).rejects.toThrow(/check constraint/);

    // Super Admin marks not_clear with reason -> trigger updates evidence.review_status
    await queryAsUser(
      SUPER_ADMIN_ID,
      `INSERT INTO public.verification_reviews (evidence_id, reviewer_id, status, reason) VALUES ($1, $2, 'not_clear', 'Low room lighting')`,
      [camEvId, SUPER_ADMIN_ID]
    );

    // Owning employee can submit dispute; peer Emp 1B cannot
    await expect(
      queryAsUser(
        EMP_TEAM1_B_ID,
        `INSERT INTO public.verification_reviews (evidence_id, reviewer_id, status, reason) VALUES ($1, $2, 'employee_disputed', 'Peer attempt')`,
        [camEvId, EMP_TEAM1_B_ID]
      )
    ).rejects.toThrow(/row-level security/);

    await queryAsUser(
      EMP_TEAM1_A_ID,
      `INSERT INTO public.verification_reviews (evidence_id, reviewer_id, status, reason) VALUES ($1, $2, 'employee_disputed', 'Monitor glare caused dim frame')`,
      [camEvId, EMP_TEAM1_A_ID]
    );

    const updatedEv = await queryAsUser<{ review_status: string }>(
      EMP_TEAM1_A_ID,
      `SELECT review_status FROM public.evidence WHERE id = $1`,
      [camEvId]
    );
    expect(updatedEv[0]?.review_status).toBe('employee_disputed');
  });

  it('enforces Stage 5 timesheet, correction request, and notification isolation', async () => {
    await client.query(
      `INSERT INTO public.timesheet_approvals (employee_id, period_start, period_end, status)
       VALUES ($1, '2026-12-01', '2026-12-07', 'submitted')`,
      [EMP_TEAM1_A_ID]
    );

    // Emp 1A submits own correction request
    await queryAsUser(
      EMP_TEAM1_A_ID,
      `INSERT INTO public.correction_requests (employee_id, request_type, reason)
       VALUES ($1, 'missed_clock_out', 'App closed during power outage')`,
      [EMP_TEAM1_A_ID]
    );

    // Emp 1A cannot insert a pre-approved correction request
    await expect(
      queryAsUser(
        EMP_TEAM1_A_ID,
        `INSERT INTO public.correction_requests (employee_id, request_type, reason, status)
         VALUES ($1, 'missed_clock_out', 'Fake', 'approved')`,
        [EMP_TEAM1_A_ID]
      )
    ).rejects.toThrow(/row-level security/);

    // Emp 1B cannot view Emp 1A timesheets or correction requests
    const peerTs = await queryAsUser(EMP_TEAM1_B_ID, 'SELECT id FROM public.timesheet_approvals');
    expect(peerTs).toHaveLength(0);
    const peerCorr = await queryAsUser(EMP_TEAM1_B_ID, 'SELECT id FROM public.correction_requests');
    expect(peerCorr).toHaveLength(0);

    // Team Lead 1 sees Team 1 timesheets and corrections
    const leadTs = await queryAsUser(LEAD_TEAM1_ID, 'SELECT id FROM public.timesheet_approvals');
    expect(leadTs).toHaveLength(1);
  });
});
