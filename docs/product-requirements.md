# Workforce Management & Time Tracking System
## Product Requirements, Technical Architecture & Antigravity Build Guide

**Project type:** Windows employee desktop app + web-based admin dashboard  
**Initial team size:** 15–20 employees  
**Recommended stack:** Electron + React + TypeScript, Supabase/PostgreSQL, Supabase Storage, Vercel  
**Build approach:** Modular MVP, then controlled rollout

---

# 1. Product decision

Build a **hybrid application**:

1. **Employee Windows desktop app** — installed on each employee's Windows PC. Handles login, attendance, task timer, break tracking, scheduled screen capture, and optional consent-based webcam verification.
2. **Admin web dashboard** — browser-based dashboard for managers and administrators. Handles employees, live status, tasks, attendance, screenshots, reports, policies, and permissions.
3. **Cloud backend** — authentication, database, storage, real-time events, audit trail, and server-side scheduling/configuration.

Do not build this as a browser-only app. A browser tab is not a dependable way to capture the full desktop or run a persistent background tracker. Electron gives the React team access to desktop APIs. Keep all privileged operations in Electron's main process and expose a narrow, validated API through preload.

## Why Electron instead of Tauri?

Electron is the recommended first version because the project is React/TypeScript-heavy and desktop capture is a core requirement. Tauri can produce a lighter app, but introduces Rust/native integration work. Reconsider Tauri only if installer size and memory usage become major constraints after the MVP.

# 2. Product principles and privacy requirements

This product must be transparent employee timekeeping, not covert surveillance.

- Give every employee a written monitoring policy before enabling monitoring.
- Explain exactly what is collected: work-session times, tasks, screenshots, and whether webcam verification is enabled.
- Obtain the required notice/consent and OS permissions before screen or camera capture.
- Show a persistent, visible monitoring indicator while capture is enabled.
- Provide a clear pause/break state; do not capture during breaks, clocked-out time, lock screen, or outside configured work hours.
- Never secretly activate a camera, microphone, or screen capture.
- Do not record audio. Webcam feature is still-image verification only, if enabled.
- Do not implement face recognition or automated identity/disciplinary decisions in the MVP. Admins review verification images manually.
- Provide a visible camera-enabled state and a way to revoke camera permission.
- Restrict screenshot/camera access to authorized roles; log every view, download, deletion, and policy change.
- Define retention periods and automatic deletion. Suggested starting policy for discussion: screenshots 30 days, webcam verification images 7 days, audit/security logs 12 months. The business must approve these values and check applicable law/contracts before launch.
- Encrypt data in transit and use private storage buckets. Never expose service-role keys in the desktop app or browser.
- Avoid collecting personal browsing history, keystrokes, passwords, clipboard contents, or unrelated personal files.
- Do not infer productivity from screenshot count alone. Reports should show objective records and allow employees to explain disputed entries.
- Before rollout, obtain local legal advice on Pakistan employment, privacy, consent, and cross-border cloud storage requirements.

# 3. User roles and access control

Use role-based access control (RBAC), enforced in the database with Supabase Row Level Security (RLS), not just hidden UI buttons.

| Role | Permissions |
|---|---|
| Super Admin | Full configuration, all employees, admins, reports, policies, audit logs |
| Admin | Manage assigned/all employees according to grants; review time, tasks and permitted evidence |
| Team Lead | View assigned team, assign/review tasks, approve timesheets |
| Employee | View own profile, clock, tasks, attendance, own evidence status and reports |

Rules:
- Employees can never query another employee's private records.
- Team Leads only see employees assigned to their team.
- Admins cannot promote themselves or create Super Admins.
- Only Super Admin can create/deactivate Admin accounts and change global monitoring policies.
- All sensitive actions require an audit-log entry.
- Never trust `user_id`, `role`, `employee_id`, or team IDs supplied by the client without server-side authorization.

# 4. Employee Windows application

## 4.1 Screens

1. Sign in
2. Today's dashboard
3. Clock in / Clock out
4. Work timer
5. Break controls
6. My tasks
7. Add/edit task
8. My attendance and timesheets
9. My activity timeline
10. Monitoring policy and permission status
11. Settings / sign out

## 4.2 Clock and session behavior

- Employee signs in, then explicitly presses **Clock In**.
- Backend creates a work session with server timestamp.
- Timer displays elapsed time; backend timestamps are authoritative.
- Employee can start, pause, resume, and stop a task timer.
- Employee can start/end a break.
- Clock Out closes the session and requires a reason if active tasks remain.
- Prevent duplicate open sessions for one employee.
- On app restart, reconnect to the existing open session; do not silently create a second session.
- If internet is unavailable, store a minimal signed local event queue and sync later. Mark unsynced events clearly; never silently rewrite server history.
- Detect Windows lock/unlock and app exit as status signals where technically reliable. Do not treat these alone as proof of work or misconduct.
- If the PC sleeps, the app closes, or network disappears, show a gap/heartbeat-missed event rather than inventing active work time.
- Use server-side reconciliation for clock anomalies and retain original event records.

## 4.3 Tasks

Each task should include:
- Title (required)
- Description (optional)
- Project/client (optional)
- Priority: Low / Normal / High / Urgent
- Due date (optional)
- Estimate in minutes (optional)
- Status: Todo / In Progress / Blocked / Completed
- Created by / assigned to
- Created and updated timestamps
- Completion note (optional)
- Actual tracked duration (calculated from task timer events)

Employees can add personal daily tasks if the company allows it. Admins/Team Leads can assign tasks. Employees should not be able to delete approved historical records; use an amendment/request workflow instead.

## 4.4 Screenshot capture

- Default interval proposal: every 30 minutes, configurable by Super Admin.
- Allowed presets: 15, 30, 45, 60 minutes, plus custom interval with sensible minimum/maximum limits.
- Randomize capture within a small admin-configured window if the business wants less predictable sampling; disclose this in policy.
- Capture only during an active work session and when not on break.
- Show a visible “Work monitoring active” indicator and a recent-capture status.
- Capture the selected full display or an employee-selected work display. Do not capture when clocked out.
- Upload compressed image to a private Supabase Storage bucket.
- Store metadata separately: employee, session, timestamp, capture status, image path, device ID, policy version.
- Handle permission denied, no display, upload failure, offline mode, and app shutdown gracefully.
- Do not capture passwords or sensitive personal content intentionally; provide a quick pause/flag mechanism for sensitive work.
- Never claim a screenshot proves the employee was productive. It is supporting context for human review.

## 4.5 Webcam verification (optional, later phase)

Do not make webcam capture a launch blocker. Implement only after the company has approved the policy and employees have received clear notice and given the required consent.

- Explicit opt-in/permission flow; no hidden camera access.
- Camera indicator visible whenever camera is active.
- Still image only; no continuous video and no audio.
- Capture only during an active work session, outside breaks, at a separately configured interval.
- Provide a camera-off/revocation state and record when verification is unavailable.
- Store in a separate private bucket with stricter access and shorter retention.
- No face recognition, biometric template, or automated identity score in MVP.
- Admin manually marks: Verified / Not Clear / Not Available / Needs Follow-up, with reason and reviewer.
- A failed/missing image must not automatically mark an employee absent or dishonest.

# 5. Admin web dashboard

## 5.1 Navigation

- Overview
- Live Monitor
- Employees
- Teams
- Projects
- Tasks
- Attendance
- Timesheets
- Activity Timeline
- Screenshots
- Webcam Verification (only if enabled)
- Reports
- Admin & Roles
- Monitoring Policies
- Audit Logs
- Settings

## 5.2 Overview metrics

- Employees scheduled today
- Clocked in
- Not clocked in / absent (based on schedule and approved leave rules)
- Currently on break
- Active tasks
- Tasks completed today
- Total recorded work hours
- Timesheets awaiting approval
- Desktop agents offline / last heartbeat
- Capture failures requiring attention

Avoid a simplistic “productivity percentage” until the business has defined a fair, explainable formula. Show source metrics separately.

## 5.3 Employee detail page

Tabs:
- Profile and team
- Today's timeline
- Attendance / sessions
- Tasks
- Timesheets
- Screenshots
- Verification (if enabled)
- Notes / review history

Timeline should combine clock events, task events, breaks, screenshot markers, offline/heartbeat gaps, and admin corrections. Clicking a screenshot opens a permission-checked viewer.

## 5.4 Admin controls

Super Admin can configure:
- Work days and expected hours
- Time zone (default Asia/Karachi; configurable)
- Clock-in grace period
- Break policy
- Screenshot interval and allowed capture window
- Whether screenshots are enabled
- Whether webcam verification is enabled
- Retention periods
- Teams, projects and role grants
- Desktop app minimum supported version

Every policy change must have effective-from time, actor, old value, new value, and audit record. Do not retroactively apply a new interval to an old session.

# 6. Suggested database schema

Use UUID primary keys, `timestamptz` timestamps, indexes on employee/date/session columns, and RLS on every user-facing table.

Core tables:

## profiles
- id (UUID, references auth.users)
- full_name
- email
- role (`super_admin`, `admin`, `team_lead`, `employee`)
- team_id (nullable)
- job_title
- is_active
- created_at
- updated_at

## teams
- id
- name
- lead_user_id
- created_at

## projects
- id
- name
- client_name (nullable)
- is_active
- created_by
- created_at

## work_sessions
- id
- employee_id
- clock_in_at (server timestamp)
- clock_out_at (nullable)
- status (`active`, `on_break`, `closed`, `needs_review`)
- device_id
- created_at
- updated_at

## time_events
Append-only event ledger:
- id
- employee_id
- session_id
- event_type (`clock_in`, `clock_out`, `break_start`, `break_end`, `task_start`, `task_pause`, `task_stop`, `heartbeat`, `app_offline`, `app_online`, `screen_locked`, `screen_unlocked`, `admin_adjustment`)
- occurred_at_client
- received_at_server
- metadata JSONB (strictly validated; no secrets)
- idempotency_key
- created_at

## tasks
- id
- title
- description
- employee_id
- project_id (nullable)
- priority
- status
- estimate_minutes
- due_at
- completion_note
- created_by
- created_at
- updated_at
- completed_at

## task_time_entries
- id
- task_id
- employee_id
- session_id
- started_at
- ended_at (nullable)
- duration_seconds (derived/reconciled)
- created_at

## breaks
- id
- employee_id
- session_id
- started_at
- ended_at
- break_type
- created_at

## devices
- id
- employee_id
- device_name
- platform
- app_version
- last_seen_at
- status
- revoked_at
- created_at

## monitoring_policies
- id
- name
- screenshot_enabled
- screenshot_interval_minutes
- screenshot_jitter_seconds
- webcam_enabled
- webcam_interval_minutes
- screenshot_retention_days
- webcam_retention_days
- active_from
- created_by
- created_at

## evidence
Metadata only; image bytes live in private Storage:
- id
- employee_id
- session_id
- device_id
- evidence_type (`screenshot`, `webcam_verification`)
- storage_path
- captured_at
- upload_status
- policy_id
- review_status
- reviewed_by
- reviewed_at
- review_note
- delete_after
- created_at

## timesheet_approvals
- id
- employee_id
- period_start
- period_end
- submitted_at
- reviewed_by
- reviewed_at
- status (`draft`, `submitted`, `approved`, `rejected`)
- review_note

## audit_logs
- id
- actor_user_id
- action
- target_type
- target_id
- details JSONB
- created_at

Additional tables may be added for leave, schedules, notifications, task comments, and correction requests.

# 7. Backend and security architecture

- Supabase Auth for user identity.
- PostgreSQL for business data.
- Supabase Storage private buckets for evidence.
- Supabase Realtime for live status and dashboard refresh.
- Supabase Edge Functions or secure server endpoints for privileged operations.
- Vercel for admin web deployment.
- Electron desktop app talks to authenticated backend APIs; never ships a Supabase service-role key.
- RLS policies must be tested for every role.
- Generate short-lived signed URLs only after authorization for private evidence.
- Validate file size, MIME type, image dimensions, ownership, and upload limits.
- Use an append-only event ledger; corrections create new events rather than overwriting original timestamps.
- Add idempotency keys to prevent duplicate clock events during retries.
- Rate-limit login, evidence upload, and sensitive admin endpoints.
- Keep secrets in environment variables; commit only `.env.example`.
- Use a separate development Supabase project and production project.
- Enable database backups and test restore procedures before launch.

# 8. Desktop app engineering requirements

Recommended structure:

```text
apps/
  admin-web/
  employee-desktop/
packages/
  shared-types/
  validation/
  ui/
supabase/
  migrations/
  functions/
docs/
  product-requirements.md
  privacy-policy-draft.md
  employee-monitoring-notice-draft.md
```

Electron security:
- `contextIsolation: true`
- `nodeIntegration: false`
- sandbox renderer where compatible
- strict Content Security Policy
- narrow preload API with validated methods only
- validate IPC sender and payloads
- do not expose raw `ipcRenderer`, filesystem, shell, or arbitrary Node APIs to React
- keep capture and file operations in main process
- signed Windows installer and secure update mechanism
- do not auto-start monitoring before employee sign-in and Clock In
- clear logout and device-revocation behavior

Desktop app should support:
- Windows 10/11 (confirm exact minimum version)
- startup after user sign-in only if employee opts in and policy permits
- tray icon with clear status
- network reconnect
- graceful app update
- visible capture indicator
- local diagnostic logs without credentials or screenshot contents

# 9. Reports

MVP reports:
- Daily attendance
- Weekly/monthly timesheet
- Employee working-hours summary
- Break duration
- Task completion and overdue tasks
- Tracked time by project
- Missing clock-out / unusual session gaps
- Screenshot capture success/failure
- Timesheet approval status

Export CSV first. PDF export can follow. Make timezone and date range explicit in every report.

# 10. Build phases

## Phase 0 — Decisions and design
- Confirm Windows-only or future macOS support.
- Confirm work schedule, timezone, break rules, and roles.
- Approve privacy notice, consent flow, capture policy, retention.
- Create wireframes for employee app and admin dashboard.
- Define database schema and RLS matrix.

**Exit criteria:** signed-off requirements, Figma/wireframes, schema, and privacy policy draft.

## Phase 1 — Foundation
- Set up monorepo and TypeScript.
- Create Supabase dev project.
- Add migrations, Auth, profiles, teams, roles and RLS.
- Build admin login and employee login.
- Build Electron shell, secure preload, installer test.
- Add audit logging.

**Exit criteria:** users can sign in with correct roles; RLS tests prove data isolation.

## Phase 2 — Time tracking and tasks
- Clock in/out.
- Break start/end.
- Task CRUD and assignment.
- Task timer.
- Session recovery and offline queue.
- Employee daily timeline.
- Admin attendance and task views.

**Exit criteria:** one full workday can be accurately reconstructed from server events.

## Phase 3 — Desktop screenshot evidence
- Visible monitoring indicator.
- Admin-configured interval.
- Capture only during eligible work session.
- Private upload and metadata.
- Admin screenshot viewer.
- Failure states and audit trail.
- Retention cleanup.

**Exit criteria:** test capture across app restart, network loss, break, clock-out, permission denial and multiple monitors.

## Phase 4 — Reporting and approvals
- Timesheet summaries.
- Team filters.
- Approval workflow.
- CSV export.
- Admin adjustments with audit trail.

**Exit criteria:** weekly timesheet reconciles with underlying event ledger.

## Phase 5 — Optional webcam verification
- Legal/policy sign-off.
- Explicit consent and OS permission.
- Visible camera indicator.
- Still-image capture only.
- Separate storage, restricted access and shorter retention.
- Manual review workflow.

**Exit criteria:** no camera access without consent, active session, visible status and approved policy.

## Phase 6 — Production rollout
- Signed installer.
- Auto-update strategy.
- Production Supabase and Vercel environments.
- Backups and restore test.
- Error monitoring.
- Pilot with 2–3 employees for one week.
- Fix issues, then roll out to the remaining team.

# 11. Acceptance tests (must pass)

1. Employee A cannot read Employee B's tasks, sessions, or evidence.
2. Team Lead cannot access employees outside assigned team.
3. Employee cannot change their role or another employee's ID in a request to gain access.
4. Double-clicking Clock In does not create two sessions.
5. Clock Out while on break closes the session safely and records the event.
6. Closing/restarting desktop app does not create false working time.
7. Offline events sync once and preserve both client and server timestamps.
8. Screenshot is never captured when clocked out or on break.
9. Screenshot interval changes apply only from the policy's effective time.
10. Camera is never accessed unless the employee has explicitly enabled/consented and OS permission is granted.
11. Admin evidence access is authorized and audited.
12. Expired evidence is deleted by retention process.
13. Failed upload is visible and does not create a fake successful evidence record.
14. Employee can view their own timesheet and submit a correction request.
15. Every admin adjustment is attributable and auditable.

# 12. Antigravity implementation workflow

Do not ask Antigravity to build the entire system in one giant prompt. Give it one phase at a time. Ask it to inspect its work, run tests, and report changed files before moving on.

## Prompt 1 — Architecture and planning

```text
Read docs/product-requirements.md completely.

Do not write application code yet.
Act as a senior product architect and security engineer.

1. Review the requirements and identify contradictions, missing decisions,
   technical risks and privacy risks.
2. Propose a monorepo architecture for Electron + React + TypeScript,
   admin web, Supabase and shared packages.
3. Design the database schema and a complete RLS access matrix.
4. Define secure Electron main/preload/renderer boundaries.
5. Create implementation plans for each phase.
6. Create docs/architecture.md, docs/database-design.md,
   docs/rls-matrix.md and docs/open-decisions.md.
7. Do not invent business policies. Put unresolved choices in open-decisions.md.
8. Do not deploy or use production credentials.
Wait for review before implementation.
```

## Prompt 2 — Foundation

```text
Implement Phase 1 only from docs/product-requirements.md.

Use strict TypeScript, reusable components, migrations, Supabase Auth,
profiles, roles, teams, RLS and audit logging.

Build the Electron shell with contextIsolation enabled, nodeIntegration
disabled, a narrow preload bridge, validated IPC, and a safe renderer.

Create .env.example with placeholder names only.
Never place service-role keys in client code.
Add automated tests for role permissions and data isolation.
Run lint, typecheck and tests. Fix failures before reporting.
Do not implement screenshot or webcam capture yet.
Do not deploy.
```

## Prompt 3 — Employee time tracking and tasks

```text
Implement Phase 2 only.

Build employee clock in/out, breaks, task creation, assignment,
task timer, session recovery, offline event queue, and daily timeline.

Use server timestamps as authoritative. Add idempotency keys.
Do not fabricate work time if the app is closed, the PC sleeps,
or the network is disconnected.

Build matching admin attendance and task views.
Add unit/integration tests for duplicate events, app restart,
breaks, clock-out and offline sync.
Do not implement monitoring capture yet.
```

## Prompt 4 — Screenshot capture

```text
Implement Phase 3 only after reviewing the privacy requirements.

Use Electron desktop capture APIs in the main process.
Show a persistent and unmistakable monitoring indicator.
Capture only during an active Clocked-In session and never during breaks
or after Clock Out. Use the active policy version and effective time.

Upload to a private storage bucket. Save metadata separately.
Handle denied permissions, multiple displays, offline state, retries,
upload failures and app shutdown safely.

Admin must have an authorized screenshot viewer with audited access.
Do not add hidden capture, keylogging, browser-history collection,
microphone recording, or any covert monitoring.
Add automated tests for all capture eligibility conditions.
```

## Prompt 5 — Reports and approvals

```text
Implement Phase 4 only.

Build daily/weekly/monthly attendance, timesheets, breaks, task completion,
project time, missing clock-outs and screenshot upload status reports.
Add employee submission and manager approval/rejection.
Corrections must append auditable events; never silently rewrite history.
Add CSV export and tests that reconcile reports with the event ledger.
```

## Prompt 6 — Optional webcam verification

```text
Do not begin until the product owner confirms written policy and
employee consent requirements are approved.

Implement optional still-image webcam verification only.
Require explicit employee opt-in, OS camera permission, an active work
session, no break, and a visible camera-active indicator.
Never capture audio or continuous video.
Do not implement face recognition, biometric templates, or automatic
disciplinary decisions.
Use a separate private bucket, short retention, strict RBAC and audit logs.
If permission is denied or revoked, record Not Available; do not bypass it.
```

## Prompt 7 — QA and release

```text
Perform a production-readiness review against every acceptance test
in docs/product-requirements.md.

Test Electron security boundaries, RLS, role isolation, session integrity,
offline recovery, capture restrictions, retention, signed installer,
updates, error handling and accessibility.

Run lint, typecheck, unit tests, integration tests and build checks.
Create docs/release-checklist.md and docs/known-limitations.md.
Do not deploy until the product owner explicitly approves.
```

# 13. Questions the product owner must answer

Use these as the initial decision checklist. You do not need to decide every future feature now.

1. **Operating system:** Are all employees using Windows 10/11? Any Mac users?
2. **Work schedule:** What are normal office hours and working days? Is the team remote, office-based, or hybrid?
3. **Timezone:** Should all reports use Pakistan Standard Time (Asia/Karachi)?
4. **Attendance:** Should employees be allowed to clock in late, forget clock-out, or edit a time entry through a correction request?
5. **Breaks:** What break types and durations are allowed? Are breaks paid or unpaid?
6. **Tasks:** Can employees create their own tasks, or should managers assign them? Ideally support both.
7. **Projects:** Do you need client/project-wise time tracking?
8. **Screenshots:** Is 30 minutes the default? Should the interval be fixed or randomized within an announced window?
9. **Capture scope:** Full screen, selected monitor, or active work window? Recommended MVP: employee-selected work display with clear notice.
10. **Webcam:** Is webcam verification genuinely mandatory? Recommended: optional Phase 5, explicit consent, manual review only.
11. **Retention:** How long should screenshots and verification images be kept?
12. **Roles:** How many Super Admins, Admins and Team Leads will there be?
13. **Approvals:** Should Team Leads approve timesheets and tasks?
14. **Deployment:** Do you already have a Supabase project, Vercel account and GitHub repository for this product?
15. **Branding:** What application name, logo, and preferred UI theme should be used?

# 14. Recommended MVP scope

For the first usable release, build:

- Employee Windows app
- Admin web dashboard
- Authentication and roles
- Clock in/out and breaks
- Tasks and task timers
- Daily timeline
- Configurable 30-minute screenshots
- Screenshot viewer
- Attendance and timesheet reports
- Audit logs and RLS

Keep webcam verification, face matching, payroll, leave management, advanced productivity scoring, and AI summaries out of the first release.

**Most important:** first prove accurate time records and secure role isolation. Then add screenshots. Add webcam verification only after policy and consent are settled.

---

## Official technical references

- Google Antigravity documentation: https://antigravity.google/docs/getting-started
- Electron desktopCapturer: https://www.electronjs.org/docs/latest/api/desktop-capturer/
- Electron security: https://www.electronjs.org/docs/latest/tutorial/security
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Storage access control: https://supabase.com/docs/guides/storage/security/access-control
- Vercel documentation: https://vercel.com/docs



---

# FINAL DECISION RECORD — APPROVED PRODUCT BASELINE
**Version:** 1.0 Finalized  
**Applies to:** Initial release for a 15–20 person team  
**Status:** Product decisions supplied by owner

This section supersedes any earlier open or default assumptions where they conflict.

## A. Confirmed decisions

| Area | Final decision |
|---|---|
| Employee operating system | Windows 10 and Windows 11 |
| Work arrangement | Hybrid: office and remote |
| Work schedule | Flexible hours |
| Screenshot policy | Admin can choose fixed or randomized scheduling |
| Webcam verification | Company-required workflow, subject to explicit employee consent and OS permission |
| Task creation | Employees can create their own tasks; Admins/Team Leads can also assign tasks |
| Infrastructure | GitHub + Supabase + Vercel |
| Desktop technology | Electron + React + TypeScript |
| Admin technology | React + TypeScript web dashboard |
| Initial team size | 15–20 employees |

## B. Flexible-hours scheduling — required design

Do not hard-code a universal 9 AM–6 PM shift.

Build a flexible schedule model with:
- Employee-specific expected daily/weekly hours.
- Optional core hours (for example, a team may define a collaboration window, or leave it disabled).
- Configurable work days and holidays.
- Optional start-time guidance and grace periods, without forcing a fixed clock-in time.
- Configurable minimum/maximum break rules.
- Daily and weekly hour targets.
- Time zone stored per organization and displayed consistently; default `Asia/Karachi`.
- Admin-approved leave and non-working days in a later module.
- Clear distinction between `clocked_in`, `on_break`, `offline/heartbeat_missing`, and `clocked_out`.

Reports must compare actual tracked time against the employee's assigned target, not a hard-coded shift. Do not label an employee late or absent solely because they did not clock in at 9 AM. If an employee has a flexible target, report target progress and missing records instead.

Suggested schedule tables:
- `work_schedule_templates`: name, timezone, work_days, target_minutes_per_day, target_minutes_per_week, core_hours_start/end (nullable), break_policy_id, effective_from/effective_to.
- `employee_schedule_assignments`: employee_id, schedule_template_id, effective_from, effective_to, assigned_by.
- `holidays_and_non_working_days`: date, label, scope/team, created_by.

Store timestamps as UTC `timestamptz`; render in the organization's configured timezone. Preserve the raw server timestamp.

## C. Hybrid-work handling

Support office and remote work without invasive location tracking.

At Clock In, employee selects or confirms a work mode:
- `office`
- `remote`
- `other/approved`

Rules:
- Work mode is a session attribute and can be changed only by ending the current session or recording an auditable work-mode-change event.
- Do not continuously track GPS, Wi-Fi networks, IP geolocation, or precise location.
- IP/device metadata may be retained only for security diagnostics with a documented purpose and retention period; do not use it as proof of physical attendance.
- Admin reports can filter by work mode.
- The same time, task, screenshot and consent rules apply to office and remote sessions.

Add `work_mode` to `work_sessions`, plus an append-only `work_mode_changed` event if changes during a session are allowed.

## D. Screenshot scheduling — fixed and randomized

Admin policy must support both modes:

1. **Fixed interval:** capture every N minutes from a clearly defined session anchor or the last successful scheduled capture.
2. **Randomized interval:** choose the next capture time randomly within an admin-configured disclosed range, such as every 25–35 minutes. Do not use a hidden or undisclosed schedule.

Policy fields:
- `screenshot_enabled`
- `screenshot_mode`: `fixed` or `randomized`
- `screenshot_interval_minutes` for fixed mode
- `random_min_interval_minutes`
- `random_max_interval_minutes`
- `capture_scope`: `selected_display` or `all_displays` (MVP default: employee-selected work display)
- `capture_during_breaks`: always false
- `capture_outside_active_session`: always false
- `effective_from`
- `policy_version`

The desktop app must fetch the active policy and schedule captures locally while online. If offline, do not silently invent a schedule or backfill screenshots of past activity. Record the missed capture reason and resume according to the current policy after reconnecting. Every capture must be visibly indicated. Provide a temporary sensitive-content pause with a reason, and record the pause event.

Random scheduling is not permission for covert capture: the employee must be told that capture occurs at variable intervals within the stated range.

## E. Webcam verification — required company workflow, consent-gated

The owner's preference is to make webcam verification a required part of the company's monitoring policy. Implement the following carefully:

- The employee onboarding flow explains the webcam purpose, capture frequency, image use, retention, reviewer roles, and how to request help.
- The employee must actively accept the applicable notice and grant Windows camera permission before any capture.
- Record consent version, timestamp, employee, device, and policy version.
- Show a persistent camera-active indicator whenever the camera is in use.
- Capture still images only, at an admin-configured interval during active work sessions and never during breaks or after Clock Out.
- No microphone, continuous video, background camera activation, face recognition, biometric templates, or automated identity scoring.
- Store verification images in a separate private bucket with stricter permissions and shorter retention than screenshots.
- Admin review states: `pending`, `verified`, `not_clear`, `not_available`, `employee_disputed`.
- A reviewer must add a reason when marking `not_clear`.
- If permission is denied, revoked, unavailable, or camera hardware is missing, stop capture and show a clear status. Never bypass OS permission or silently switch to another camera.
- Do not automatically mark an employee dishonest, absent, or unproductive because a camera image is missing or unclear.
- Provide an employee-visible record of consent status and a process to withdraw consent or raise a concern.

**Important policy boundary:** “Required by company policy” does not mean the application can override consent or operating-system permission. If an employee declines or withdraws consent, the software must not capture. The organization must resolve the employment/policy implications through a lawful, transparent process and local legal advice; the app should record `consent_not_granted` or `consent_withdrawn` and offer an approved manual alternative. Do not build a technical bypass or punitive automatic rule.

Suggested additional tables:
- `consent_records`: employee_id, device_id, consent_type, notice_version, policy_version, accepted_at, withdrawn_at, status.
- `verification_reviews`: evidence_id, reviewer_id, status, reason, reviewed_at.
- `monitoring_policy_versions`: immutable policy snapshots and effective dates.

## F. Task ownership and assignment rules

Both employee-created and manager-assigned tasks are supported.

- Employee-created tasks default to the creator as assignee.
- Admin/Team Lead can create tasks for an employee or team.
- A task records `created_by`, `assigned_by` (nullable), `employee_id`, and source (`employee_created` or `manager_assigned`).
- Employees can update progress and add completion notes.
- Employees cannot delete or rewrite approved historical task-time entries.
- Manager changes to title, assignee, due date, estimate, or priority are recorded in task history.
- Task timer must prevent overlapping active task timers for the same employee unless the product owner later explicitly enables parallel tracking.
- A task may be marked blocked with a reason.
- Completion is an employee/manager workflow status, not proof that the work quality was approved. Add a separate review state only if needed.

## G. Final architecture and repository contract

Use a TypeScript monorepo:

```text
workforce-management/
  apps/
    admin-web/              # React + Vite + TypeScript; deployed to Vercel
    employee-desktop/       # Electron + React + TypeScript; Windows installer
  packages/
    shared-types/           # shared domain types and API contracts
    validation/             # shared Zod schemas
    ui/                     # reusable web UI components where appropriate
  supabase/
    migrations/
    functions/
    tests/
  docs/
    product-requirements.md
    architecture.md
    database-design.md
    rls-matrix.md
    privacy-policy-draft.md
    employee-monitoring-notice-draft.md
    open-decisions.md
    release-checklist.md
```

Recommended environment separation:
- Local development: Supabase local stack where practical.
- Shared development/staging: separate Supabase project and Vercel preview environment.
- Production: separate Supabase project, Vercel production deployment, signed Windows installer.
- GitHub: protected `main` branch, pull requests, CI checks, dependency lockfile committed.
- Never put Supabase service-role/secret keys in Vite variables, Electron renderer, installer, or GitHub.
- Desktop app uses a publishable/anon client key plus user session and RLS; privileged operations go through secure Edge Functions/server endpoints.
- Keep private screenshot and webcam buckets separate. Use short-lived signed URLs after server-side authorization.
- All exposed Supabase tables have RLS. Authorization uses trusted database profile/role records or secure app metadata, never user-editable metadata.
- Test RLS for each role and for cross-employee access before any pilot.

## H. Final implementation order for Antigravity

Do not generate the whole product in one pass. Complete each stage and review its exit criteria before starting the next.

### Stage 0 — Requirements and design (no code)
1. Read this entire specification.
2. Create architecture, schema, role matrix, data-flow diagrams, threat model and open-decision list.
3. Produce wireframes for employee app and admin dashboard.
4. Define fixed/random screenshot policy UX and employee consent UX.
5. Confirm no unresolved blocker is being silently guessed.

**Exit:** owner approves architecture, database, role matrix, and monitoring policy drafts.

### Stage 1 — Secure foundation
1. Create monorepo and shared TypeScript contracts.
2. Set up Supabase development environment and migrations.
3. Implement Auth, profiles, teams, roles, schedules, devices and audit logs.
4. Enable RLS on every exposed table.
5. Build Electron secure shell and admin sign-in.
6. Add automated permission tests.

**Exit:** employee cannot access another employee's records; admin capabilities match the role matrix.

### Stage 2 — Flexible time and task management
1. Implement clock in/out and work-mode selection.
2. Implement flexible schedule assignments and daily/weekly targets.
3. Implement break events.
4. Implement employee-created and manager-assigned tasks.
5. Implement task timers and no-overlap rule.
6. Implement offline event queue, idempotent sync and daily timeline.
7. Build admin attendance, task and schedule screens.

**Exit:** reconstruct a complete test day from append-only events; no duplicate sessions or fabricated time.

### Stage 3 — Screenshot monitoring
1. Implement fixed and randomized schedule policies.
2. Add visible monitoring status and sensitive-content pause.
3. Capture selected work display only when session is active and not on break.
4. Upload to private storage and save metadata.
5. Build admin evidence viewer with audit logs.
6. Add retention cleanup and failure handling.

**Exit:** tests prove no capture while clocked out, on break, permission-denied, or after policy disablement.

### Stage 4 — Webcam consent and verification
1. Build notice and consent version flow.
2. Require explicit employee acceptance and Windows permission.
3. Implement still-image capture with visible camera indicator.
4. Add consent withdrawal and permission-revoked states.
5. Store images separately with restricted access and short retention.
6. Build manual review workflow and employee dispute state.

**Exit:** tests prove no camera access without active consent, OS permission, active session and enabled policy.

### Stage 5 — Reports and approvals
1. Attendance and work-mode reports.
2. Flexible target vs actual hours.
3. Daily/weekly/monthly timesheets.
4. Task and project summaries.
5. Manager approval and correction request workflow.
6. CSV export and audit history.

**Exit:** report totals reconcile with event ledger and show timezone/date range clearly.

### Stage 6 — Pilot and production
1. Pilot with 2–3 employees across office and remote setups.
2. Test Windows 10 and Windows 11, multiple displays, camera unavailable, sleep/wake, network loss and update behavior.
3. Resolve bugs and document known limitations.
4. Test backups and restore.
5. Sign installer and validate update channel.
6. Roll out to remaining employees after owner approval.

**Exit:** signed release checklist, successful pilot, tested restore, and approved policy/notice.

## I. Final Antigravity master prompt

Use this prompt first. It instructs Antigravity to plan, not to rush into generating the entire system.

```text
You are the senior architect and implementation lead for a production-grade
internal Workforce Management System.

The complete approved requirements are in:
docs/product-requirements.md

Read the entire file before doing anything.

CONFIRMED PRODUCT DECISIONS:
- Employee desktop: Windows 10/11, Electron + React + TypeScript.
- Admin: React + TypeScript web dashboard, deployed on Vercel.
- Backend: Supabase Auth, PostgreSQL, RLS, private Storage, Realtime,
  and Edge Functions/server endpoints where privileged work is required.
- Source control: GitHub.
- Work arrangement: hybrid (office and remote).
- Schedule: flexible employee-specific daily/weekly targets; no universal
  fixed 9-to-6 shift.
- Work mode: employee selects office/remote/other at Clock In.
- Screenshot monitoring: admin chooses fixed or randomized intervals.
- Webcam verification: company-required policy workflow, but capture is
  strictly gated by explicit employee consent and Windows OS permission.
  Visible camera indicator; still images only; no audio, continuous video,
  face recognition, biometric templates, or consent bypass.
- Tasks: employees can create their own; Admins/Team Leads can assign.
- Initial team size: 15–20 employees.

NON-NEGOTIABLE SECURITY:
- No covert screen or camera capture.
- No monitoring outside active work sessions or during breaks.
- No service-role key in browser, Electron renderer, or desktop installer.
- RLS on every exposed table, tested for every role.
- Authorization must never trust user-editable metadata or client-supplied
  role/employee IDs.
- Evidence buckets are private; use authorized short-lived signed URLs.
- Audit every sensitive admin action and evidence access.
- Preserve original time events; corrections append auditable records.
- Do not fabricate active time during app closure, sleep, or network loss.
- Do not implement keylogging, microphone recording, clipboard capture,
  or personal browsing-history collection.

IMPLEMENTATION RULES:
1. Work one stage at a time, following the approved implementation order.
2. Begin with Stage 0 only. Do not write production application code yet.
3. Create architecture.md, database-design.md, rls-matrix.md,
   threat-model.md, data-flows.md, open-decisions.md and wireframes.
4. Identify all assumptions and ask for approval where policy is unresolved.
5. Pin dependency versions and commit lockfiles.
6. Add automated tests with each implementation stage.
7. Run lint, typecheck, tests and build checks before reporting completion.
8. Do not deploy, modify production data, or use production credentials
   without explicit owner approval.
9. At the end of each stage, report files changed, tests run, failures,
   unresolved risks and the exact next approval needed.

Start with Stage 0 and wait for review.
```

## J. Final owner approvals still required before implementation

The product direction is now finalized. These operational values still need to be configured before production:

1. Expected weekly hours and whether employees have individual targets.
2. Optional core collaboration hours, if any.
3. Break policy and whether breaks count toward tracked work time.
4. Screenshot randomized range (for example, 25–35 minutes) and retention period.
5. Webcam verification interval and retention period.
6. Which Admins/Team Leads may view screenshots and verification images.
7. Whether employees can submit timesheet corrections and who approves them.
8. Application name, logo, and visual theme.

Do not block Stage 0 on branding. Do not enable real employee monitoring until the policy, notice, consent flow, access rules, and retention have been approved.

## K. Definition of done for the first production release

The first release is complete only when:
- A Windows 10/11 employee can sign in, select office/remote, clock in, track tasks, take breaks and clock out.
- Flexible daily/weekly work targets are supported.
- Admin can see live status, employee timelines, attendance, tasks and timesheets.
- Fixed and randomized screenshot policies both work and are auditable.
- Webcam verification works only with recorded consent and OS permission.
- Employees can see their own time/evidence status and raise corrections or disputes.
- Role isolation and private evidence access pass automated tests.
- Offline recovery does not invent or duplicate time.
- Retention and deletion jobs are tested.
- Windows installer is signed and update/rollback procedures are documented.
- A pilot has passed on both Windows 10 and Windows 11.

