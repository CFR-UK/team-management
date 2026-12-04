# Wireframes — Admin Web Dashboard

**Source of Truth:** [docs/product-requirements.md](../product-requirements.md) (Sections 5, B, C, D, E, F, 9)  
**Platform:** Web Browser (React + Vite + TypeScript on Vercel)  
**Time Zone Display:** Explicit organization timezone (`Asia/Karachi` default) shown on every report & table.

---

## Global Navigation Shell (Role-Filtered)

```text
+------------------------------------------------------------------------------------+
| [Logo] Workforce Admin   |  Org TZ: Asia/Karachi  |  Role: Super Admin  | [SignOut]|
+---------------------+--------------------------------------------------------------+
| Sidebar Navigation  | Main Workspace                                               |
|  1. Overview        |                                                              |
|  2. Live Monitor    |                                                              |
|  3. Employees       |                                                              |
|  4. Teams           |                                                              |
|  5. Projects        |                                                              |
|  6. Tasks           |                                                              |
|  7. Attendance      |                                                              |
|  8. Timesheets      |                                                              |
|  9. Activity Timeln |                                                              |
| 10. Screenshots*    |  *Shown only if role/grant permits                           |
| 11. Webcam Verif.*  |  *Shown only if policy enabled & grant permits               |
| 12. Reports         |                                                              |
| 13. Admin & Roles** |  **Super Admin only                                          |
| 14. Mon. Policies** |  **Super Admin only                                          |
| 15. Audit Logs**    |  **Super Admin (or granted Admin)                            |
| 16. Settings        |                                                              |
+---------------------+--------------------------------------------------------------+
```

---

## View 1: Overview (Objective Metrics — No Simplistic Productivity %)

```text
+------------------------------------------------------------------------------------+
| Overview — Today, Thu Dec 4, 2026 (Asia/Karachi)       Filter: [ All Teams v ]     |
+------------------------------------------------------------------------------------+
| [ Scheduled: 18 ] [ Clocked In: 14 ] [ On Break: 2 ] [ Offline/No-HB: 1 ] [ Out: 1 ]|
| [ Active Tasks: 11 ] [ Completed Today: 9 ] [ Recorded Hours Today: 86h 20m ]      |
| [ Timesheets Awaiting Approval: 5 ] [ Capture Failures Needing Attention: 1 ]      |
+------------------------------------------------------------------------------------+
| Work Mode Split Today:  Office: 9   |   Remote: 5   |   Other: 0                   |
+------------------------------------------------------------------------------------+
| Attention Queue:                                                                   |
|  • Bilal K. — Desktop agent offline / heartbeat missed (14m) during active session |
|  • Sara M. — Screenshot upload failed (network timeout at 11:42 PKT)               |
|  • 3 Correction Requests awaiting review  [ Open Attendance Queue -> ]             |
+------------------------------------------------------------------------------------+
```

---

## View 2: Live Monitor (Realtime)

```text
+------------------------------------------------------------------------------------+
| Live Monitor   Filter: [ Team v ] [ Mode: All/Office/Remote ] [ Status v ]         |
+------------------------------------------------------------------------------------+
| Employee  | Team | Status     | Mode   | Since | Current Task          | Last HB   |
|-----------|------|------------|--------|-------|-----------------------|-----------|
| Ayesha R. | Core | ● ClockedIn| Remote | 09:42 | Update Q4 Recon API   | 12s ago   |
| Bilal K.  | Core | ⚠ No HB    | Office | 09:15 | Mobile UI Bugfix      | 14m ago   |
| Hamza T.  | Ops  | ☕ On Break| Office | 13:05 | (Paused)              | 25s ago   |
| Zara N.   | Ops  | ○ ClockedOt| --     | --    | --                    | Yesterday |
+------------------------------------------------------------------------------------+
```

---

## View 3: Employee Detail Page (8 Required Tabs)

```text
+------------------------------------------------------------------------------------+
| <- Employees / Ayesha R. (Core Engineering)    Role: Employee   Status: Active     |
| Assigned Schedule: 40h Flexible Hybrid (Target: 8h/day)   Consent: Accepted (v1.0) |
+------------------------------------------------------------------------------------+
| [Profile & Team] [Today's Timeline] [Attendance/Sessions] [Tasks] [Timesheets]     |
| [Screenshots]    [Verification]     [Notes / Review History]                       |
+------------------------------------------------------------------------------------+
| (Active Tab Example: Today's Timeline)                                             |
|  09:42 PKT  Clock In (Remote, Device: DESKTOP-AYESHA)                              |
|  09:44 PKT  Task Started: "Update Q4 Reconciliation API"                            |
|  10:15 PKT  [📷 Screenshot] Uploaded (Display 1, Policy v1)      [ View (Audited) ]|
|  11:10 PKT  Sensitive Pause (5m — Reason: Credentials) -> Resumed 11:15            |
|  12:00 PKT  [🎥 Webcam Still] Uploaded (Pending Review)          [ Review (Audited)]|
|  13:05 PKT  Break Started (Short Rest) -> 13:35 Break Ended (30m)                  |
|  14:20 PKT  ⚠ Heartbeat Missed / Sleep Gap (11m)                                   |
+------------------------------------------------------------------------------------+
```

---

## View 4: Screenshots Gallery & Audited Viewer Modal

```text
+------------------------------------------------------------------------------------+
| Screenshots  |  Employee: [ All Permitted v ]  Date: [ 2026-12-04 ]  Status: [All] |
| ⚠ Notice: Viewing or downloading an image creates an immutable Audit Log entry.    |
+------------------------------------------------------------------------------------+
|  +-----------------+   +-----------------+   +-----------------+                   |
|  | [Blurred Thumb /|   | [Blurred Thumb /|   | [Upload Failed] |                   |
|  |  Click to View] |   |  Click to View] |   |  11:42 PKT      |                   |
|  | Ayesha • 10:15  |   | Bilal • 10:30   |   |  Sara • Timeout |                   |
|  +-----------------+   +-----------------+   +-----------------+                   |
+------------------------------------------------------------------------------------+

Modal when clicked (calls Edge: get-evidence-view-url -> 60s signed URL + audit log):
+------------------------------------------------------------------------------------+
| Screenshot Viewer — Ayesha R. | Captured: 2026-12-04 10:15:12 PKT | Policy v1      |
| Session: Remote | Display 1 | Audit ID: #8a2f... logged for actor: admin@co.com    |
+------------------------------------------------------------------------------------+
|                       [ Rendered Private Screenshot Image ]                        |
|                                                                                    |
|  [ <- Previous ]   [ Download (Audited) ]   [ Close ]                [ Next -> ]   |
+------------------------------------------------------------------------------------+
```

---

## View 5: Webcam Verification Review Queue (If Policy Enabled & Granted)

```text
+------------------------------------------------------------------------------------+
| Webcam Verification Queue  |  Filter: [ Pending (4) v ] [ Employee v ] [ Date v ]  |
| Policy: Human review only. Missing/unclear images do NOT mark employee absent.     |
+------------------------------------------------------------------------------------+
| +--------------------------------------+  Metadata & Review Actions                |
| |                                      |  Employee: Ayesha R. (Remote)             |
| |     [ Still Verification Image ]     |  Captured: 2026-12-04 12:00:04 PKT        |
| |     (60s Audited Signed URL)         |  Consent: Accepted v1.0 | OS: Granted     |
| |                                      |                                           |
| +--------------------------------------+  Mark Review Status:                      |
|                                           ( ) Verified                             |
|                                           (•) Not Clear  [Reason required below]   |
|                                           ( ) Not Available                        |
|                                           Reason: [ Backlighting / Camera glare  ] |
|                                           [ Save Review (Logged) ]                 |
+------------------------------------------------------------------------------------+
```

---

## View 6: Monitoring Policies (Super Admin Only — Fixed vs. Randomized UX)

```text
+------------------------------------------------------------------------------------+
| Monitoring Policies — Current Active: Policy v2 (Effective: 2026-12-01 00:00 PKT)  |
| * Policy changes create a new immutable version and NEVER apply retroactively.     |
+------------------------------------------------------------------------------------+
| SCREENSHOT MONITORING                                                              |
|  [x] Enable Screenshot Capture during active sessions                              |
|  Schedule Mode:                                                                    |
|    ( ) Fixed Interval:       Every [ 30 ] minutes                                  |
|    (•) Randomized Window:    Between [ 25 ] and [ 35 ] minutes (disclosed in notice)|
|  Capture Scope:   (•) Employee-selected Work Display   ( ) All Displays            |
|  Invariants:      [✓] Never capture during breaks    [✓] Never capture clocked out |
|  Retention Days:  [ 30 ] days (auto-purged daily)                                  |
|                                                                                    |
| WEBCAM VERIFICATION (Consent & OS-Permission Gated)                                |
|  [x] Enable Still-Image Webcam Verification workflow                               |
|  Interval: [ 60 ] minutes   |   Retention Days: [ 7 ] days                         |
|  Notice Version: [ v1.0 ]   |   Effective From: [ 2026-12-05 00:00 PKT ]           |
|                                                                                    |
|                         [ Publish New Policy Version ]                             |
+------------------------------------------------------------------------------------+
```

---

## View 7: Teams, Schedules, Attendance, Timesheets, Reports & Admin Roles

- **Teams & Schedules:** Assign flexible `work_schedule_templates` (e.g., 40h/week, optional core hours, paid/unpaid break policy, `holidays_and_non_working_days`).
- **Attendance & Correction Requests:** Review flagged `needs_review` sessions (missed clock-outs, heartbeat gaps) and approve/reject employee `correction_requests` (appends `admin_adjustment` event).
- **Timesheets:** Period selector with explicit timezone (`Asia/Karachi`), table showing `Tracked Work` vs `Flexible Target`, `Breaks`, `Gaps`, `Work Mode Split`, and `Approve / Reject` actions.
- **Reports & CSV Export:** 9 MVP reports from Section 9 (Daily Attendance, Weekly/Monthly Timesheet, Working-Hours Summary, Break Duration, Task Completion & Overdue, Tracked Time by Project, Missing Clock-Out / Gaps, Screenshot Success/Failure, Timesheet Approval Status) — every export embeds `Report Timezone` and `Date Range` metadata and records an `audit_logs` entry.
- **Admin & Roles (`Super Admin` only):** Manage employee accounts, assign roles (`Admin`, `Team Lead`, `Employee`), and configure granular `admin_grants` (`scope_type`, `can_view_screenshots`, `can_view_webcam`, `can_manage_employees`, `can_approve_timesheets`).
- **Audit Logs:** Immutable searchable stream filtering by `actor`, `action`, `target_type`, and date range.
