# Database Design — Workforce Management & Time Tracking System

**Source of Truth:** [docs/product-requirements.md](product-requirements.md)  
**Database Engine:** PostgreSQL (Supabase)  
**Access Enforcement:** Row Level Security (RLS) on every exposed table (see [docs/rls-matrix.md](rls-matrix.md))

---

## 1. Core Database Standards

1. **Primary Keys:** `uuid` (`gen_random_uuid()`), never sequential integers on user-facing entities (prevents enumeration).
2. **Timestamps:** Always `timestamptz` stored in UTC. Organization/user display conversion (default `Asia/Karachi`) happens in reporting queries and UI layers.
3. **Append-Only Ledger:** `time_events`, `monitoring_policy_versions`, `task_history`, and `audit_logs` are protected by PostgreSQL triggers rejecting `UPDATE` and `DELETE` (except scheduled retention metadata updates where explicitly isolated).
4. **Concurrency & Integrity:** Partial unique indexes prevent duplicate open work sessions and overlapping active task timers at the database layer—not just in UI code.
5. **No Secrets in JSONB:** `metadata` and `details` JSONB columns are strictly validated against Zod schemas in Edge Functions and never store tokens, passwords, or raw image bytes.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    teams ||--o{ profiles : "has members"
    profiles ||--o{ admin_grants : "receives scoped grants"
    profiles ||--o{ devices : "registers"
    profiles ||--o{ employee_schedule_assignments : "assigned"
    work_schedule_templates ||--o{ employee_schedule_assignments : "defines target"
    break_policies ||--o{ work_schedule_templates : "governs breaks"
    teams ||--o{ holidays_and_non_working_days : "optional team scope"

    profiles ||--o{ work_sessions : "works"
    devices ||--o{ work_sessions : "originates from"
    monitoring_policy_versions ||--o{ work_sessions : "governs"
    work_sessions ||--o{ time_events : "records immutable events"
    work_sessions ||--o{ breaks : "contains"
    work_sessions ||--o{ task_time_entries : "tracks tasks"

    projects ||--o{ tasks : "groups"
    profiles ||--o{ tasks : "assigned to"
    tasks ||--o{ task_history : "audits changes"
    tasks ||--o{ task_time_entries : "timed via"

    profiles ||--o{ consent_records : "accepts or withdraws"
    monitoring_policy_versions ||--o{ consent_records : "versioned against"
    work_sessions ||--o{ evidence : "attaches"
    monitoring_policy_versions ||--o{ evidence : "captured under"
    evidence ||--o{ verification_reviews : "manually reviewed"

    profiles ||--o{ timesheet_approvals : "submits"
    timesheet_approvals ||--o{ correction_requests : "linked to"
    profiles ||--o{ audit_logs : "actor"
    profiles ||--o{ notifications : "receives"
```

---

## 3. Complete Table Specifications

### 3.1 Organization, Identity, Teams & Scoped Grants

#### `organizations`
Single-tenant organization settings (extensible for multi-org later).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, default `gen_random_uuid()` | |
| `name` | `text` | NOT NULL | Display name |
| `timezone` | `text` | NOT NULL, default `'Asia/Karachi'` | IANA timezone |
| `min_supported_desktop_version` | `text` | NOT NULL, default `'0.1.0'` | Semver gate for Electron client |
| `clock_in_grace_minutes` | `integer` | NOT NULL, default `0`, CHECK >= 0 | Informational guidance |
| `heartbeat_interval_seconds` | `integer` | NOT NULL, default `60`, CHECK >= 15 | Desktop heartbeat cadence |
| `heartbeat_gap_threshold_seconds` | `integer` | NOT NULL, default `300` | Threshold to flag gap |
| `allow_mid_session_work_mode_change` | `boolean` | NOT NULL, default `false` | Owner policy flag |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `teams`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `name` | `text` | NOT NULL, UNIQUE | |
| `lead_user_id` | `uuid` | FK -> `profiles(id)` NULLABLE | Primary Team Lead |
| `is_active` | `boolean` | NOT NULL, default `true` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `profiles`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, FK -> `auth.users(id)` ON DELETE RESTRICT | Matches Supabase Auth UID |
| `full_name` | `text` | NOT NULL | |
| `email` | `text` | NOT NULL, UNIQUE | |
| `role` | `text` | NOT NULL, CHECK IN (`'super_admin'`, `'admin'`, `'team_lead'`, `'employee'`) | Authoritative RBAC role |
| `team_id` | `uuid` | FK -> `teams(id)` NULLABLE | Assigned team |
| `job_title` | `text` | NULLABLE | |
| `is_active` | `boolean` | NOT NULL, default `true` | Soft deactivation |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Indexes:** `idx_profiles_role`, `idx_profiles_team_id`, `idx_profiles_is_active`.

#### `admin_grants`
Controls granular capabilities for `admin` and `team_lead` users (per spec Section 3 & Section J Q6: which Admins/Team Leads may view screenshots and verification images, and for which scope).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `user_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | Grantee (`admin` or `team_lead`) |
| `scope_type` | `text` | NOT NULL, CHECK IN (`'all_employees'`, `'assigned_team'`, `'specific_team'`) | |
| `team_id` | `uuid` | FK -> `teams(id)` NULLABLE | Required when `scope_type = 'specific_team'` |
| `can_view_screenshots` | `boolean` | NOT NULL, default `false` | Explicit evidence permission |
| `can_view_webcam` | `boolean` | NOT NULL, default `false` | Stricter webcam permission |
| `can_manage_employees` | `boolean` | NOT NULL, default `false` | Create/edit employees (never Super Admin/Admin) |
| `can_approve_timesheets` | `boolean` | NOT NULL, default `true` | |
| `can_export_reports` | `boolean` | NOT NULL, default `true` | |
| `granted_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | Must be `super_admin` |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `revoked_at` | `timestamptz` | NULLABLE | |

---

### 3.2 Flexible Schedules, Break Policies & Holidays

#### `break_policies`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `name` | `text` | NOT NULL | e.g., "Standard Flexible Break" |
| `min_break_minutes` | `integer` | NOT NULL, default `0`, CHECK >= 0 | |
| `max_break_minutes` | `integer` | NOT NULL, default `60`, CHECK >= `min_break_minutes` | |
| `counts_toward_work_target` | `boolean` | NOT NULL, default `false` | Parameterized paid vs unpaid break |
| `allowed_break_types` | `text[]` | NOT NULL, default `ARRAY['meal','short_rest','prayer','personal']` | |
| `created_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `work_schedule_templates`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `name` | `text` | NOT NULL | e.g., "40h Flexible Hybrid" |
| `timezone` | `text` | NOT NULL, default `'Asia/Karachi'` | |
| `work_days` | `smallint[]` | NOT NULL | ISO weekday numbers `1..7` (e.g., `{1,2,3,4,5}`) |
| `target_minutes_per_day` | `integer` | NULLABLE, CHECK > 0 | Nullable if weekly-only target |
| `target_minutes_per_week` | `integer` | NOT NULL, CHECK > 0 | e.g., `2400` for 40h |
| `core_hours_start` | `time` | NULLABLE | Optional collaboration window start |
| `core_hours_end` | `time` | NULLABLE | Optional collaboration window end |
| `break_policy_id` | `uuid` | NOT NULL, FK -> `break_policies(id)` | |
| `effective_from` | `date` | NOT NULL | |
| `effective_to` | `date` | NULLABLE | |
| `created_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `employee_schedule_assignments`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `schedule_template_id` | `uuid` | NOT NULL, FK -> `work_schedule_templates(id)` | |
| `effective_from` | `date` | NOT NULL | |
| `effective_to` | `date` | NULLABLE | Open-ended if NULL |
| `assigned_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Constraint:** `EXCLUDE USING gist (employee_id WITH =, daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&)` prevents overlapping schedule assignments for the same employee.

#### `holidays_and_non_working_days`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `holiday_date` | `date` | NOT NULL | Local org date |
| `label` | `text` | NOT NULL | e.g., "Eid ul-Fitr" |
| `team_id` | `uuid` | FK -> `teams(id)` NULLABLE | NULL = organization-wide |
| `created_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

---

### 3.3 Devices, Work Sessions, Append-Only Time Events & Breaks

#### `devices`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `device_fingerprint_hash` | `text` | NOT NULL | SHA-256 hardware/install identifier |
| `device_name` | `text` | NOT NULL | Hostname label |
| `platform` | `text` | NOT NULL, CHECK IN (`'win32'`) | Windows 10/11 |
| `os_version` | `text` | NOT NULL | e.g., `10.0.22631` |
| `app_version` | `text` | NOT NULL | Current Electron app version |
| `last_seen_at` | `timestamptz` | NOT NULL, default `now()` | Updated on heartbeat |
| `status` | `text` | NOT NULL, CHECK IN (`'active'`, `'revoked'`) | |
| `revoked_at` | `timestamptz` | NULLABLE | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Unique Index:** `UNIQUE (employee_id, device_fingerprint_hash)`.

#### `work_sessions`
Materialized session projection updated by `sync-events` from `time_events`.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `device_id` | `uuid` | NOT NULL, FK -> `devices(id)` | |
| `work_mode` | `text` | NOT NULL, CHECK IN (`'office'`, `'remote'`, `'other'`) | Hybrid work mode |
| `clock_in_at` | `timestamptz` | NOT NULL | Authoritative server timestamp |
| `clock_out_at` | `timestamptz` | NULLABLE | |
| `status` | `text` | NOT NULL, CHECK IN (`'active'`, `'on_break'`, `'closed'`, `'needs_review'`) | |
| `clock_out_note` | `text` | NULLABLE | Required if clocked out with active task |
| `policy_version_id` | `uuid` | NOT NULL, FK -> `monitoring_policy_versions(id)` | Policy active at session start |
| `last_heartbeat_at` | `timestamptz` | NOT NULL | Used for live `offline/heartbeat_missing` display |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Critical Partial Unique Index:** `CREATE UNIQUE INDEX uq_one_open_session_per_employee ON work_sessions (employee_id) WHERE status IN ('active', 'on_break');`
- **Indexes:** `idx_work_sessions_emp_clockin (employee_id, clock_in_at DESC)`, `idx_work_sessions_status (status)`.

#### `time_events` (Immutable Append-Only Ledger)

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `session_id` | `uuid` | FK -> `work_sessions(id)` NULLABLE | |
| `device_id` | `uuid` | NOT NULL, FK -> `devices(id)` | |
| `event_type` | `text` | NOT NULL, CHECK IN (`'clock_in'`, `'clock_out'`, `'work_mode_changed'`, `'break_start'`, `'break_end'`, `'task_start'`, `'task_pause'`, `'task_stop'`, `'heartbeat'`, `'heartbeat_missed'`, `'app_offline'`, `'app_online'`, `'screen_locked'`, `'screen_unlocked'`, `'sensitive_pause_start'`, `'sensitive_pause_end'`, `'admin_adjustment'`) | |
| `occurred_at_client` | `timestamptz` | NOT NULL | Preserved local event timestamp |
| `received_at_server` | `timestamptz` | NOT NULL, default `now()` | Authoritative server receipt timestamp |
| `metadata` | `jsonb` | NOT NULL, default `'{}'::jsonb` | Strictly schema-validated |
| `idempotency_key` | `uuid` | NOT NULL | Prevents duplicate retries |
| `anomaly_flags` | `text[]` | NOT NULL, default `ARRAY[]::text[]` | e.g., `{'clock_skew_gt_120s'}` |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Unique Index:** `UNIQUE (employee_id, idempotency_key)`
- **Indexes:** `idx_time_events_session_seq (session_id, received_at_server ASC)`, `idx_time_events_emp_time (employee_id, received_at_server DESC)`.
- **Immutability Trigger:** `BEFORE UPDATE OR DELETE ON time_events` raises exception `'time_events is append-only'`.

#### `breaks`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `session_id` | `uuid` | NOT NULL, FK -> `work_sessions(id)` | |
| `break_type` | `text` | NOT NULL, default `'short_rest'` | |
| `started_at` | `timestamptz` | NOT NULL | Server timestamp |
| `ended_at` | `timestamptz` | NULLABLE | Closed on `break_end` or `clock_out` |
| `duration_seconds` | `integer` | NULLABLE, CHECK >= 0 | Reconciled on close |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Partial Unique Index:** `UNIQUE (session_id) WHERE ended_at IS NULL` (at most one active break per session).

---

### 3.4 Projects, Tasks, Task History & Task Timers

#### `projects`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `name` | `text` | NOT NULL | |
| `client_name` | `text` | NULLABLE | |
| `is_active` | `boolean` | NOT NULL, default `true` | |
| `created_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `tasks`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `title` | `text` | NOT NULL | |
| `description` | `text` | NULLABLE | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | Assignee |
| `project_id` | `uuid` | FK -> `projects(id)` NULLABLE | |
| `priority` | `text` | NOT NULL, default `'normal'`, CHECK IN (`'low'`, `'normal'`, `'high'`, `'urgent'`) | |
| `status` | `text` | NOT NULL, default `'todo'`, CHECK IN (`'todo'`, `'in_progress'`, `'blocked'`, `'completed'`) | |
| `source` | `text` | NOT NULL, CHECK IN (`'employee_created'`, `'manager_assigned'`) | |
| `assigned_by` | `uuid` | FK -> `profiles(id)` NULLABLE | NULL if self-created |
| `created_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `estimate_minutes` | `integer` | NULLABLE, CHECK > 0 | |
| `due_at` | `timestamptz` | NULLABLE | |
| `blocked_reason` | `text` | NULLABLE | Required if `status = 'blocked'` |
| `completion_note` | `text` | NULLABLE | |
| `completed_at` | `timestamptz` | NULLABLE | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `task_history` (Immutable)
Records manager/employee edits to `title`, `employee_id` (assignee), `due_at`, `estimate_minutes`, `priority`, and `status`.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `task_id` | `uuid` | NOT NULL, FK -> `tasks(id)` | |
| `actor_user_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `changed_fields` | `jsonb` | NOT NULL | `{ field: { old, new } }` |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `task_time_entries`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `task_id` | `uuid` | NOT NULL, FK -> `tasks(id)` | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `session_id` | `uuid` | NOT NULL, FK -> `work_sessions(id)` | |
| `started_at` | `timestamptz` | NOT NULL | |
| `ended_at` | `timestamptz` | NULLABLE | |
| `duration_seconds` | `integer` | NULLABLE, CHECK >= 0 | |
| `stop_reason` | `text` | NULLABLE | e.g., `'paused'`, `'break_started'`, `'clock_out'`, `'completed'` |
| `is_locked` | `boolean` | NOT NULL, default `false` | Locked once timesheet approved |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Critical Partial Unique Index (No-Overlap Rule):** `CREATE UNIQUE INDEX uq_one_active_task_timer_per_employee ON task_time_entries (employee_id) WHERE ended_at IS NULL;`

---

### 3.5 Monitoring Policies, Consent, Evidence & Verification

#### `monitoring_policy_versions` (Immutable Snapshots)
Changes never mutate existing rows or apply retroactively to already-closed intervals.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `name` | `text` | NOT NULL | e.g., "Company Standard Hybrid Policy v2" |
| `version` | `integer` | NOT NULL | Monotonic policy version |
| `notice_version` | `text` | NOT NULL | Matches written monitoring notice version |
| `screenshot_enabled` | `boolean` | NOT NULL, default `true` | |
| `screenshot_mode` | `text` | NOT NULL, CHECK IN (`'fixed'`, `'randomized'`) | |
| `screenshot_interval_minutes` | `integer` | NULLABLE, CHECK BETWEEN 5 AND 180 | Used when `fixed` |
| `random_min_interval_minutes` | `integer` | NULLABLE, CHECK >= 5 | Used when `randomized` |
| `random_max_interval_minutes` | `integer` | NULLABLE, CHECK >= `random_min_interval_minutes` | Used when `randomized` |
| `capture_scope` | `text` | NOT NULL, default `'selected_display'`, CHECK IN (`'selected_display'`, `'all_displays'`) | |
| `capture_during_breaks` | `boolean` | NOT NULL, default `false`, CHECK (`capture_during_breaks = false`) | Hard DB invariant |
| `capture_outside_active_session` | `boolean` | NOT NULL, default `false`, CHECK (`capture_outside_active_session = false`) | Hard DB invariant |
| `webcam_enabled` | `boolean` | NOT NULL, default `false` | |
| `webcam_interval_minutes` | `integer` | NULLABLE, CHECK >= 15 | Separate webcam cadence |
| `screenshot_retention_days` | `integer` | NOT NULL, CHECK BETWEEN 1 AND 365 | Pending owner approval |
| `webcam_retention_days` | `integer` | NOT NULL, CHECK BETWEEN 1 AND 90 | Shorter than screenshots |
| `effective_from` | `timestamptz` | NOT NULL | Never retroactive |
| `superseded_at` | `timestamptz` | NULLABLE | Set only when newer version published |
| `created_by` | `uuid` | NOT NULL, FK -> `profiles(id)` | Must be `super_admin` |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `consent_records`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `device_id` | `uuid` | NOT NULL, FK -> `devices(id)` | |
| `consent_type` | `text` | NOT NULL, CHECK IN (`'monitoring_notice'`, `'webcam_verification'`) | |
| `notice_version` | `text` | NOT NULL | |
| `policy_version_id` | `uuid` | NOT NULL, FK -> `monitoring_policy_versions(id)` | |
| `status` | `text` | NOT NULL, CHECK IN (`'accepted'`, `'consent_not_granted'`, `'withdrawn'`) | |
| `accepted_at` | `timestamptz` | NULLABLE | |
| `withdrawn_at` | `timestamptz` | NULLABLE | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `evidence` (Metadata Only; Image Bytes in Private Storage)

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `session_id` | `uuid` | NOT NULL, FK -> `work_sessions(id)` | |
| `device_id` | `uuid` | NOT NULL, FK -> `devices(id)` | |
| `evidence_type` | `text` | NOT NULL, CHECK IN (`'screenshot'`, `'webcam_verification'`) | |
| `storage_bucket` | `text` | NOT NULL, CHECK IN (`'evidence-screenshots'`, `'evidence-webcam'`) | Isolated buckets |
| `storage_path` | `text` | NULLABLE, UNIQUE | `<employee_id>/<session_id>/<evidence_id>.webp` |
| `mime_type` | `text` | NULLABLE | `image/webp` or `image/jpeg` |
| `byte_size` | `integer` | NULLABLE, CHECK > 0 | |
| `captured_at` | `timestamptz` | NOT NULL | |
| `upload_status` | `text` | NOT NULL, CHECK IN (`'pending'`, `'uploaded'`, `'failed'`, `'skipped'`) | |
| `failure_reason` | `text` | NULLABLE | e.g., `permission_denied`, `offline`, `sensitive_pause` |
| `policy_version_id` | `uuid` | NOT NULL, FK -> `monitoring_policy_versions(id)` | |
| `review_status` | `text` | NOT NULL, default `'pending'`, CHECK IN (`'pending'`, `'verified'`, `'not_clear'`, `'not_available'`, `'employee_disputed'`) | |
| `delete_after` | `timestamptz` | NOT NULL | Computed from policy retention days |
| `deleted_at` | `timestamptz` | NULLABLE | Populated by retention cleanup job |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Indexes:** `idx_evidence_emp_captured (employee_id, captured_at DESC)`, `idx_evidence_retention (delete_after) WHERE deleted_at IS NULL`, `idx_evidence_review (evidence_type, review_status)`.

#### `verification_reviews`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `evidence_id` | `uuid` | NOT NULL, FK -> `evidence(id)` | |
| `reviewer_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | Admin/Team Lead/Super Admin or Employee on dispute |
| `status` | `text` | NOT NULL, CHECK IN (`'pending'`, `'verified'`, `'not_clear'`, `'not_available'`, `'employee_disputed'`) | |
| `reason` | `text` | NULLABLE | CHECK (`status <> 'not_clear' OR length(trim(reason)) > 0`) |
| `reviewed_at` | `timestamptz` | NOT NULL, default `now()` | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

---

### 3.6 Timesheets, Corrections, Notifications & Audit Logs

#### `timesheet_approvals`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `period_start` | `date` | NOT NULL | |
| `period_end` | `date` | NOT NULL, CHECK >= `period_start` | |
| `timezone` | `text` | NOT NULL, default `'Asia/Karachi'` | Explicit report timezone |
| `recorded_work_seconds` | `integer` | NOT NULL, default `0` | Reconciled from `time_events` |
| `recorded_break_seconds` | `integer` | NOT NULL, default `0` | |
| `target_work_seconds` | `integer` | NOT NULL, default `0` | From employee's schedule assignment |
| `submitted_at` | `timestamptz` | NULLABLE | |
| `reviewed_by` | `uuid` | FK -> `profiles(id)` NULLABLE | |
| `reviewed_at` | `timestamptz` | NULLABLE | |
| `status` | `text` | NOT NULL, default `'draft'`, CHECK IN (`'draft'`, `'submitted'`, `'approved'`, `'rejected'`) | |
| `review_note` | `text` | NULLABLE | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Unique Index:** `UNIQUE (employee_id, period_start, period_end)`.

#### `correction_requests`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `employee_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `session_id` | `uuid` | FK -> `work_sessions(id)` NULLABLE | |
| `timesheet_id` | `uuid` | FK -> `timesheet_approvals(id)` NULLABLE | |
| `request_type` | `text` | NOT NULL, CHECK IN (`'missed_clock_out'`, `'missed_clock_in'`, `'break_adjustment'`, `'task_time_adjustment'`, `'work_mode_correction'`) | |
| `requested_payload` | `jsonb` | NOT NULL | Proposed timestamp/duration details |
| `reason` | `text` | NOT NULL | Mandatory employee explanation |
| `status` | `text` | NOT NULL, default `'pending'`, CHECK IN (`'pending'`, `'approved'`, `'rejected'`) | |
| `reviewed_by` | `uuid` | FK -> `profiles(id)` NULLABLE | |
| `reviewed_at` | `timestamptz` | NULLABLE | |
| `review_note` | `text` | NULLABLE | |
| `resulting_event_id` | `uuid` | FK -> `time_events(id)` NULLABLE | Points to appended `admin_adjustment` |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `notifications`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `recipient_user_id` | `uuid` | NOT NULL, FK -> `profiles(id)` | |
| `notification_type` | `text` | NOT NULL | e.g., `task_assigned`, `timesheet_rejected`, `correction_reviewed` |
| `title` | `text` | NOT NULL | |
| `body` | `text` | NOT NULL | |
| `metadata` | `jsonb` | NOT NULL, default `'{}'::jsonb` | |
| `read_at` | `timestamptz` | NULLABLE | |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

#### `audit_logs` (Immutable Append-Only)

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `actor_user_id` | `uuid` | FK -> `profiles(id)` NULLABLE | NULL only for system cron (`retention-cleanup`) |
| `action` | `text` | NOT NULL | e.g., `evidence_viewed`, `policy_published`, `role_changed`, `admin_adjustment` |
| `target_type` | `text` | NOT NULL | Table/resource type |
| `target_id` | `uuid` | NULLABLE | Resource UUID |
| `details` | `jsonb` | NOT NULL, default `'{}'::jsonb` | Before/after values, IP/user-agent if security event |
| `created_at` | `timestamptz` | NOT NULL, default `now()` | |

- **Indexes:** `idx_audit_logs_created (created_at DESC)`, `idx_audit_logs_actor (actor_user_id, created_at DESC)`, `idx_audit_logs_target (target_type, target_id)`.
- **Immutability Trigger:** Blocks `UPDATE` and `DELETE`.

---

## 4. Database Views & SQL Helper Functions

- `auth_user_role()`: `SECURITY DEFINER STABLE` function returning `profiles.role` for `auth.uid()` (with `SET search_path = public`).
- `auth_user_team_id()`: `SECURITY DEFINER STABLE` function returning `profiles.team_id` for `auth.uid()`.
- `is_team_lead_of(target_employee_id uuid)`: returns `true` iff caller is `team_lead` and `target_employee_id` belongs to a team where caller is `teams.lead_user_id` or shares caller's `team_id` (see [docs/open-decisions.md](open-decisions.md) for Team Lead multi-team mapping confirmation).
- `has_evidence_grant(target_employee_id uuid, evidence_kind text)`: verifies `super_admin` OR active `admin_grants` row matching team scope and `can_view_screenshots` / `can_view_webcam`.
- `reconcile_employee_period(p_employee_id uuid, p_start date, p_end date, p_tz text)`: deterministic SQL function summarizing `work_sessions`, `breaks`, `time_events`, `holidays_and_non_working_days`, and `employee_schedule_assignments` so reports and timesheets reconcile identically.
