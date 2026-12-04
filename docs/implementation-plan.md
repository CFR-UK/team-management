# Phased Implementation Plan

**Source of Truth:** [docs/product-requirements.md](product-requirements.md) (Sections 10, 11, H, K)  
**Stage 0 Status:** Complete upon owner review and approval of [docs/open-decisions.md](open-decisions.md).  
**Rule:** Execute one stage at a time. Run lint, typecheck, unit/integration/RLS tests, and build checks at the end of every stage before requesting approval to advance.

---

## Stage Roadmap Overview

```mermaid
flowchart LR
    S0["Stage 0\nArchitecture & Design\n(Current)"] --> S1["Stage 1\nSecure Foundation\n& RLS Isolation"]
    S1 --> S2["Stage 2\nFlexible Time,\nOffline Sync & Tasks"]
    S2 --> S3["Stage 3\nScreenshot Capture\n& Audited Viewer"]
    S3 --> S4["Stage 4\nConsent-Gated\nWebcam Verification"]
    S4 --> S5["Stage 5\nReports, Approvals\n& CSV Export"]
    S5 --> S6["Stage 6\nPilot, Code Signing\n& Production"]
```

---

## Stage 1 — Secure Foundation

**Goal:** Establish the TypeScript monorepo, Supabase dev environment, schema + RLS isolation, secure Electron shell, and Admin Web authentication.

### Deliverables
1. **Monorepo Scaffold:** `pnpm` workspace + Turborepo, strict `tsconfig.base.json`, ESLint/Prettier, `.env.example` (placeholders only), GitHub Actions CI (`lint`, `typecheck`, `test`, `build`).
2. **Shared Packages:** `@wfm/shared-types`, `@wfm/validation` (Zod schemas), `@wfm/ui` baseline tokens.
3. **Supabase Dev Schema & RLS:** Initial migrations for `organizations`, `teams`, `profiles`, `admin_grants`, `break_policies`, `work_schedule_templates`, `employee_schedule_assignments`, `holidays_and_non_working_days`, `devices`, `audit_logs`, plus `auth_user_role()` and `can_access_employee()` helpers.
4. **Edge Functions:** `manage-user`, `register-device`, shared auth/audit middleware.
5. **Electron Secure Shell (`apps/employee-desktop`):** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, narrow `preload` bridge, `safeStorage` token sealing, Sign-In + Device/Version Gate screen, Tray icon skeleton.
6. **Admin Web App (`apps/admin-web`):** Sign-in, RBAC route guards, Teams & Employee Roster management, `Admin & Roles` grants UI (`Super Admin` only).
7. **Automated Tests:** pgTAP / Vitest RLS tests proving cross-employee isolation, Team Lead team boundaries, non-escalation (`user_metadata` ignored, Admin cannot create Super Admin), and Electron preload/IPC security checks.

**Exit Criteria:**
- Users sign in with correct roles on Desktop and Web.
- Zero `service_role` keys in client bundles.
- All RLS isolation tests pass.

---

## Stage 2 — Flexible Time & Task Management

**Goal:** Deliver accurate, tamper-evident, offline-resilient time tracking, hybrid work modes, flexible targets, breaks, and task management—without monitoring capture yet.

### Deliverables
1. **Database Migrations:** `work_sessions`, `time_events` (with immutability trigger + `idempotency_key` unique index), `breaks`, `projects`, `tasks`, `task_history`, `task_time_entries` (partial unique no-overlap index).
2. **`@wfm/time-engine`:** Deterministic calculation of tracked work seconds, break deductions, flexible target progress, and heartbeat gap flagging.
3. **Edge Functions:** `sync-events` (idempotent batch ingestion, single-open-session guard, clock-skew detection, session recovery).
4. **Employee Desktop Features:** Clock In with `office`/`remote`/`other` selection, live timer anchored to server `clock_in_at`, Start/End Break, Windows `powerMonitor` lock/unlock/suspend/resume hooks, heartbeat sender, SQLite + `safeStorage` offline queue & reconnect sync, Task CRUD + non-overlapping task timer, Today's Activity Timeline.
5. **Admin Web Features:** Live Monitor (Realtime), Employees Detail (Profile, Today's Timeline, Attendance/Sessions, Tasks tabs), Projects & Task assignment, Flexible Schedule Templates & Holiday assignment.
6. **Automated Tests:** Acceptance Tests #4 (double-click Clock In), #5 (Clock Out while on break), #6 (app restart recovery without false time), #7 (offline queue sync preserving client & server timestamps), plus task no-overlap rule.

**Exit Criteria:** One complete flexible hybrid workday (including breaks, task switches, lock/sleep, and offline recovery) reconstructs cleanly from `time_events` with zero duplicate sessions or fabricated work time.

---

## Stage 3 — Screenshot Monitoring (Fixed & Randomized)

**Goal:** Implement transparent, policy-versioned desktop screenshot capture and audited admin viewing.

**Prerequisite Gate:** Owner approval of `OD-04`, `OD-05`, `OD-06`, `OD-08`, `OD-14`, `OD-15` and draft monitoring notice (`docs/employee-monitoring-notice-draft.md`).

### Deliverables
1. **Database & Storage:** `monitoring_policy_versions`, `consent_records` (`monitoring_notice`), `evidence`, private `evidence-screenshots` bucket.
2. **Edge Functions:** `publish-policy`, `request-upload-url`, `confirm-evidence-upload`, `get-evidence-view-url`, `retention-cleanup`.
3. **Employee Desktop Capture:** Policy acknowledgment & display picker, persistent monitoring indicator + tray indicator, fixed & randomized scheduler in Main process, 6-gate capture eligibility check, `Sensitive-Content Pause` modal with reason, `desktopCapturer` WebP compression in memory, explicit failure/skip reporting.
4. **Admin Web Features:** Monitoring Policies configurator (fixed vs randomized + effective-from + non-retroactive enforcement), Screenshots Gallery & Audited Viewer Modal.
5. **Automated Tests:** Acceptance Tests #8 (never captures on break/clock-out/locked/sensitive-pause), #9 (effective-from non-retroactive), #11 (admin access audited), #12 (retention purge), #13 (failed upload never faked).

**Exit Criteria:** Automated + manual multi-monitor tests prove zero capture outside eligible active non-break sessions and full auditability of every admin image view.

---

## Stage 4 — Consent-Gated Webcam Verification

**Goal:** Add still-image-only webcam verification strictly gated by written notice, explicit employee consent, and Windows OS permission.

**Prerequisite Gate:** Legal review (`OD-20`), HR manual alternative (`OD-21`), and owner approval of `OD-07`, `OD-11`.

### Deliverables
1. **Database & Storage:** Isolated `evidence-webcam` private bucket, `verification_reviews` table.
2. **Employee Desktop Flow:** Written webcam consent UI, Windows OS camera permission check, persistent camera-active indicator, single-frame still capture (`audio: false`, immediate track stop), consent withdrawal flow, graceful `not_available` handling when hardware/permission absent.
3. **Admin Web Flow:** Webcam Verification Review Queue (`verified`, `not_clear` with mandatory reason, `not_available`) + Employee Dispute review tab.
4. **Automated Tests:** Acceptance Test #10 (zero camera access without consent + OS permission + active non-break session + enabled policy), plus audio/video disabled verification and short retention purge.

**Exit Criteria:** Verified across Windows 10/11 with camera granted, camera denied, camera unplugged, and consent withdrawn scenarios.

---

## Stage 5 — Reports, Timesheets & Approvals

**Goal:** Deliver ledger-reconciled attendance/timesheet reporting, employee correction requests, manager approvals, and CSV exports.

**Prerequisite Gate:** Owner approval of `OD-01`, `OD-02`, `OD-03`, `OD-09`, `OD-13`.

### Deliverables
1. **Database & Edge Functions:** `timesheet_approvals`, `correction_requests`, `notifications`, `reconcile-timesheet`, `export-report`.
2. **Employee & Admin Flows:** Employee weekly/monthly attendance view, `Submit Timesheet`, `Submit Correction Request`, Admin/Team Lead approval & rejection workflow, `admin_adjustment` append-only event creation, Overview dashboard metrics.
3. **9 MVP CSV Reports:** Daily Attendance, Weekly/Monthly Timesheet, Working-Hours Summary (vs flexible target), Break Duration, Task Completion & Overdue, Tracked Time by Project, Missing Clock-Out & Session Gaps, Screenshot Success/Failure, Timesheet Approval Status — all displaying explicit timezone & date range.
4. **Automated Tests:** Acceptance Tests #14, #15, plus reconciliation tests proving report totals equal `time_events` sums.

**Exit Criteria:** 100% reconciliation between `time_events` ledger, UI timesheets, and exported CSVs.

---

## Stage 6 — Pilot, Security Hardening & Production Rollout

**Goal:** Validate real-world Windows 10/11 usage with 2–3 employees, verify backups/restore, sign installer, and roll out safely.

### Deliverables
1. **Production Environments:** Separate Production Supabase project (daily backups + PITR) and Production Vercel deployment; MFA enabled for Super Admins/Admins.
2. **Release Artifacts:** `docs/release-checklist.md`, `docs/known-limitations.md`, signed Windows NSIS installer, verified auto-update channel & rollback steps.
3. **Verification:** Full pass on all 15 Acceptance Tests in [docs/product-requirements.md](product-requirements.md#L507-L523), backup/restore drill executed, 1-week pilot (office + remote employees) completed and issues resolved.

**Exit Criteria:** Signed release checklist, successful backup restore test, legal/privacy sign-off, and explicit owner go-live approval.
