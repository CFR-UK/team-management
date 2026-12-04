# Wireframes — Employee Windows Desktop Application

**Source of Truth:** [docs/product-requirements.md](../product-requirements.md) (Sections 4, B, C, D, E, F)  
**Target Platform:** Windows 10 / Windows 11 (Electron + React + TypeScript)

---

## Global Persistent Chrome & System Tray

Every authenticated screen shares a top status bar and system tray presence so monitoring state is never hidden.

```text
+----------------------------------------------------------------------------------+
| [Logo] Workforce Tracker   | Status: ● CLOCKED IN (Office) | 03:42:18 Today       |
| ● Work Monitoring: ACTIVE (Next check: Fixed 30m / Window 25-35m)  [Sensitive Pause]|
| [Sync: ● Online]  [Webcam: ● Ready / ○ Off]                     [Minimize to Tray]|
+----------------------------------------------------------------------------------+
| Sidebar Nav            | Main Content Area                                       |
|  - Today's Dashboard   |                                                         |
|  - My Tasks            |                                                         |
|  - Attendance & Times  |                                                         |
|  - Activity Timeline   |                                                         |
|  - Policy & Consent    |                                                         |
|  - Settings            |                                                         |
+----------------------------------------------------------------------------------+
```

**Tray Icon States & Context Menu:**
- `Gray`: Signed Out / Clocked Out (zero capture)
- `Green`: Clocked In + Active (monitoring active per policy)
- `Amber`: On Break OR Temporary Sensitive Pause (capture stopped)
- `Red`: Offline Queue Pending / Camera Permission Revoked / Capture Failed
- **Tray Menu:** `Show App`, `Start/End Break`, `Sensitive Pause (5m)`, `Clock Out`, `Sign Out`.

---

## Screen 1: Sign In & Device Gate

```text
+---------------------------------------------------------------+
|                    Workforce Tracker (v1.x)                   |
|                                                               |
|   Email:    [ employee@company.com                         ]  |
|   Password: [ ••••••••••••                                 ]  |
|                                                               |
|   [x] Launch cleanly after Windows sign-in (if permitted)     |
|                                                               |
|                    [     Sign In     ]                        |
|                                                               |
|   Device: DESKTOP-WIN11-04  |  Region/TZ: Asia/Karachi        |
|   * No monitoring runs until you sign in and Clock In.        |
+---------------------------------------------------------------+
```

**States Handled:** Invalid credentials, Device Revoked banner, App Update Required block (`app_version < min_supported_desktop_version`).

---

## Screen 2: Onboarding — Monitoring Policy & Explicit Consent UX

Shown on first login or whenever `notice_version` / `policy_version` changes before enabling capture.

```text
+-----------------------------------------------------------------------------+
| Written Monitoring Policy & Consent (Notice v1.0 | Policy v1)               |
+-----------------------------------------------------------------------------+
| What IS collected while you are Clocked In (never on break / clocked out):  |
|  • Work session clock-in, clock-out, work mode (office/remote), and breaks  |
|  • Tasks and active task timer durations                                    |
|  • Screenshots: [Selected Work Display] at [Fixed 30m | Random 25–35m]      |
|  • Retention: Screenshots auto-deleted after [30] days                      |
|  * We NEVER collect keystrokes, passwords, clipboard, audio, or browsing.   |
|                                                                             |
| [1] Display Selection for Screenshots:                                      |
|     (•) Display 1 — Primary (1920x1080)   ( ) Display 2 — Secondary         |
|     [x] I have read and acknowledge Monitoring Notice v1.0                  |
|                                                                             |
| [2] Webcam Verification (Company Policy — Explicit Consent & OS Permission):|
|     • Still image ONLY (no video, no microphone/audio, no face recognition) |
|     • Captured every [N] min only while Clocked In and not on break         |
|     • Stored separately; auto-deleted after [7] days; human review only     |
|     • You may withdraw consent anytime (manual HR alternative applies)       |
|                                                                             |
|     Windows Camera Permission: [ Granted ✓ ] / [ Request OS Permission ]    |
|     [ Accept Webcam Verification ]    [ Decline / Record Not Granted ]      |
+-----------------------------------------------------------------------------+
```

---

## Screen 3 & 4: Today's Dashboard, Clock In (Work Mode) & Work Timer

### State A: Clocked Out (Before Shift)

```text
+-----------------------------------------------------------------------------+
| Good Morning, Ayesha  |  Thu, Dec 4 (Asia/Karachi)                          |
| Flexible Target Today: 8h 00m  |  Weekly Progress: 24h 15m / 40h 00m        |
+-----------------------------------------------------------------------------+
|  Select Work Mode to Clock In:                                              |
|    (•) Office     ( ) Remote     ( ) Other (Approved)                       |
|                                                                             |
|  [          ▶ CLOCK IN NOW          ]                                       |
|                                                                             |
|  Monitoring Preview: Screenshots (Random 25–35m, Display 1) • Webcam (Ready)|
|  Capture starts ONLY after Clock In.                                        |
+-----------------------------------------------------------------------------+
```

### State B: Clocked In (Active Work Timer + Break Controls)

```text
+-----------------------------------------------------------------------------+
| Session Active (Remote) — Started 09:42 PKT   |  Elapsed: 03:18:44          |
+-----------------------------------------------------------------------------+
|  [ ☕ Start Break ]   [ 🛡 Sensitive Pause ]   [ ⏹ Clock Out ]              |
|                                                                             |
|  ACTIVE TASK TIMER:                                                         |
|  ┌───────────────────────────────────────────────────────────────────────┐  |
|  │ [IN PROGRESS] Update Q4 Reconciliation API   (Project: Core Platform)   │  |
|  │ Elapsed on task: 01:12:09          [ ⏸ Pause ]  [ ✓ Complete ]        │  |
|  └───────────────────────────────────────────────────────────────────────┘  |
|                                                                             |
|  EVIDENCE & MONITORING STATUS:                                              |
|  • Screen Monitoring: ACTIVE (Display 1) — Last capture: 12:31 PKT (Uploaded)|
|  • Webcam Verification: ACTIVE — Last snapshot: 12:00 PKT (Pending Review)  |
+-----------------------------------------------------------------------------+
```

### Modal: Sensitive-Content Pause & Clock-Out With Active Task

```text
+-----------------------------------------------+   +-----------------------------------------------+
| Temporary Sensitive-Content Pause             |   | Clock Out Confirmation                        |
+-----------------------------------------------+   +-----------------------------------------------+
| Screenshot & webcam capture will pause for:   |   | Task "Update Q4 Reconciliation API" is running|
| (•) 5 minutes  ( ) 10 minutes  ( ) 15 minutes |   |                                               |
|                                               |   | What should happen to this task timer?        |
| Reason (recorded in timeline, no details):    |   | (•) Pause task for tomorrow                   |
| [ Banking / Credentials / Personal Matter  v] |   | ( ) Mark task Completed                       |
|                                               |   |                                               |
| [ Cancel ]              [ Pause Capture ]     |   | Reason / Note (required if task remains open):|
+-----------------------------------------------+   | [ Waiting on staging DB migration           ] |
                                                    | [ Cancel ]            [ Confirm Clock Out ]   |
                                                    +-----------------------------------------------+
```

---

## Screen 5: Break Controls (On Break State)

```text
+-----------------------------------------------------------------------------+
| ● ON BREAK — Short Rest (Started 13:05 PKT)         Break Elapsed: 00:14:22 |
+-----------------------------------------------------------------------------+
|  Work timer paused. Screenshot & webcam capture are STRICTLY STOPPED.       |
|  Active task "Update Q4 Reconciliation API" was auto-paused.                |
|                                                                             |
|  Break Type: [ Meal / Prayer / Short Rest / Personal ]                      |
|                                                                             |
|                    [ ▶ End Break & Resume Work ]                            |
+-----------------------------------------------------------------------------+
```

---

## Screen 6 & 7: My Tasks & Add/Edit Task

```text
+-----------------------------------------------------------------------------+
| My Tasks                                              [ + New Personal Task ]|
| Filter: [ All Statuses v ]  [ Project v ]  [ Source: All / Assigned / Mine ]|
+-----------------------------------------------------------------------------+
| Priority | Task Title                  | Project | Est  | Tracked | Action  |
|----------|-----------------------------|---------|------|---------|---------|
| URGENT   | Fix RLS policy test failure | Core    | 90m  | 01:12   | [▶/⏸]   |
|          | (Assigned by: Team Lead)    |         |      |         | [Edit]  |
| NORMAL   | Draft API docs              | Core    | 60m  | 00:00   | [▶]     |
|          | (Self-created)              |         |      |         | [Block] |
+-----------------------------------------------------------------------------+
```

**Add/Edit Task Drawer:** Title (req), Description, Project/Client, Priority (`Low/Normal/High/Urgent`), Due Date, Estimate (min), Status (`Todo/In Progress/Blocked [requires reason]/Completed`), Completion Note.

---

## Screen 8: My Attendance & Timesheets (+ Correction Request)

```text
+-----------------------------------------------------------------------------+
| My Attendance & Timesheets   |  Period: Dec 1 – Dec 7, 2026 (Asia/Karachi)  |
+-----------------------------------------------------------------------------+
| Weekly Target: 40h 00m  |  Tracked Work: 32h 10m  |  Breaks: 2h 30m         |
| Timesheet Status: [ DRAFT ]           [ Request Correction ] [ Submit Week ]|
+-----------------------------------------------------------------------------+
| Date   | Mode   | In    | Out   | Breaks | Work   | Target | Gaps | Status  |
|--------|--------|-------|-------|--------|--------|--------|------|---------|
| Dec 01 | Office | 09:50 | 18:15 | 00:30  | 07:55  | 08:00  | 0m   | OK      |
| Dec 02 | Remote | 10:12 | 19:00 | 00:45  | 08:03  | 08:00  | 12m* | Gap Flag|
| Dec 03 | Remote | 09:30 |  --   | 00:30  |  --    | 08:00  | --   | NeedsRev|
+-----------------------------------------------------------------------------+
* Dec 03 missing clock-out -> [Submit Correction Request] button inline.
```

---

## Screen 9: My Activity Timeline

Vertical chronological feed for any selected day combining:
- `09:50` Clock In (`office`)
- `09:52` Task Started: *Fix RLS policy test failure*
- `10:22` Screenshot Captured (`Display 1`, `Uploaded`, `Policy v1`)
- `11:15` Sensitive Pause (5m — *Credentials*) -> `11:20` Resumed
- `13:05` Break Started -> `13:35` Break Ended (30m)
- `15:10` Heartbeat Missed / PC Sleep (12m gap shown transparently)
- `18:15` Clock Out

---

## Screen 10 & 11: Policy & Consent Status + Settings / Sign Out

- **Policy & Consent Screen:** Displays currently active `monitoring_policy_versions` details (fixed vs randomized range, retention days), current display selection (changeable while clocked in or before clock in), webcam consent status (`Accepted` / `Not Granted` / `Withdrawn`), button to **Withdraw Webcam Consent** or **Raise Evidence Dispute**, and link to read full written policy.
- **Settings Screen:** Windows startup opt-in toggle, display selector, notification preferences, diagnostic log export (scrubbed of secrets/images), app version & update status, and **Sign Out** (blocked or warns to Clock Out first).
