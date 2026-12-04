# Role-Based Access Control & Supabase RLS Matrix

**Source of Truth:** [docs/product-requirements.md](product-requirements.md)  
**Database Schema:** [docs/database-design.md](database-design.md)  

---

## 1. Core Security & Authorization Rules

1. **RLS Enabled Everywhere:** `ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;` and `FORCE ROW LEVEL SECURITY` on every exposed public table.
2. **Trusted Identity & Role Source:**
   - RLS helper `public.auth_user_role()` reads `profiles.role` (and verifies `profiles.is_active = true`) keyed strictly by `auth.uid()`.
   - Never trust `user_metadata` (which users can edit via Supabase Auth client APIs) or client-supplied `employee_id`, `role`, or `team_id` fields.
3. **Privilege Escalation Prevention:**
   - `profiles.role` and `profiles.is_active` cannot be updated by `employee`, `team_lead`, or `admin` directly via PostgREST.
   - `admin` cannot create `super_admin` or `admin` accounts, promote themselves, or modify `admin_grants` or `monitoring_policy_versions`.
   - Only `super_admin` (via `manage-user` / `publish-policy` Edge Functions) can manage Admin accounts, grants, and global monitoring policies.
4. **Scoped Grants for Admin & Team Lead:**
   - Per spec Section 3 & Section J Q6, `admin` and `team_lead` visibility over employees and evidence is governed by `admin_grants` (`scope_type`: `all_employees` | `assigned_team` | `specific_team`; `can_view_screenshots`; `can_view_webcam`; `can_manage_employees`; `can_approve_timesheets`).
5. **Append-Only Enforcement:**
   - Direct `UPDATE` / `DELETE` on `time_events`, `monitoring_policy_versions`, `task_history`, and `audit_logs` is denied to all client roles via both RLS and PostgreSQL `BEFORE UPDATE OR DELETE` triggers.

---

## 2. Table-by-Table RLS Permission Matrix

Legend:
- **ALL** = Unrestricted within organization
- **GRANT** = Allowed only if active `admin_grants` matches scope/capability
- **TEAM** = Allowed only for employees in teams led by / assigned to the Team Lead
- **OWN** = Allowed only where `employee_id = auth.uid()` (or `id = auth.uid()`)
- **EDGE** = Direct table write blocked from PostgREST; executed only via validated Edge Function
- **NO** = Explicitly denied

| Table | Super Admin | Admin | Team Lead | Employee |
|---|---|---|---|---|
| `organizations` | `SELECT`, `UPDATE` (via Edge) | `SELECT` | `SELECT` | `SELECT` (safe public settings only) |
| `teams` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | `SELECT`, `INSERT`/`UPDATE` (if `can_manage_employees`) | `SELECT` (own/led teams) | `SELECT` (own team only) |
| `profiles` | `SELECT` ALL; `INSERT`/`UPDATE` via `manage-user` Edge | `SELECT` scoped by grant; `INSERT`/`UPDATE` employees only via `manage-user` (never role >= admin) | `SELECT` TEAM + OWN | `SELECT` OWN (limited self-update: display prefs only; never `role`/`team_id`/`is_active`) |
| `admin_grants` | `SELECT`, `INSERT`, `UPDATE` (revoke) | `SELECT` OWN grants only | `SELECT` OWN grants only | **NO** |
| `break_policies` | `SELECT`, `INSERT`, `UPDATE` | `SELECT` | `SELECT` | `SELECT` |
| `work_schedule_templates` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`/`UPDATE` (if granted) | `SELECT` | `SELECT` (assigned templates) |
| `employee_schedule_assignments` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`/`UPDATE` (GRANT) | `SELECT` TEAM + OWN | `SELECT` OWN |
| `holidays_and_non_working_days` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | `SELECT`, `INSERT`/`UPDATE` (GRANT) | `SELECT` | `SELECT` (org + own team) |
| `devices` | `SELECT`, `UPDATE` (revoke) | `SELECT` (GRANT) | `SELECT` TEAM + OWN | `SELECT` OWN; `INSERT`/`UPDATE` via `register-device` Edge |
| `projects` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT` (optional—see Open Decisions) | `SELECT` (active projects) |
| `work_sessions` | `SELECT` ALL; `INSERT`/`UPDATE` via Edge | `SELECT` (GRANT) | `SELECT` TEAM + OWN | `SELECT` OWN; mutations via `sync-events` Edge |
| `time_events` | `SELECT` ALL; `INSERT` (`admin_adjustment`) via Edge | `SELECT` (GRANT); `INSERT` (`admin_adjustment`) via Edge | `SELECT` TEAM + OWN | `SELECT` OWN; `INSERT` via `sync-events` Edge |
| `breaks` | `SELECT` ALL | `SELECT` (GRANT) | `SELECT` TEAM + OWN | `SELECT` OWN; mutations via `sync-events` Edge |
| `tasks` | `SELECT`, `INSERT`, `UPDATE` ALL | `SELECT`, `INSERT`, `UPDATE` (GRANT) | `SELECT`, `INSERT`, `UPDATE` TEAM + OWN | `SELECT` OWN; `INSERT` OWN (`source='employee_created'`); `UPDATE` OWN status/progress/note only; **NO DELETE** |
| `task_history` | `SELECT` ALL; `INSERT` via trigger/Edge | `SELECT` (GRANT) | `SELECT` TEAM + OWN | `SELECT` OWN |
| `task_time_entries` | `SELECT` ALL | `SELECT` (GRANT) | `SELECT` TEAM + OWN | `SELECT` OWN; mutations via `sync-events` Edge; **NO UPDATE/DELETE when `is_locked=true`** |
| `monitoring_policy_versions` | `SELECT`; `INSERT` via `publish-policy` Edge | `SELECT` | `SELECT` | `SELECT` (active & historical policies applicable to own sessions) |
| `consent_records` | `SELECT` ALL | `SELECT` (GRANT) | `SELECT` TEAM (status only) | `SELECT` OWN; `INSERT`/`UPDATE` OWN (`accepted`/`withdrawn`) |
| `evidence` (metadata) | `SELECT` ALL | `SELECT` (only if `can_view_screenshots` / `can_view_webcam` grant for scope) | `SELECT` TEAM (only if grant enabled; otherwise status summary via Edge/RPC) | `SELECT` OWN metadata/capture status (`upload_status`, `review_status`, `captured_at`) |
| `verification_reviews` | `SELECT`, `INSERT` (via Edge) | `SELECT`, `INSERT` (if `can_view_webcam` grant) | `SELECT`, `INSERT` TEAM (only if `can_view_webcam` grant) | `SELECT` OWN; `INSERT` (`employee_disputed` note on OWN evidence) |
| `timesheet_approvals` | `SELECT`, `UPDATE` via `reconcile-timesheet` | `SELECT`, `UPDATE` (GRANT + `can_approve_timesheets`) | `SELECT`, `UPDATE` TEAM (if `can_approve_timesheets`) | `SELECT` OWN; `INSERT`/`UPDATE` (`draft` -> `submitted`) via `reconcile-timesheet` |
| `correction_requests` | `SELECT`, `UPDATE` via Edge | `SELECT`, `UPDATE` (GRANT) | `SELECT`, `UPDATE` TEAM (if granted) | `SELECT` OWN; `INSERT` OWN |
| `notifications` | `SELECT` OWN | `SELECT` OWN; `UPDATE` OWN (`read_at`) | `SELECT` OWN; `UPDATE` OWN (`read_at`) | `SELECT` OWN; `UPDATE` OWN (`read_at`) |
| `audit_logs` | `SELECT` ALL; `INSERT` via Edge/triggers only | **NO** (unless explicitly granted read-only audit scope—see Open Decisions) | **NO** | **NO** |

---

## 3. Supabase Storage Bucket Access Matrix

Both buckets are configured with `public = false` and MIME/size limits enforced at upload confirmation.

| Bucket | Direct Client `SELECT` | Direct Client `INSERT` | Direct Client `DELETE` | Actual Access Mechanism |
|---|---|---|---|---|
| `evidence-screenshots` | **NO** | **NO** (only via signed upload URL) | **NO** | Upload: `request-upload-url` Edge verifies active non-break session -> returns 120s signed upload URL. Read: `get-evidence-view-url` Edge verifies `super_admin` or `admin_grants.can_view_screenshots` + scope -> logs `audit_logs` -> returns 60s signed read URL. |
| `evidence-webcam` | **NO** | **NO** (only via signed upload URL) | **NO** | Upload: `request-upload-url` Edge verifies active session + `consent_records` accepted -> returns 120s signed upload URL. Read: `get-evidence-view-url` Edge verifies `super_admin` or `admin_grants.can_view_webcam` + scope -> logs `audit_logs` -> returns 60s signed read URL. |

> **Why no direct Storage RLS `SELECT`?**  
> Supabase Storage RLS alone does not create an `audit_logs` record when an admin views or downloads an image. Routing every evidence view through `get-evidence-view-url` guarantees that **authorization + mandatory audit logging** happen atomically before a short-lived signed URL is issued.

---

## 4. Concrete RLS Policy Design Patterns

### 4.1 Safe Helper Functions (`SECURITY DEFINER`)

```sql
CREATE OR REPLACE FUNCTION public.auth_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles
  WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.can_access_employee(target_employee_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    target_employee_id = auth.uid()
    OR public.auth_user_role() = 'super_admin'
    OR EXISTS (
      SELECT 1
      FROM public.admin_grants g
      JOIN public.profiles target_p ON target_p.id = target_employee_id
      LEFT JOIN public.teams t ON t.id = target_p.team_id
      WHERE g.user_id = auth.uid()
        AND g.revoked_at IS NULL
        AND (
          (g.scope_type = 'all_employees' AND public.auth_user_role() = 'admin')
          OR (g.scope_type = 'specific_team' AND g.team_id = target_p.team_id)
          OR (g.scope_type = 'assigned_team' AND t.lead_user_id = auth.uid())
        )
    );
$$;
```

### 4.2 Column-Level Mutation Guard on `tasks` for Employees

Employees can create tasks (`source = 'employee_created'`, `employee_id = auth.uid()`, `created_by = auth.uid()`) and update progress (`status`, `blocked_reason`, `completion_note`, `completed_at`), **but cannot reassign tasks (`employee_id`) or rewrite `source`/`created_by`/`assigned_by`**. A `BEFORE UPDATE` trigger enforces column immutability when `auth_user_role() = 'employee'`.

---

## 5. Mandatory Automated RLS & Isolation Test Cases

Every Stage 1+ CI run must execute these automated tests against a real PostgreSQL instance:

1. **Cross-Employee Isolation:** Employee A `SELECT`/`INSERT`/`UPDATE`/`DELETE` against Employee B's `tasks`, `work_sessions`, `time_events`, `evidence`, `consent_records`, `timesheet_approvals` -> 0 rows / denied.
2. **Team Lead Boundary:** Team Lead of Team X queries employees in Team Y -> 0 rows / denied.
3. **Role Escalation Attempt:** Employee or Admin calls PostgREST `PATCH /profiles` with `{ role: 'super_admin' }` or updates `auth.users.user_metadata` -> RLS blocks mutation; `auth_user_role()` ignores `user_metadata`.
4. **Admin Cannot Create Super Admin / Promote Self:** Admin invokes `manage-user` targeting `role = 'super_admin'` or `role = 'admin'` -> `403 Forbidden`.
5. **Evidence Grant Enforcement:** Admin without `can_view_screenshots` or `can_view_webcam` requests `get-evidence-view-url` -> `403 Forbidden` + logged in `audit_logs`.
6. **Immutability Enforcement:** Any role attempts `UPDATE`/`DELETE` on `time_events`, `audit_logs`, or `monitoring_policy_versions` -> PostgreSQL rejects with exception.
7. **Approved Timesheet Lock:** Employee attempts to alter `task_time_entries` where `is_locked = true` -> rejected.
