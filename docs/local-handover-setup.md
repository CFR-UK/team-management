# Client Laptop / Local Database Handover Setup Guide

**Application:** Workforce Tracker (`apps/admin-web` + `apps/employee-desktop` + `supabase/`)  
**Target OS:** Windows 10 / Windows 11  

---

## 1. Prerequisites on the Client Laptop

1. **Git**, **Node.js >= 22**, **pnpm >= 9** (`npm i -g pnpm`)
2. **Docker Desktop** (running — required for local PostgreSQL, Supabase Auth, Storage, Realtime, and Edge Functions)
3. **Supabase CLI** (either global `supabase` or local npm dev CLI)

---

## 2. Clone & Install Dependencies

```powershell
git clone https://github.com/CFR-UK/team-management.git
cd team-management
pnpm install
pnpm build
```

> **Note for Employee Windows Desktop App:** During `pnpm install` (without `ELECTRON_SKIP_BINARY_DOWNLOAD`), Electron downloads the Windows binary automatically so you can launch the desktop app or build the installer.

---

## 3. Start Local Supabase Database & Apply All Migrations

```powershell
npx supabase start
```

This initializes the local PostgreSQL database, applies all 10 migrations in `supabase/migrations/` (including RLS policies and private Storage buckets), and starts all 11 Edge Functions (`http://127.0.0.1:54421/functions/v1/...`, or `54421` if using the custom port in `supabase/config.toml`).

Print the local URL and keys:

```powershell
npx supabase status
```

Copy:
- **API URL** (e.g. `http://127.0.0.1:54421`)
- **anon / publishable key** (safe for frontend)
- **service_role key** (used ONLY in Step 4 bootstrap command, never stored in frontend `.env.local`)

---

## 4. Create the Client's Super Admin Account

Run [scripts/bootstrap-super-admin.mjs](../scripts/bootstrap-super-admin.mjs) with the client's desired Super Admin email and password:

```powershell
$env:SUPABASE_URL="http://127.0.0.1:54421"
$env:SUPABASE_SERVICE_ROLE_KEY="<SERVICE_ROLE_KEY_FROM_SUPABASE_STATUS>"
$env:SUPER_ADMIN_EMAIL="owner@clientcompany.com"
$env:SUPER_ADMIN_PASSWORD="ChooseAStrongPassword123!"
$env:SUPER_ADMIN_NAME="Client Owner"
$env:ORG_NAME="Client Company Name"
$env:ORG_TIMEZONE="Asia/Karachi"
node scripts/bootstrap-super-admin.mjs
```

---

## 5. Configure Admin Web Dashboard (`apps/admin-web/.env.local`)

Create `apps/admin-web/.env.local` (never commit this file, and never include `service_role`):

```env
VITE_APP_NAME=Workforce Tracker
VITE_SUPABASE_URL=http://127.0.0.1:54421
VITE_SUPABASE_ANON_KEY=<ANON_KEY_FROM_SUPABASE_STATUS>
```

Start the Admin Web Dashboard:

```powershell
pnpm dev:admin
```

Open **http://localhost:5173/** and sign in with the Super Admin email and password created in Step 4.

---

## 6. Configure & Launch Employee Desktop App (Optional on Same/Other PCs)

Pass the same public Supabase URL and anon key to the Electron Main process environment:

```powershell
$env:WFM_APP_NAME="Workforce Tracker"
$env:WFM_SUPABASE_URL="http://127.0.0.1:54421"
$env:WFM_SUPABASE_ANON_KEY=<ANON_KEY_FROM_SUPABASE_STATUS>
pnpm --filter @wfm/employee-desktop dev
```

*(If employee laptops connect to the client's host laptop over a LAN or VPN instead of `localhost`, replace `127.0.0.1` with the host laptop's LAN IP or local hostname, or deploy to a dedicated Supabase instance for multi-location hybrid teams.)*

---

## 7. First-Time Super Admin Setup Inside the Dashboard

Once signed in as **Super Admin**:
1. **Teams:** Create teams (e.g., Core Engineering, Operations).
2. **Employees:** Add Admins, Team Leads, and Employees (uses `manage-user` Edge Function).
3. **Admin & Roles:** Configure scoped `admin_grants` (who can view screenshots, webcam verifications, approve timesheets, or manage employees).
4. **Schedules & Holidays:** Create Break Policies, Flexible Work Schedule Templates, assign them to employees, and add holidays.
5. **Monitoring Policies:** Publish Policy v1 (Fixed or Randomized screenshot intervals; enable webcam verification only after written notice/consent approval).
