# Workplace Privacy & Data Retention Policy (DRAFT — Pending Legal Review)

**Status:** DRAFT FOR REVIEW (Requires local Pakistan employment/privacy legal review before production rollout)  
**Version:** `v1.0-draft`  

---

## 1. Data Minimization & Purpose Limitation

Workforce data is collected solely for accurate flexible-hours timekeeping, project/task tracking, attendance verification, and client/operations reporting.

## 2. Retention Schedule (Proposed Defaults — Subject to Owner Approval)

| Data Category | Storage Location | Proposed Retention | Deletion Method |
|---|---|---|---|
| Desktop Screenshots | Private Supabase Storage (`evidence-screenshots`) | **30 days** (configurable) | Automated daily `retention-cleanup` job |
| Webcam Verification Stills | Isolated Private Bucket (`evidence-webcam`) | **7 days** (configurable) | Automated daily `retention-cleanup` job |
| Time Events & Attendance Ledger | PostgreSQL (`time_events`, `work_sessions`) | Employment duration + statutory requirement | Controlled archival |
| Security & Evidence Access Audit Logs | PostgreSQL (`audit_logs`) | **12 months** minimum | Immutable append-only |

## 3. Access Control & Auditability

- All evidence buckets are private (`public = false`) and accessible only via short-lived (60-second) signed URLs issued after RBAC + scoped `admin_grants` verification.
- Every view or download of employee evidence records an immutable `audit_logs` entry identifying the actor, target, and timestamp.
- Diagnostic device logs stored locally on Windows PCs exclude passwords, tokens, and image bytes.

## 4. Hybrid & Remote Work Privacy Boundary

- Employees declare work mode (`office`, `remote`, `other`) at Clock In.
- The application **does not** track continuous GPS, Wi-Fi SSIDs, or IP geolocation to monitor physical location.
