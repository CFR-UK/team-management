# Production Release Checklist — Workforce Tracker

**Source of Truth:** [docs/product-requirements.md](product-requirements.md) (Sections 11, H Stage 6, J, K)  
**Purpose:** Verify every technical, security, privacy, legal, and operational gate before deploying to production or installing on employee PCs.

---

## 1. Acceptance Tests Verification Matrix (Spec Section 11)

| # | Acceptance Criterion | Automated Verification Implemented | Manual Pilot Check Required |
|---|---|---|---|
| **1** | Employee A cannot read Employee B's tasks, sessions, or evidence | Verified in [rls-isolation.test.ts](file:///c:/Users/khiza/Documents/team-management/supabase/tests/tests/rls-isolation.test.ts) against live PostgreSQL 16 | Verify in Staging Supabase project |
| **2** | Team Lead cannot access employees outside assigned team | Verified in [rls-isolation.test.ts](file:///c:/Users/khiza/Documents/team-management/supabase/tests/tests/rls-isolation.test.ts) & [timesheet-policy.test.ts](file:///c:/Users/khiza/Documents/team-management/supabase/tests/tests/timesheet-policy.test.ts) | Smoke test with Team Lead QA account |
| **3** | Employee cannot change role or another employee's ID to gain access | Verified via `guard_profile_privileged_columns()`, `user_metadata` tamper test in `rls-isolation.test.ts`, and `manage-user/policy.ts` | Verify 403 audit entry in `audit_logs` |
| **4** | Double-clicking Clock In does not create two sessions | Verified via `uq_one_open_session_per_employee` + [sync-events.test.ts](file:///c:/Users/khiza/Documents/team-management/supabase/tests/tests/sync-events.test.ts) | Double-click test on Windows 10/11 pilot |
| **5** | Clock Out while on break closes session & break safely | Verified in [sync-events.test.ts](file:///c:/Users/khiza/Documents/team-management/supabase/tests/tests/sync-events.test.ts) | Verify UI confirmation flow during break |
| **6** | Closing/restarting desktop app does not create false working time | Verified via `needs_review` exclusion in [time-engine.test.ts](file:///c:/Users/khiza/Documents/team-management/packages/time-engine/tests/time-engine.test.ts) & session recovery | Kill app mid-session and relaunch on Windows |
| **7** | Offline events sync once and preserve client & server timestamps | Verified via `SignedOfflineQueue` HMAC tests & `sync-events.test.ts` | Disconnect Wi-Fi, take break, reconnect |
| **8** | Screenshot never captured when clocked out or on break | Verified in [capture-eligibility.test.ts](file:///c:/Users/khiza/Documents/team-management/apps/employee-desktop/tests/capture-eligibility.test.ts) & DB `CHECK` constraints | Verify zero Storage uploads during break/clock-out |
| **9** | Screenshot interval changes apply only from policy `effective_from` | Verified in `capture-eligibility.test.ts` & `request-upload-url/policy.ts` | Publish future policy and verify anchor timing |
| **10** | Camera never accessed without explicit consent & OS permission | Verified in [webcam-eligibility.test.ts](file:///c:/Users/khiza/Documents/team-management/apps/employee-desktop/tests/webcam-eligibility.test.ts) & `electron-security.test.ts` (`audio: false`) | Test consent decline, withdrawal, and OS deny on Win 10/11 |
| **11** | Admin evidence access is authorized and audited | Verified in [evidence-policy.test.ts](file:///c:/Users/khiza/Documents/team-management/supabase/tests/tests/evidence-policy.test.ts) & `rls-isolation.test.ts` | Inspect `audit_logs` after viewing image in Admin Web |
| **12** | Expired evidence is deleted by retention process | Implemented in [retention-cleanup/index.ts](file:///c:/Users/khiza/Documents/team-management/supabase/functions/retention-cleanup/index.ts) | Run scheduled cron against Staging expired rows |
| **13** | Failed upload is visible and never creates fake success record | Implemented in `confirm-evidence-upload/index.ts` & `screenshotManager.ts` | Block Storage upload in test and verify `failed` status |
| **14** | Employee can view own timesheet and submit correction request | Implemented in Desktop `Timesheets & Corrections` tab & `rls-isolation.test.ts` | End-to-end submission in Staging |
| **15** | Every admin adjustment is attributable and auditable | Implemented in `reconcile-timesheet` (`admin_adjustment` + `audit_logs`) | Verify original `time_events` untouched after approval |

---

## 2. Pre-Launch Owner & Legal Sign-Offs Required

- [ ] Legal review of [docs/privacy-policy-draft.md](privacy-policy-draft.md) and [docs/employee-monitoring-notice-draft.md](employee-monitoring-notice-draft.md) for Pakistan employment/privacy compliance (`OD-20`).
- [ ] All operational items finalized in [docs/open-decisions.md](open-decisions.md): weekly hours (`OD-01`), break paid/unpaid rule (`OD-03`), screenshot/webcam intervals & retention (`OD-04`–`OD-07`), scoped `admin_grants` (`OD-08`), HR manual alternative for webcam opt-out (`OD-21`), branding (`OD-10`).
- [ ] MFA (TOTP) enabled on all `super_admin` and `admin` production accounts (`OD-24`).

---

## 3. Infrastructure, Backup & Code-Signing Gates

- [ ] **Separate Environments:** Dedicated Staging and Production Supabase projects (`OD-22`); separate Vercel Production environment (`apps/admin-web/vercel.json`).
- [ ] **No Service-Role Leakage:** Confirm `SUPABASE_SERVICE_ROLE_KEY` exists only in Supabase Edge Function secrets, never in Vercel `VITE_*` env vars, Electron bundle, or Git.
- [ ] **Backups & Restore Drill:** Enable daily PostgreSQL backups + Point-in-Time Recovery (PITR) on Production Supabase; execute and document one test restore to a temporary branch/project before go-live.
- [ ] **Edge Function Cron:** Schedule Supabase Cron for `retention-cleanup` (daily) and verify execution logs in `audit_logs`.
- [ ] **Signed Windows Installer & Auto-Update:** Obtain Windows code-signing certificate (`OD-23`), build signed NSIS installer via `electron-builder`, and validate update + rollback procedure (`organizations.min_supported_desktop_version`).
- [ ] **1-Week Pilot:** Complete 1-week pilot with 2–3 employees across **Windows 10** and **Windows 11**, office & remote work modes, multi-display, sleep/wake, offline reconnect, and camera permission states.
