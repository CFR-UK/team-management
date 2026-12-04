# System Data Flows — Workforce Management & Time Tracking System

**Source of Truth:** [docs/product-requirements.md](product-requirements.md)  
**Companion Architecture:** [docs/architecture.md](architecture.md)  

All diagrams below reflect strict client-server boundaries: the Windows Desktop App uses only the Supabase publishable/anon key + authenticated user JWT, and privileged mutations/storage authorizations execute in Supabase Edge Functions backed by PostgreSQL RLS.

---

## 1. Authentication, Device Registration & Version Gate

```mermaid
sequenceDiagram
    autonumber
    actor Emp as Employee (Windows PC)
    participant UI as Electron Renderer
    participant Main as Electron Main + safeStorage
    participant Auth as Supabase Auth
    participant Edge as Edge: register-device
    participant DB as PostgreSQL (RLS)

    Emp->>UI: Enter email & password
    UI->>Main: IPC auth:signIn(credentials)
    Main->>Auth: signInWithPassword()
    Auth-->>Main: Access JWT + Refresh Token
    Main->>Main: Seal tokens via Windows DPAPI (safeStorage)
    Main->>Edge: POST /register-device (device_fingerprint, OS, app_version)
    Edge->>DB: Check profiles.is_active & min_supported_desktop_version
    alt Device revoked or app_version < min_supported
        Edge-->>Main: 403 DEVICE_REVOKED / UPDATE_REQUIRED
        Main-->>UI: Show update or revocation screen (block session start)
    else Authorized
        Edge->>DB: Upsert devices (last_seen_at, status='active')
        Edge->>DB: Fetch active monitoring_policy_versions & employee consent_records
        Edge-->>Main: Device OK + active policy + consent state
        Main-->>UI: Render Today's Dashboard (Clocked Out state)
    end
```

---

## 2. Clock In, Work-Mode Selection & App Restart Recovery

Prevents duplicate open sessions on double-clicks or app restarts and records explicit hybrid work mode (`office`, `remote`, `other`).

```mermaid
sequenceDiagram
    autonumber
    actor Emp as Employee
    participant UI as Electron Renderer
    participant Main as Electron Main
    participant Queue as Local SQLite Queue
    participant Sync as Edge: sync-events
    participant DB as PostgreSQL

    Note over Emp,DB: Case A — Fresh Clock In
    Emp->>UI: Select Work Mode (office / remote / other) & click Clock In
    UI->>Main: IPC session:clockIn(work_mode, idempotency_key)
    Main->>Main: Guard: reject if local state already active/pending
    Main->>Queue: Enqueue clock_in (occurred_at_client, idempotency_key)
    Main->>Sync: POST /sync-events (batch)
    Sync->>DB: Check unique partial index (one open session per employee)
    alt No open session exists
        Sync->>DB: Insert time_events (received_at_server = now())
        Sync->>DB: Insert work_sessions (status='active', work_mode, clock_in_at=now())
        Sync-->>Main: 200 OK (canonical session_id, clock_in_at)
    else Open session already exists (e.g., double click / multi-device)
        Sync-->>Main: 200 OK / 409 Existing Open Session returned
    end
    Main-->>UI: Display active timer anchored to server clock_in_at

    Note over Emp,DB: Case B — App Crash / Restart While Clocked In
    Emp->>Main: Re-launches Windows Desktop App
    Main->>DB: Query work_sessions WHERE employee_id=uid() AND status IN ('active','on_break')
    DB-->>Main: Returns existing open session + last time_event
    Main->>Queue: Enqueue app_online event (gap recorded since last heartbeat)
    Main->>Sync: POST /sync-events
    Main-->>UI: Reconnect to existing open session (no duplicate session created)
```

---

## 3. Offline Event Queue, Idempotent Sync & Gap Handling

Ensures offline resilience without fabricating active time during Windows sleep, app exit, or disconnected intervals.

```mermaid
flowchart TD
    A[Employee Action or System Signal\nclock_in / break_start / task_start /\nscreen_locked / app_offline] --> B[Main Process generates UUIDv4 idempotency_key\n& attaches occurred_at_client UTC]
    B --> C[Compute HMAC-SHA256 with safeStorage key\nWrite to local SQLite queue: state='pending']
    C --> D{Network Online?}
    D -- No --> E[Keep in SQLite queue\nShow 'Offline — Pending Sync' badge in UI]
    E --> F[Retry on network reconnect or backoff timer]
    D -- Yes --> G[POST /sync-events in local_seq order]
    F --> G
    G --> H{Edge Function Validation}
    H -- Duplicate idempotency_key --> I[Return existing server receipt\nMark local state='synced']
    H -- Valid new event --> J[Insert immutable time_events row\nwith received_at_server = now]
    J --> K{Clock skew > threshold or\ngap since last heartbeat?}
    K -- Yes --> L[Preserve raw timestamps;\nflag anomaly/gap for transparent review]
    K -- No --> M[Update derived work_sessions /\nbreaks / task_time_entries]
    L --> M
    M --> I
```

---

## 4. Task Management & Non-Overlapping Task Timer

Guarantees at most one active task timer per employee and clean interaction with breaks and clock-out.

```mermaid
sequenceDiagram
    autonumber
    actor Emp as Employee
    participant UI as Electron Renderer
    participant Main as Electron Main
    participant Sync as Edge: sync-events
    participant DB as PostgreSQL

    Emp->>UI: Click Start Timer on Task B
    UI->>Main: IPC task:startTimer(task_id=B)
    Main->>DB: Check active session (must be 'active', not 'on_break' or 'closed')
    alt Task A timer is currently running
        Main-->>UI: Prompt: "Task A is running. Pause Task A and start Task B?"
        Emp->>UI: Confirm switch
        Main->>Sync: Enqueue [task_pause(Task A), task_start(Task B)]
    else No task timer running
        Main->>Sync: Enqueue [task_start(Task B)]
    end
    Sync->>DB: Close any open task_time_entries row (ended_at=now(), duration_seconds)
    Sync->>DB: Insert new task_time_entries row for Task B (partial unique index enforces 1 open timer)
    Sync-->>Main: Confirm active Task B timer

    Note over Emp,DB: Break or Clock Out while Task B is active
    Emp->>UI: Click Start Break (or Clock Out)
    alt Clock Out with active task
        UI-->>Emp: Require completion/pause note or reason before closing session
    end
    Main->>Sync: Enqueue task_pause(Task B, reason) + break_start / clock_out
    Sync->>DB: Reconcile task_time_entries & update work_sessions status
```

---

## 5. Screenshot Capture & Upload (Fixed & Randomized Modes)

Enforces all 6 eligibility gates in the Electron Main process and never captures during breaks, clock-out, lock screen, or sensitive-content pauses.

```mermaid
sequenceDiagram
    autonumber
    participant Main as Electron Main Scheduler
    participant Power as Windows powerMonitor
    participant Cap as desktopCapturer
    participant EdgeReq as Edge: request-upload-url
    participant Storage as Storage: evidence-screenshots
    participant EdgeConf as Edge: confirm-evidence-upload
    participant DB as PostgreSQL

    Main->>Main: Compute next trigger:\nFixed = +interval_minutes\nRandomized = random(min, max) minutes
    Note over Main: Timer fires
    Main->>Power: Check session state, break state,\nsensitive_pause, screen lock, OS permission
    alt Any gate fails (clocked out, on break, locked, paused, offline)
        Main->>DB: Record non-capture status event\n(skipped_break / skipped_sensitive_pause / skipped_offline / capture_failed)
        Main->>Main: Update visible indicator ("Capture paused/skipped")
    else All 6 gates pass
        Main->>Cap: Capture selected_display (or all_displays per policy)
        Cap-->>Main: In-memory bitmap -> WebP buffer (no unencrypted disk write)
        Main->>EdgeReq: POST /request-upload-url (session_id, policy_id, evidence_type='screenshot')
        EdgeReq->>DB: Verify session.status='active' & policy active
        EdgeReq->>DB: Insert evidence row (upload_status='pending')
        EdgeReq-->>Main: Signed Upload URL (120s TTL) + evidence_id
        Main->>Storage: PUT WebP bytes to Signed Upload URL
        alt Upload succeeds
            Main->>EdgeConf: POST /confirm-evidence-upload (evidence_id)
            EdgeConf->>Storage: Verify object metadata (MIME, byte size <= limit)
            EdgeConf->>DB: Update evidence (upload_status='uploaded', delete_after)
            Main->>Main: Update indicator: "Last captured at HH:MM"
        else Upload fails
            Main->>EdgeConf: POST /confirm-evidence-upload (status='failed', error_code)
            EdgeConf->>DB: Update evidence (upload_status='failed')
            Main->>Main: Show capture failure badge (never fake success)
        end
    end
```

---

## 6. Consent-Gated Webcam Verification & Manual Review

Enforces explicit policy acceptance, Windows OS camera permission, visible camera indicator, still-image-only capture, and human-only review with dispute support.

```mermaid
sequenceDiagram
    autonumber
    actor Emp as Employee
    actor Admin as Authorized Reviewer
    participant App as Electron App
    participant OS as Windows Camera Permission
    participant Storage as Storage: evidence-webcam
    participant DB as PostgreSQL

    Note over Emp,DB: Onboarding / Consent Gate
    App->>Emp: Display written notice (purpose, interval, retention, reviewers, opt-out process)
    Emp->>App: Explicitly click "I Understand & Consent"
    App->>OS: Request Windows camera access
    alt Employee declines OR OS permission denied/revoked
        App->>DB: Insert consent_records (status='consent_not_granted' or 'withdrawn')
        App->>DB: Record verification status='not_available' (no capture attempted)
    else Consent accepted AND OS permission granted
        App->>DB: Insert consent_records (notice_version, policy_version, accepted_at)
        Note over App,OS: During Active Work Session (not on break)
        App->>App: Show persistent "Camera Verification Active" indicator
        App->>OS: Open video track (audio=false), capture 1 still frame, stop track immediately
        App->>Storage: Upload to private evidence-webcam bucket via signed upload URL
        App->>DB: Insert evidence (evidence_type='webcam_verification', review_status='pending')
        Admin->>DB: Open Verification Queue -> view via audited signed URL
        Admin->>DB: Insert verification_reviews (verified / not_clear [reason required] / not_available)
        alt Employee disagrees with review
            Emp->>DB: Submit dispute note -> review_status='employee_disputed'
        end
    end
```

---

## 7. Permission-Checked Evidence Viewing & Audit Logging

Prevents direct bucket exposure and guarantees every admin view or download is authorized and logged.

```mermaid
sequenceDiagram
    autonumber
    actor Reviewer as Admin / Team Lead / Super Admin
    participant Web as Admin Web Dashboard
    participant Edge as Edge: get-evidence-view-url
    participant DB as PostgreSQL
    participant Storage as Private Storage Bucket

    Reviewer->>Web: Click screenshot or webcam verification thumbnail
    Web->>Edge: POST /get-evidence-view-url (evidence_id, action='view'|'download')
    Edge->>DB: Validate caller JWT -> lookup profiles.role, team_id, admin_grants
    alt Unauthorized (wrong team, missing grant, or Employee requesting peer)
        Edge->>DB: Insert audit_logs (action='evidence_access_denied')
        Edge-->>Web: 403 Forbidden
    else Authorized
        Edge->>DB: Insert audit_logs (actor_user_id, action='evidence_viewed', target_id=evidence_id)
        Edge->>Storage: createSignedUrl(storage_path, 60s)
        Storage-->>Edge: Short-lived signed URL
        Edge-->>Web: 200 OK (signed_url, expires_at)
        Web->>Storage: Fetch image directly via signed URL (no caching beyond session view)
    end
```

---

## 8. Timesheet Submission, Approval & Append-Only Correction

```mermaid
sequenceDiagram
    autonumber
    actor Emp as Employee
    actor Approver as Team Lead / Admin
    participant App as Desktop / Web UI
    participant Edge as Edge: reconcile-timesheet
    participant DB as PostgreSQL

    Emp->>App: Review weekly target vs tracked time & submit timesheet
    App->>Edge: POST /reconcile-timesheet (action='submit', period_start, period_end)
    Edge->>DB: Recompute totals from immutable time_events via @wfm/time-engine
    Edge->>DB: Upsert timesheet_approvals (status='submitted', snapshot totals)

    opt Employee spots missing clock-out or break error
        Emp->>App: Submit correction_request (requested_timestamp, reason)
        App->>DB: Insert correction_requests (status='pending')
    end

    Approver->>App: Review timesheet / correction request
    alt Approve adjustment
        Approver->>Edge: POST /reconcile-timesheet (action='approve_correction', note)
        Edge->>DB: Append time_events (event_type='admin_adjustment', original events untouched)
        Edge->>DB: Update correction_requests='approved' & audit_logs
    else Approve or Reject timesheet
        Approver->>Edge: POST /reconcile-timesheet (action='approve'|'reject', review_note)
        Edge->>DB: Update timesheet_approvals + insert audit_logs
    end
```

---

## 9. Policy Versioning & Retention Cleanup

```mermaid
flowchart LR
    subgraph PolicyPublishing["Super Admin Policy Change"]
        SA[Super Admin] -->|POST /publish-policy| EP[Edge: publish-policy]
        EP -->|Verify super_admin| P1[Insert new immutable monitoring_policy_versions\nwith effective_from >= now]
        P1 --> P2[Write old vs new diff to audit_logs]
        P2 --> P3[Supabase Realtime broadcasts policy update]
        P3 --> DA[Desktop App switches scheduler\nonly when now >= effective_from\nOld sessions retain old policy_id]
    end

    subgraph RetentionJob["Scheduled Retention Cleanup (Daily Cron)"]
        Cron[Supabase Scheduler] -->|Invoke| RC[Edge: retention-cleanup]
        RC --> Q[Select evidence WHERE delete_after <= now\nAND deleted_at IS NULL]
        Q --> S[Delete object from private Storage bucket\nscreenshots or webcam]
        S --> U[Mark evidence.deleted_at = now\nretention_status = 'purged']
        U --> A[Insert summary entry in audit_logs]
    end
