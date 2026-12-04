# Threat Model & Security Architecture

**Source of Truth:** [docs/product-requirements.md](product-requirements.md)  
**Methodology:** STRIDE + Privacy & Insider Threat Modeling  
**Scope:** Electron Desktop App (Windows 10/11), Admin Web Dashboard (Vercel), Supabase Backend (Auth, PostgreSQL, Storage, Realtime, Edge Functions)

---

## 1. Critical Assets & Trust Boundaries

| Asset | Sensitivity | Storage Location |
|---|---|---|
| Supabase `service_role` & signing secrets | Critical | Supabase Edge Function env vars & CI secrets ONLY (never in client code) |
| User JWTs & Refresh Tokens | High | Electron `safeStorage` (Windows DPAPI); Browser session storage/cookies |
| Employee Screenshots (`evidence-screenshots`) | High (PII / workplace IP) | Private Supabase Storage bucket |
| Webcam Verification Stills (`evidence-webcam`) | Very High (Biometric-adjacent PII) | Isolated Private Supabase Storage bucket (shorter retention) |
| Append-Only Time Ledger (`time_events`) | High (Payroll/HR integrity) | PostgreSQL with RLS & immutability triggers |
| Audit Logs (`audit_logs`) | High (Forensic integrity) | PostgreSQL append-only table |

### Trust Boundaries
1. **TB1 — Electron Renderer <-> Preload <-> Main:** Renderer runs untrusted/complex UI code; Main holds Windows OS capture & DPAPI capabilities.
2. **TB2 — Employee PC <-> Supabase Backend:** Employee controls the physical Windows workstation (including local system clock and local filesystem).
3. **TB3 — Admin Browser <-> Vercel / Supabase Backend:** Browser is exposed to XSS/network risks; Admin UI permissions are convenience-only.
4. **TB4 — Supabase PostgREST <-> Edge Functions:** Direct PostgREST uses caller JWT + RLS; Edge Functions elevate to `service_role` only after validating caller identity and authorization.

---

## 2. STRIDE Threat Analysis & Mitigations

### 2.1 Spoofing Identity & Privilege Escalation

| ID | Threat | Vector | Mitigation | Residual Risk |
|---|---|---|---|---|
| **S1** | Employee spoofs another `employee_id` or `role` in API requests | Crafting HTTP requests to PostgREST or Edge Functions with another user's UUID | RLS policies derive identity exclusively from `auth.uid()`. Edge Functions reject or ignore client-supplied `employee_id`/`role` unless caller is an authorized Admin/Super Admin acting within `admin_grants`. | Low |
| **S2** | User escalates privileges via Supabase `user_metadata` | Calling `supabase.auth.updateUser({ data: { role: 'super_admin' } })` | Authorization **never** reads `user_metadata`. `auth_user_role()` reads `profiles.role`, which cannot be modified by non-`super_admin` roles. | Low |
| **S3** | Admin creates a `super_admin` or promotes self | Calling user management API | `manage-user` Edge Function enforces `caller_role === 'super_admin'` for creating/modifying `admin` or `super_admin` accounts and blocks self-role changes. | Low |
| **S4** | Stolen desktop session reused on unauthorized PC | Copying local files from `%APPDATA%` to another machine | Tokens sealed with Electron `safeStorage` (Windows DPAPI, tied to Windows user + machine). `devices` table supports instant admin revocation checked by `register-device` and Edge Functions. | Low–Medium (if Windows login itself is compromised) |

### 2.2 Tampering with Data & Client Environment

| ID | Threat | Vector | Mitigation |
|---|---|---|---|
| **T1** | Employee alters Windows system clock to backdate offline `clock_in` | Changing OS time while disconnected, then syncing `time_events` | Server preserves `occurred_at_client` AND records authoritative `received_at_server = now()`. `sync-events` flags `clock_skew_detected` and `stale_offline_event` anomalies whenever `|client - server| > threshold`; reports rely on reconciled server timestamps and flag anomalies for review. |
| **T2** | Tampering with local SQLite offline queue | Editing `queue.db` to inject fake work events | Queue records are signed with HMAC-SHA256 using a key sealed in `safeStorage`. Note: determined local Windows Administrators can still inspect memory; therefore server-side plausibility checks (monotonic timestamps, heartbeat correlation, anomaly flags) remain the authoritative defense. |
| **T3** | Rewriting or deleting historical time records / audit logs | Direct SQL/REST `UPDATE` or `DELETE` on `time_events` or `audit_logs` | PostgreSQL `BEFORE UPDATE OR DELETE` triggers block all modifications regardless of caller. Corrections append `admin_adjustment` events. |
| **T4** | Electron XSS leading to arbitrary OS command execution | Malicious task description / project name rendered unsafely in Electron UI | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP (`script-src 'self'`), React auto-escaping, and Zod-validated narrow preload API (no `shell`, `fs`, or `ipcRenderer` exposed). |
| **T5** | Fake successful screenshot metadata without actual upload | Client calls `confirm-evidence-upload` without uploading valid image | `confirm-evidence-upload` queries Supabase Storage directly from Edge Function to verify object existence, MIME type (`image/webp` / `image/jpeg`), and byte size before marking `upload_status = 'uploaded'`. |

### 2.3 Repudiation

| ID | Threat | Vector | Mitigation |
|---|---|---|---|
| **R1** | Admin denies viewing/downloading sensitive employee screenshots or webcam stills | Claims another admin accessed evidence | Every read/download goes through `get-evidence-view-url`, which atomically inserts an immutable `audit_logs` entry (`actor_user_id`, `evidence_id`, `action`, `created_at`) before generating a 60s signed URL. |
| **R2** | Manager denies altering employee task estimates or timesheet hours | Silent database edits | Task edits write `task_history`; timesheet/session edits append `admin_adjustment` events in `time_events` + `audit_logs` with `actor_user_id` and `reason`. |
| **R3** | Employee denies consenting to webcam verification or monitoring policy | Claims monitoring ran without notice | `consent_records` stores exact `notice_version`, `policy_version_id`, `device_id`, `accepted_at`, and `withdrawn_at` timestamps. |

### 2.4 Information Disclosure & Privacy Breaches

| ID | Threat | Vector | Mitigation |
|---|---|---|---|
| **I1** | Service-role key leaked in Desktop installer or Vercel bundle | Placing `SUPABASE_SERVICE_ROLE_KEY` in `VITE_*` or Electron config | Strict prohibition enforced in code review + CI secret scanning. Desktop and Admin Web receive only `SUPABASE_URL` and `SUPABASE_ANON_KEY`. |
| **I2** | Cross-employee or cross-team data leak | Broken query filters or direct PostgREST calls | Database-enforced RLS on 100% of tables + automated pgTAP/Vitest isolation test suite run in CI before merge. |
| **I3** | Direct access to Storage image URLs / URL sharing | Guessing bucket URLs or sharing long-lived URLs | Both `evidence-screenshots` and `evidence-webcam` have `public = false`. Signed read URLs expire in **60 seconds** and are issued only after server-side role/grant verification. |
| **I4** | Capturing passwords, banking, or personal info on screen | Scheduled screenshot fires while employee enters credentials | Visible monitoring indicator + 1-click **Sensitive-Content Pause** button (with reason + audit event) pauses capture immediately; capture stops automatically on Windows lock screen, breaks, and clock-out. |
| **I5** | Covert camera/microphone activation or biometric profiling | Hidden `getUserMedia` calls or facial recognition scripts | Architecture enforces `audio: false`, visible camera indicator, still-image-only capture (`track.stop()` immediately), explicit consent + OS permission check, and bans face recognition/biometrics. |
| **I6** | Stale evidence retained indefinitely | Forgotten files in Storage after employee departure | `delete_after` computed at capture time from `monitoring_policy_versions`; daily `retention-cleanup` Edge Function purges expired Storage objects and logs counts to `audit_logs`. |

### 2.5 Denial of Service & Abuse

| ID | Threat | Vector | Mitigation |
|---|---|---|---|
| **D1** | Duplicate sessions or duplicate clock events via double-click / network retry | Rapid UI clicks or retry storms | UI button debouncing + UUIDv4 `idempotency_key` unique index on `time_events` + partial unique index `uq_one_open_session_per_employee` on `work_sessions`. |
| **D2** | Storage exhaustion via oversized or spam uploads | Malicious client spamming `request-upload-url` | Rate limiting in Edge Functions (per-employee/session upload quota aligned to active policy interval) + strict byte size limit (e.g., max 2 MB per image) verified before confirming. |
| **D3** | Brute-force login on Admin Web or Desktop App | Credential stuffing | Supabase Auth built-in rate limits + recommended MFA (TOTP) for `super_admin` and `admin` roles + Vercel/Edge rate limiting. |

---

## 3. Supply Chain, Build & Distribution Security

1. **Pinned Dependencies & Lockfile:** `pnpm-lock.yaml` committed; Dependabot/audit checks in GitHub CI.
2. **Code Signing:** Windows installer signed with an organization code-signing certificate (preventing SmartScreen tampering and verifying auto-update authenticity).
3. **Diagnostic Log Scrubbing:** Desktop logger (`electron-log`) runs a redaction filter stripping `Authorization`, `Bearer`, refresh tokens, emails where unnecessary, and raw image buffers.
4. **Separate Environments:** Development, Staging, and Production use completely separate Supabase projects and Vercel environments; production credentials are never stored in developer workstations or `.env.example`.
