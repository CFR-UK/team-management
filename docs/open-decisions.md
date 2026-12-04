# Open Decisions & Owner Approvals Required

**Source of Truth:** [docs/product-requirements.md](product-requirements.md)  
**Purpose:** Track all unresolved business policies, legal reviews, operational parameters, and technical/product ambiguities so nothing is silently assumed or hard-coded.

> **Instruction from Spec:** Do not invent business policies. Do not enable real employee monitoring in production until the policy, notice, consent flow, access rules, and retention periods below are formally approved.

---

## 1. Operational Policy Decisions (From Spec Section J & Section 13)

| ID | Area | Question Requiring Owner Decision | Default / Recommended Placeholder (Unapproved) | Target Stage Blocker |
|---|---|---|---|---|
| **OD-01** | Expected Hours & Targets | What are the expected weekly hours (e.g., 40h, 45h), and will employees have individual daily/weekly targets or team-level templates? | Flexible schedule templates supporting per-employee assignments | Stage 2 (before seed/testing) & Stage 5 |
| **OD-02** | Core Collaboration Hours | Should any teams have optional core collaboration hours (e.g., 11:00–15:00 PKT), or should core hours remain disabled? | Disabled (`core_hours_start/end = NULL`) unless configured | Stage 2 / Stage 5 |
| **OD-03** | Break Policy & Paid Status | What break types and min/max durations are allowed, and do breaks count toward tracked work targets (`counts_toward_work_target`)? | Parameterized in `break_policies` (default `false` / unpaid) | Stage 2 & Stage 5 |
| **OD-04** | Screenshot Interval & Random Window | Is 30 minutes the default fixed interval? When randomized mode is chosen, what exact min–max range (e.g., 25–35 min) and bounds should be permitted? | Configurable in `monitoring_policy_versions` (e.g., 30 min fixed or 25–35 min random) | Stage 3 |
| **OD-05** | Screenshot Capture Scope | Should employees always select their primary work display (`selected_display`), or should Admin be able to enforce `all_displays` for multi-monitor setups? | `selected_display` default per Section D | Stage 3 |
| **OD-06** | Screenshot Retention | How many days should screenshots be retained before automated deletion? (Suggested in spec: 30 days) | Configurable `screenshot_retention_days` (draft: 30 days) | Stage 3 & Stage 6 |
| **OD-07** | Webcam Interval & Retention | What interval (e.g., 60 min, 120 min) and retention period should apply to still-image webcam verification? (Suggested in spec: 7 days) | Configurable `webcam_interval_minutes` & `webcam_retention_days` (draft: 7 days) | Stage 4 & Stage 6 |
| **OD-08** | Evidence Access Grants | Which specific Admins and Team Leads may view screenshots vs. webcam verification images? Should Team Leads see screenshots for their team, or attendance/tasks only? | Explicit per-user flags in `admin_grants` (`can_view_screenshots`, `can_view_webcam`) | Stage 1 & Stage 3 |
| **OD-09** | Timesheet Corrections & Approvals | Can employees submit correction requests for missed clock-outs/breaks, and who approves them (Team Lead, Admin, or Super Admin)? Same question for weekly/monthly timesheet approvals. | Employee submits `correction_requests`; Team Lead or Admin approves | Stage 5 |
| **OD-10** | Branding & UI Theme | What application name, logo, and preferred visual theme (light/dark/brand colors) should be used for the Desktop App and Admin Dashboard? | Placeholder neutral branding ("Workforce Tracker") — does not block Stage 0/1 | Stage 1–6 (before Pilot) |

---

## 2. Product Spec Ambiguities & Architectural Tensions Identified

| ID | Topic | Observation in `docs/product-requirements.md` | Decision Needed |
|---|---|---|---|
| **OD-11** | **Webcam in First Production Release vs. Later Phase** | Section 4.5 & Section 14 ("Recommended MVP scope") advise keeping webcam verification out of the first release, while Final Decision Record Section A, E, and K ("Definition of done for first production release") classify webcam verification as a company-required workflow included in Stage 4 before Stage 6 production rollout. | Confirm whether **Stage 6 Production Rollout** includes Stage 4 webcam verification on Day 1 (once legal/consent sign-off is complete), or if the initial pilot launches with Stages 1–3+5 first. |
| **OD-12** | **Mid-Session Work Mode Switching** | Section C states `work_mode` (`office`/`remote`/`other`) "can be changed only by ending the current session or recording an auditable work-mode-change event." | Decide whether employees may switch work mode mid-session via `work_mode_changed` event, or must Clock Out and Clock In again (`organizations.allow_mid_session_work_mode_change`). |
| **OD-13** | **Leave & Absent Calculation in Overview** | Section B puts "Admin-approved leave and non-working days in a later module", yet Section 5.2 Overview requires "Not clocked in / absent (based on schedule and approved leave rules)". | Confirm whether a lightweight `employee_leave_days` table (Admin marks approved leave dates) should be included in Stage 2/5 so flexible employees on leave are not misreported as absent. |
| **OD-14** | **Sensitive-Content Pause Behavior** | Section 4.4 asks for "a quick pause/flag mechanism for sensitive work" and Section D requires "a temporary sensitive-content pause with a reason, and record the pause event." | Confirm maximum single pause duration (e.g., 5 / 10 / 15 minutes auto-resume) and whether pause is strictly time-boxed with a required reason. |
| **OD-15** | **Transient Upload Retry vs. Offline Skip** | Section D prohibits backfilling/capturing screenshots while offline. However, if a screenshot was legitimately captured *while online* and a momentary network blip fails the upload, should the app retry upload for up to e.g. 5–10 minutes before discarding, or discard immediately? | Confirm transient upload retry window (recommended: short 5–10 min retry for in-progress upload while still clocked in; discard on clock-out/expiry; never capture new frames offline). |
| **OD-16** | **Team Lead Multi-Team Support** | `profiles.team_id` supports 1 team per employee, whereas `teams.lead_user_id` allows a Team Lead to potentially lead more than one team. | Confirm whether a Team Lead ever leads multiple teams simultaneously (already supported by `teams.lead_user_id` + `admin_grants` design if confirmed). |
| **OD-17** | **Admin Access to Audit Logs & Projects** | Section 3 reserves "all sensitive actions require an audit-log entry" and global config for Super Admin; Section 5.1 lists Audit Logs in Admin navigation. Also unclear if Team Leads can create Projects. | Confirm whether regular `Admin` users get read-only `audit_logs` access (or Super Admin only), and whether `Team Lead` can create `projects` or only assign `tasks` to existing projects. |
| **OD-18** | **Employee Web Dashboard Access** | Employees use the Windows Desktop App for daily work. | Confirm if employees should also be able to sign into the Admin Web URL to view their own timesheets/attendance read-only, or be redirected to use the Windows app. |
| **OD-19** | **Missed Clock-Out / Sleep / Heartbeat Gap Rules** | Section 4.2 states gaps should be shown transparently rather than fabricating time, and sessions may enter `needs_review`. | Confirm threshold for "heartbeat missing" (e.g., 5 min) and whether an unclosed session from yesterday auto-transitions to `needs_review` after X hours (e.g., 16 hours) requiring a correction request. |

---

## 3. Legal, Compliance & Infrastructure Decisions (Before Stage 3 / Stage 6)

| ID | Area | Requirement | Owner Action Needed |
|---|---|---|---|
| **OD-20** | **Pakistan Legal & Privacy Review** | Spec Section 2 requires local legal advice on Pakistan employment, privacy, consent, and cross-border cloud storage before rollout. | Obtain legal review and approve `docs/privacy-policy-draft.md` and `docs/employee-monitoring-notice-draft.md` (to be drafted before Stage 3/4). |
| **OD-21** | **Webcam Consent Refusal HR Process** | Spec Section E states the app must never bypass OS permission or force capture if consent is declined/withdrawn, and must offer an approved manual alternative. | Define the company's approved manual verification alternative (e.g., team standup check-in / manager acknowledgment) when an employee declines/withdraws camera consent or lacks hardware. |
| **OD-22** | **Supabase, Vercel & Hosting Regions** | Dedicated Dev/Staging and Production Supabase projects + Vercel team account (Spec Section 13 Q14). | Confirm Supabase region (e.g., `ap-south-1` Mumbai or `ap-southeast-1` Singapore for low latency to Pakistan) and who provisions accounts. |
| **OD-23** | **Windows Code Signing & Auto-Update Host** | Spec Section 8 & Stage 6 require a signed Windows installer and secure auto-update mechanism. | Decide between EV/OV Code Signing Certificate or Azure Trusted Signing, and update host (private GitHub Releases vs. dedicated release bucket). |
| **OD-24** | **Admin MFA & Auth Policy** | Security best practice for Super Admin / Admin roles accessing employee evidence. | Confirm mandatory TOTP MFA enforcement for `super_admin` and `admin` accounts. |
