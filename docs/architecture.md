# System Architecture — Workforce Management & Time Tracking System

**Source of Truth:** [docs/product-requirements.md](product-requirements.md)  
**Stage:** Stage 0 — Architecture & Planning (No application code implemented yet)  
**Target Team Size:** 15–20 employees (scalable architecture for multi-team growth)  
**Target Employee OS:** Windows 10 / Windows 11  

---

## 1. Architectural Principles & Non-Negotiable Constraints

1. **Transparent Timekeeping, Not Covert Surveillance**
   - Every monitoring mechanism (screenshot capture and still-image webcam verification) requires documented policy notice, explicit UI visibility, and operating-system permissions.
   - Zero hidden capture, zero keylogging, zero microphone/audio recording, zero clipboard inspection, zero personal browsing-history tracking, and zero biometric/facial recognition.
2. **Server-Authoritative Truth & Append-Only Ledger**
   - Work sessions, breaks, task timers, and policy changes are recorded in an append-only event ledger (`time_events`).
   - Backend server timestamps (`received_at_server` / `now()`) are authoritative; client timestamps (`occurred_at_client`) are preserved for offline context and clock-skew detection.
   - Corrections and admin adjustments append new auditable events rather than mutating or deleting historical records.
3. **Zero Trust on Client Claims & Defense-in-Depth**
   - Neither the Electron desktop app nor the Admin Web Dashboard ever ships or accesses the Supabase `service_role` key.
   - All client requests use a user-authenticated Supabase JWT (`anon`/publishable key + user session) governed by PostgreSQL Row Level Security (RLS).
   - Privileged actions (creating/deactivating users, issuing signed evidence URLs with mandatory audit logging, executing retention deletion, publishing policies) execute exclusively inside Supabase Edge Functions after server-side role verification.
4. **No Fabricated Work Time**
   - App exit, Windows sleep/lock, or network drops emit status/gap signals (`heartbeat_missed`, `screen_locked`, `app_offline`) rather than inventing active work duration.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph WindowsPC["Employee Windows 10/11 PC"]
        subgraph ElectronApp["Electron Desktop App"]
            Renderer["Renderer Process\n(React + TypeScript + Strict CSP)"]
            Preload["Preload Bridge\n(contextIsolation=true, Zod IPC)"]
            Main["Main Process\n(Session State, Timer, PowerMonitor,\nScreenshot Scheduler, Sync Worker)"]
            LocalStore[("Encrypted Local Queue\n(SQLite + Electron safeStorage)")]
            OSCap["Windows DesktopCapturer\n& Explicit Media Capture"]
            Renderer <-->|Typed IPC| Preload
            Preload <-->|Validated Channels| Main
            Main <--> LocalStore
            Main --> OSCap
        end
    end

    subgraph VercelCloud["Vercel Edge / Static Hosting"]
        AdminWeb["Admin Web Dashboard\n(React + Vite + TypeScript)"]
    end

    subgraph SupabaseCloud["Supabase Platform (Dev / Staging / Prod Isolated)"]
        Auth["Supabase Auth\n(JWT, MFA-ready, Device Sessions)"]
        PostgREST["PostgreSQL + PostgREST\n(RLS Enforced on All Tables)"]
        Realtime["Supabase Realtime\n(Live Status, Policy Updates)"]
        EdgeFn["Supabase Edge Functions\n(Deno / TypeScript Privileged APIs)"]
        StorageShots[("Private Bucket:\nevidence-screenshots")]
        StorageCam[("Private Bucket:\nevidence-webcam")]

        EdgeFn --> Auth
        EdgeFn --> PostgREST
        EdgeFn --> StorageShots
        EdgeFn --> StorageCam
        PostgREST --> Realtime
    end

    Main -->|HTTPS + User JWT| Auth
    Main -->|HTTPS + User JWT| PostgREST
    Main -->|HTTPS + User JWT| EdgeFn
    Main -->|Signed Upload URL| StorageShots
    Main -->|Signed Upload URL| StorageCam
    Main <-->|WSS + User JWT| Realtime

    AdminWeb -->|HTTPS + User JWT| Auth
    AdminWeb -->|HTTPS + User JWT| PostgREST
    AdminWeb -->|HTTPS + User JWT| EdgeFn
    AdminWeb -->|Short-Lived Signed URL| StorageShots
    AdminWeb -->|Short-Lived Signed URL| StorageCam
    AdminWeb <-->|WSS + User JWT| Realtime
```

---

## 3. Monorepo Architecture

The repository uses a **pnpm workspaces + Turborepo** TypeScript monorepo so domain models, Zod validation schemas, and flexible-hour calculation logic are shared across the Electron app, Admin Web Dashboard, and Supabase Edge Functions without drift.

```text
team-management/
├── .github/
│   └── workflows/
│       ├── ci.yml                     # Lint, typecheck, unit tests, RLS tests, build checks
│       └── release-desktop.yml        # Signed Windows installer build (manual/tag trigger)
├── apps/
│   ├── admin-web/                     # React + Vite + TypeScript (Vercel)
│   │   ├── src/
│   │   │   ├── app/                   # Router, auth provider, RBAC route guards
│   │   │   ├── features/              # Overview, Live Monitor, Employees, Teams, Tasks,
│   │   │   │                          # Attendance, Timesheets, Evidence, Reports, Policies, Audit
│   │   │   ├── lib/                   # Supabase browser client, Edge Function typed client
│   │   │   └── components/            # App-specific layouts and data tables
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   └── vercel.json                # CSP & security headers
│   └── employee-desktop/              # Electron + React + TypeScript (Windows 10/11)
│       ├── electron/
│       │   ├── main/                  # App lifecycle, tray, indicator window, IPC handlers,
│       │   │                          # powerMonitor, capture engine, sync worker, auto-updater
│       │   ├── preload/               # Narrow contextBridge API (no raw ipcRenderer)
│       │   └── storage/               # Local SQLite event queue + safeStorage key sealing
│       ├── src/                       # Renderer React UI (Dashboard, Tasks, Timeline, Consent, Settings)
│       └── electron-builder.yml       # NSIS Windows installer & code-signing configuration
├── packages/
│   ├── shared-types/                  # Database DTOs, enums, IPC contracts, API request/response types
│   ├── validation/                    # Zod schemas for events, tasks, policies, IPC & Edge payloads
│   ├── time-engine/                   # Deterministic flexible-hour, break, overlap & reconciliation engine
│   └── ui/                            # Shared design tokens and React UI primitives (badges, status pills)
├── supabase/
│   ├── config.toml                    # Local Supabase CLI config
│   ├── migrations/                    # Ordered PostgreSQL DDL, RLS policies, indexes, functions
│   ├── seed/                          # Dev-only seed scripts (never production credentials)
│   ├── functions/                     # Privileged Deno Edge Functions
│   │   ├── _shared/                   # Auth verification, RBAC helpers, audit logger, CORS
│   │   ├── sync-events/               # Idempotent offline/online event ingestion & reconciliation
│   │   ├── manage-user/               # Super Admin user creation, role grant, deactivation
│   │   ├── register-device/           # Device registration, version check, revocation enforcement
│   │   ├── request-upload-url/        # Validates active session/consent/policy; issues upload URL
│   │   ├── confirm-evidence-upload/   # Verifies uploaded object MIME/size; records evidence metadata
│   │   ├── get-evidence-view-url/     # Authorizes role/grant, writes audit log, returns short-lived URL
│   │   ├── publish-policy/            # Creates immutable monitoring_policy_versions snapshot + audit
│   │   ├── reconcile-timesheet/       # Computes/validates timesheet period & handles approvals/corrections
│   │   └── retention-cleanup/         # Scheduled cron job to purge expired evidence files & mark deleted
│   └── tests/                         # pgTAP / Vitest RLS isolation and ledger reconciliation tests
├── docs/
│   ├── product-requirements.md        # Approved source-of-truth specification
│   ├── architecture.md                # This document
│   ├── database-design.md             # Schema, ERD, constraints, ledger rules, hour calculations
│   ├── rls-matrix.md                  # Complete RBAC + RLS matrix across tables & storage
│   ├── threat-model.md                # STRIDE analysis, privacy controls, mitigations
│   ├── data-flows.md                  # End-to-end Mermaid sequence & data-flow diagrams
│   ├── open-decisions.md              # Unresolved operational/policy items for owner approval
│   ├── implementation-plan.md         # Phased Stage 1-6 delivery plan and exit criteria
│   └── wireframes/
│       ├── employee-app.md            # Windows desktop app screen & interaction wireframes
│       └── admin-dashboard.md         # Admin web dashboard screen & interaction wireframes
├── .env.example                       # Placeholder env var names only
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
└── tsconfig.base.json
```

### Shared Packages Responsibilities

| Package | Consumers | Purpose |
|---|---|---|
| `@wfm/shared-types` | `admin-web`, `employee-desktop`, `supabase/functions` | Canonical TypeScript enums (`UserRole`, `WorkMode`, `SessionStatus`, `EventType`, `EvidenceType`, `ReviewStatus`), entity shapes, IPC contracts |
| `@wfm/validation` | `admin-web`, `employee-desktop` (Main + Renderer), `supabase/functions` | Strict Zod schemas for IPC payloads, time event metadata, task mutations, policy versions, correction requests |
| `@wfm/time-engine` | `admin-web`, `employee-desktop`, `supabase/functions` | Pure functions computing tracked work seconds, break deductions, flexible daily/weekly target progress, gap detection, and ledger-to-timesheet reconciliation |
| `@wfm/ui` | `admin-web`, `employee-desktop` | Accessible status indicators, timelines, badges, and theme tokens ensuring consistent status terminology (`clocked_in`, `on_break`, `offline`, `clocked_out`) |

---

## 4. Employee Windows Desktop Application Architecture

### 4.1 Electron Process Isolation & Security Boundary

Electron strictly isolates privileged OS operations in the **Main process**, exposing only an explicit, schema-validated interface through **Preload** to the sandboxed **Renderer**.

```mermaid
flowchart LR
    subgraph Renderer["Renderer Process (Untrusted UI Layer)"]
        ReactUI["React UI Components"]
        LocalState["TanStack Query / UI State"]
    end

    subgraph Preload["Preload Script (Strict Bridge)"]
        Bridge["contextBridge.exposeInMainWorld('wfmApi', {...})"]
    end

    subgraph Main["Main Process (Privileged OS & Network Layer)"]
        IPCGuard["IPC Sender & Zod Validator"]
        SessionMgr["Session & Timer Coordinator"]
        OfflineDB["Local SQLite Queue\n(safeStorage Encrypted)"]
        SyncWorker["Idempotent Sync Worker"]
        CaptureMgr["Screenshot Capture\n(desktopCapturer)"]
        WebcamMgr["Consent-Gated Still Camera\n(Explicit Opt-In Window/Prompt)"]
        PowerHook["Windows powerMonitor\n& App Lifecycle"]
        TrayIndicator["System Tray + Always-Visible\nMonitoring Indicator Pill"]
    end

    ReactUI -->|Typed Method Calls| Bridge
    Bridge <-->|Whitelisted invoke/on Channels| IPCGuard
    IPCGuard --> SessionMgr
    SessionMgr --> OfflineDB
    OfflineDB --> SyncWorker
    SessionMgr --> CaptureMgr
    SessionMgr --> WebcamMgr
    PowerHook --> SessionMgr
    SessionMgr --> TrayIndicator
```

**Mandatory Electron Security Controls:**
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on all `BrowserWindow` instances.
- Strict Content Security Policy (`default-src 'self'`; explicit `connect-src` allowlist for Supabase HTTPS/WSS endpoints only; `script-src 'self'`; no `unsafe-eval`).
- `will-navigate` and `setWindowOpenHandler` blocked against external origins; external help links open only via validated `https://` allowlist in `shell.openExternal`.
- IPC validation: every `ipcMain.handle` verifies `event.senderFrame.url` matches the app origin/bundle and validates input payloads with `@wfm/validation` Zod schemas.
- **No raw Node/Electron primitives** (`ipcRenderer`, `fs`, `child_process`, `os`) exposed to Renderer.
- **Sensitive token storage:** Supabase auth refresh/session tokens and the SQLite queue HMAC/encryption key are sealed via Electron `safeStorage` (backed by Windows DPAPI per-user credentials) and never stored in `localStorage` or plaintext files.

### 4.2 Local Offline Queue & Synchronization

- **Local Persistence:** `better-sqlite3` (or encrypted SQLite via `sqlcipher` / `safeStorage`-encrypted payload blobs) stored in `%APPDATA%\<AppName>\queue.db`.
- **Queued Record Contents:**
  - `local_seq` (monotonic integer)
  - `idempotency_key` (UUIDv4 generated at event creation)
  - `event_type`, `session_local_ref`, `task_id`, `occurred_at_client` (ISO UTC), `device_id`, `payload_json`
  - `integrity_tag` (HMAC-SHA256 using device-bound `safeStorage` key to detect accidental corruption or casual file edits)
  - `sync_state` (`pending` | `syncing` | `synced` | `rejected`)
- **Sync Rules:**
  - Triggered immediately on event creation when online, on network reconnect (`net.isOnline()` / reachability probe), and on a periodic retry backoff (`5s -> 15s -> 60s -> 5m`).
  - Batched in causal order (`local_seq ASC`) to the `sync-events` Edge Function.
  - Server enforces idempotency via `(employee_id, idempotency_key)` unique index, assigns authoritative `received_at_server`, checks monotonic/plausibility bounds, and flags anomalies (`clock_skew_detected`, `overlap_conflict`, `stale_offline_event`) without dropping original evidence.
  - **No offline screenshot queuing across long disconnects (policy boundary):** Per [product-requirements.md](product-requirements.md) Section D, if offline at a scheduled capture instant, the app **does not** invent a schedule or backfill screenshots of past activity; it records a `screenshot_missed_offline` status/event and resumes the schedule upon reconnection. (Wait-for-upload retries of an *already-captured* eligible frame during a brief transient drop are bounded by a short expiry window, e.g., 10 minutes, and discarded if stale/clocked out—detailed in [open-decisions.md](open-decisions.md)).

### 4.3 Desktop Screenshot Capture Architecture

- **Eligibility Gate (All 6 conditions must be `true` simultaneously in Main Process):**
  1. Authenticated employee session is valid and device is not revoked.
  2. Current `work_sessions.status === 'active'` (explicitly **NOT** `on_break`, `closed`, or `clocked_out`).
  3. Active `monitoring_policy_versions` snapshot has `screenshot_enabled === true` and `effective_from <= now()`.
  4. Employee is not currently in a temporary **Sensitive-Content Pause** (`sensitive_pause_until` inactive).
  5. Employee has acknowledged the active policy notice version and OS screen capture is permitted.
  6. A valid target display (`selected_display` chosen by employee, or `all_displays` if configured by policy) is attached and unlocked (Windows session not locked via `powerMonitor`).
- **Scheduling Modes:**
  - **Fixed Mode:** Anchor at `session.clock_in_at` (or last capture/break-end/resume timestamp), schedule next trigger at `+ screenshot_interval_minutes`.
  - **Randomized Mode:** Choose uniform random offset in `[random_min_interval_minutes, random_max_interval_minutes]` immediately after session start / break end / prior capture. Range is visibly disclosed to the employee in the Monitoring Policy view.
- **Capture & Upload Pipeline:**
  1. Main process invokes `desktopCapturer.getSources({ types: ['screen'], thumbnailSize })` targeting the selected display ID.
  2. Converts frame to WebP/JPEG (configurable quality, e.g. WebP ~75% / max 1920px width) in memory—**never written unencrypted to permanent disk**.
  3. Updates visible indicator badge ("Screenshot captured at HH:MM") and emits UI notification/toast if configured.
  4. Calls `request-upload-url` Edge Function → receives short-lived Supabase Storage signed upload URL + `evidence_id` reservation (`upload_status = 'pending'`).
  5. Uploads compressed bytes directly to private bucket `evidence-screenshots`.
  6. Calls `confirm-evidence-upload` Edge Function → updates `upload_status = 'uploaded'`.
  7. On failure (offline, permission denied, display disconnected, upload timeout), records exact reason (`capture_failed_permission`, `capture_failed_no_display`, `upload_failed`, `skipped_offline`, `skipped_sensitive_pause`) so failures are transparent and never faked as successes.

### 4.4 Consent-Gated Webcam Verification Architecture

- **Strict Preconditions:**
  - Enabled by organization policy (`webcam_enabled === true`).
  - Employee has explicitly accepted the current `notice_version` + `policy_version` in `consent_records` (`status = 'accepted'`).
  - Windows OS camera permission is granted (`systemPreferences.getMediaAccessStatus('camera') === 'granted'` / OS media prompt accepted).
  - Session is `active` (not `on_break`, not `clocked_out`, not Windows-locked).
- **Execution Design (No Covert Capture):**
  - When a scheduled verification snapshot is due, the Desktop App displays a **persistent, unmistakable camera-active indicator** (tray + floating/header indicator).
  - Opens a minimal, single-frame still-image capture path (via dedicated visible capture view or isolated media helper) with `audio: false` strictly enforced (`getUserMedia({ video: { deviceId }, audio: false })`), captures **one still frame**, and immediately stops all `MediaStreamTrack` tracks so the Windows hardware camera LED turns off within <1 second.
  - **Zero continuous video, zero microphone access, zero face recognition or biometric hashing.**
  - If consent is withdrawn, missing, or Windows camera permission is denied/revoked, Main process halts webcam scheduling immediately, logs `consent_withdrawn` or `camera_permission_denied`, creates a `not_available` verification status record without bypassing OS settings, and prompts the employee with transparent status + help options.
  - Uploads still image to separate private bucket `evidence-webcam` with stricter RLS and shorter retention (`webcam_retention_days`).

### 4.5 Windows Tray, Visible Indicator & Diagnostics

- **System Tray Icon:** Color-coded state (`Gray` = Signed Out / Clocked Out, `Green` = Clocked In + Monitoring Active, `Amber` = On Break / Sensitive Pause, `Red` = Offline / Sync Attention / Permission Issue).
- **Persistent Monitoring Indicator:** Unobtrusive always-visible status pill inside the app header + optional compact always-on-top status badge when minimized so the employee always knows whether screen/camera monitoring is active or paused.
- **Diagnostics:** Rotating local log files (`electron-log`) scrubbed of JWTs, passwords, screenshot bytes, and PII for support troubleshooting.
- **Updates & Distribution:** Signed Windows NSIS installer (`electron-builder`) with version check against `app_config.min_supported_desktop_version` enforced at login/session start.

---

## 5. Admin Web Dashboard Architecture

- **Tech Stack:** React 18+, Vite, TypeScript (strict), Tailwind CSS, TanStack Router/React Router, TanStack Query, Zod, Recharts (for objective metric breakdowns—never simplistic productivity scores).
- **Hosting:** Vercel (Preview deployments per PR, Production deployment on protected `main` branch).
- **Security Headers (`vercel.json`):** Strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` denying camera/microphone/geolocation on the Admin Web app itself.
- **Role-Aware Navigation & Server Enforcement:**
  - UI hides routes unauthorized for the signed-in role (`Team Lead` vs `Admin` vs `Super Admin`), while all actual authorization is enforced by PostgreSQL RLS and Edge Functions.
  - `Employee` role logging into the web URL sees only an informational self-service summary or redirect notice (depending on owner decision in [open-decisions.md](open-decisions.md)); they cannot view admin routes or other employees.
- **Permission-Checked Evidence Viewer:**
  - Thumbnails/images are **never** publicly URL-addressable.
  - Viewing or downloading any screenshot or webcam verification image invokes `get-evidence-view-url`, which verifies `role` + scoped `admin_grants` + team membership, writes an immutable `audit_logs` record (`evidence_viewed` / `evidence_downloaded`), and returns a 60-second signed URL.
- **Realtime Live Monitor:**
  - Subscribes to Supabase Realtime changes on `work_sessions` and `devices` (filtered by RLS so Team Leads receive events only for their assigned team) to update live status (`clocked_in`, `on_break`, `offline/heartbeat_missing`, `clocked_out`) and work mode (`office`, `remote`, `other`).

---

## 6. Supabase Backend & Edge Function Architecture

### 6.1 Core Services

| Component | Usage | Security Boundary |
|---|---|---|
| **Supabase Auth** | Email/password (+ optional MFA/SSO later) for employees & admins; issues short-lived JWTs | Role stored in PostgreSQL `profiles.role` (and mirrored read-only into `app_metadata` by privileged function/trigger—never `user_metadata`) |
| **PostgreSQL + RLS** | All business tables, append-only `time_events`, schedules, tasks, policies, audit logs | RLS enabled on 100% of exposed tables; `SECURITY DEFINER` helper functions lock `search_path` |
| **Private Storage** | Two isolated private buckets: `evidence-screenshots` and `evidence-webcam` | Public access disabled (`public = false`); access strictly via Edge-issued short-lived signed URLs |
| **Supabase Realtime** | Live session status, task updates, policy version broadcast | Realtime authorization respects PostgreSQL RLS policies |
| **Edge Functions** | Privileged multi-step workflows, audit-logged evidence access, retention cleanup | Runs with `service_role` inside Deno runtime only; validates caller JWT first before elevating |

### 6.2 Edge Function Inventory

| Function | Caller Roles | Responsibility |
|---|---|---|
| `sync-events` | Employee (own session) | Validates batch Zod schemas, deduplicates `idempotency_key`, enforces single open session, updates derived `work_sessions`/`breaks`/`task_time_entries`, flags anomalies |
| `register-device` | Authenticated User | Registers/updates Windows machine metadata, checks `revoked_at` and minimum app version, rotates active device state |
| `request-upload-url` | Employee (active session) | Verifies active session, not on break, active policy version, and (for webcam) active consent; inserts pending `evidence` row and returns 120s signed upload URL |
| `confirm-evidence-upload` | Employee (owner) | Confirms Storage object exists, validates MIME (`image/webp`/`image/jpeg`) & max byte size, marks `upload_status = 'uploaded'` or `'failed'` |
| `get-evidence-view-url` | Super Admin, authorized Admin/Team Lead, or Employee (own metadata/status if permitted) | Verifies role + `admin_grants` + team scope, writes `audit_logs` (`evidence_viewed`), returns 60s signed read URL |
| `manage-user` | Super Admin (all), Admin (employees only if granted) | Invites/creates users, updates `team_id`/status, enforces "Admins cannot promote themselves or create Super Admins", logs to `audit_logs` |
| `publish-policy` | Super Admin only | Creates immutable `monitoring_policy_versions` row with `effective_from`, closes/archives prior active pointer, writes before/after diff to `audit_logs` |
| `reconcile-timesheet` | Employee (submit/correction), Team Lead / Admin / Super Admin (approve/reject/adjust) | Recomputes hours from `time_events` using `@wfm/time-engine`, transitions `timesheet_approvals`, appends `admin_adjustment` events on edits |
| `export-report` | Super Admin, Admin, Team Lead (team-scoped) | Generates timezone-aware CSV reports with explicit date range/timezone headers and logs export to `audit_logs` |
| `retention-cleanup` | Supabase Cron / Internal Scheduler | Queries `evidence` where `delete_after <= now()` and `deleted_at IS NULL`, deletes Storage object first, marks row purged, writes summary to `audit_logs` |

---

## 7. Flexible Working-Hour Calculation Model

No universal 9 AM–6 PM shift is hard-coded anywhere in the codebase.

1. **Schedule Resolution:** For any employee $E$ on local organization date $D$ (default `Asia/Karachi`, stored as `organizations.timezone`), resolve the active `employee_schedule_assignments` row where `effective_from <= D <= effective_to`, yielding a `work_schedule_templates` record:
   - `work_days` (e.g., `['mon','tue','wed','thu','fri']`)
   - `target_minutes_per_day` (nullable if weekly-only target) and `target_minutes_per_week`
   - `core_hours_start` / `core_hours_end` (nullable; informational collaboration window only)
   - `break_policy_id` (`min_break_minutes`, `max_break_minutes`, `counts_toward_work_target`)
2. **Holiday / Leave Overlay:** Check `holidays_and_non_working_days` (global or team scope) and approved leave entries (if enabled) so expected target for non-working days is `0` rather than marking an employee "absent".
3. **Actual Work Calculation (from `time_events`):**
   - Total Session Span = $\sum (\text{clock\_out} - \text{clock\_in})$
   - Break Duration = $\sum (\text{break\_end} - \text{break\_start})$
   - Heartbeat Gap Duration = intervals exceeding threshold (e.g., > 5 min without heartbeat / PC sleep / app closed) flagged separately as `gap_seconds` so gaps are transparent.
   - Net Tracked Work = Total Session Span minus Unpaid Break Duration (and excluding any unverified/adjusted intervals if an admin explicitly records an `admin_adjustment` event).
4. **Reporting Output:** Displays `actual_work_minutes` vs `target_minutes`, `break_minutes`, `gap_minutes`, and `work_mode` breakdown (`office` / `remote` / `other`), without labeling flexible employees "late" for starting outside a fixed 9 AM hour.

---

## 8. Environment Separation & CI/CD

| Environment | Supabase Project | Web Hosting | Desktop Build | Credentials & Data |
|---|---|---|---|---|
| **Local Dev** | Local Supabase CLI (`localhost:54321`) | Vite Dev Server (`localhost:5173`) | Electron Dev Mode | Synthetic seed data only; `.env.local` gitignored |
| **Staging / QA** | Dedicated Staging Supabase Project | Vercel Preview Branches | Unsigned / Dev-signed internal test installer | Synthetic QA team; RLS test suite runs here |
| **Production** | Dedicated Production Supabase Project (PITR + daily backups) | Vercel Production (`main` branch) | Code-signed Windows NSIS installer + release channel | Strict MFA for Super Admins; zero shared keys with Staging |

**GitHub Branch Protection & CI:**
- `main` branch protected: requires PR review, passing CI (`pnpm lint`, `pnpm typecheck`, `pnpm test`, `supabase test db` RLS isolation checks, `pnpm build`).
- `.env.example` committed with placeholder names only; pre-commit/CI secret scanning blocks accidental commit of service-role keys.
