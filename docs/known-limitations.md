# Known Limitations & Deferred Scope (Stage 6 Baseline)

**Source of Truth:** [docs/product-requirements.md](product-requirements.md)  
**Stage:** End of Stage 6 QA & Release Preparation (Pre-Deployment)

---

## 1. Local Verification Environment Boundaries

1. **Windows Electron Binary Download Skipped in Build Environment:**
   - During local dependency installation, `electron`'s `postinstall` script timed out against GitHub's CDN, so workspace installs completed with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`.
   - All TypeScript compilation (`tsc`), Vite renderer bundling, and Vitest Electron security/eligibility tests passed, **but launching the live Electron GUI (`apps/employee-desktop`) and building the NSIS `.exe` installer on Windows 10/11 still require running `node apps/employee-desktop/node_modules/electron/install.js` in an environment with CDN access**.
2. **Edge Functions Live Deno Runtime Execution:**
   - Pure RBAC, sync reconciliation, evidence access, and review policy modules (`policy.ts` / `processor.ts`) were unit-tested under Vitest, and PostgreSQL migrations + RLS policies were executed against real PostgreSQL 16 (`postgres:16-alpine` via Docker).
   - Live HTTP invocation of the Supabase Edge Functions (`Deno.serve` entrypoints) and Supabase Storage signed URL round-trips must be smoke-tested once the Staging Supabase project is provisioned (`supabase functions serve` / deployed dev functions).

---

## 2. Architectural & Product Scope Boundaries

1. **Windows 10 / Windows 11 Desktop Only:**
   - `devices.platform` and Electron packaging (`electron-builder.yml`) target Windows (`win32`) x64 only; macOS/Linux desktop support is out of scope for v1.
2. **Single-Tenant Organization Model:**
   - The `organizations` table supports one primary organization row for v1 (15–20 employees). Multi-tenant SaaS isolation is not part of the current release.
3. **Offline Screenshot Policy (No Backfill):**
   - When the Windows PC is offline at a scheduled capture instant, `evaluateCaptureEligibility` skips capture (`offline`) rather than queuing past-screen frames or inventing schedules.
4. **Local Queue Tamper Protection Limits:**
   - `SignedOfflineQueue` seals its HMAC-SHA256 key via Windows DPAPI (`electron.safeStorage`) to prevent casual file tampering and accidental corruption. A user with full local Windows Administrator privileges on their workstation can still inspect process memory; therefore, server-side `received_at_server` timestamps, clock-skew anomaly flags, and manual review remain the authoritative controls.
5. **Webcam Still-Image Capture Window Requirement:**
   - Because Electron's renderer `navigator.mediaDevices.getUserMedia` requires an active `BrowserWindow` (ensuring the persistent camera-active indicator is visible to the employee), if the main window is destroyed when a webcam snapshot triggers, capture is recorded as `skipped` (`window_unavailable_for_visible_camera_indicator`) rather than activating the camera invisibly.
6. **Admin Leave Management:**
   - `holidays_and_non_working_days` is implemented for org/team holidays; per-employee approved leave requests (`employee_leave_days`) remain deferred unless requested in `OD-13`.
7. **PDF Exports:**
   - Per spec Section 9, CSV export is implemented across all 9 MVP reports first; PDF export is deferred to a post-MVP iteration.
