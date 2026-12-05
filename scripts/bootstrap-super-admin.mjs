/**
 * Local / Client-Laptop Super Admin Bootstrap Script
 * Reads credentials strictly from environment variables (never hardcode secrets).
 *
 * Usage (PowerShell):
 *   $env:SUPABASE_URL="http://127.0.0.1:54421"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<SECRET_FROM_SUPABASE_STATUS>"
 *   $env:SUPER_ADMIN_EMAIL="owner@company.com"
 *   $env:SUPER_ADMIN_PASSWORD="<STRONG_PASSWORD>"
 *   $env:SUPER_ADMIN_NAME="Company Owner"
 *   node scripts/bootstrap-super-admin.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/admin-web/package.json', import.meta.url));
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const email = process.env.SUPER_ADMIN_EMAIL?.trim();
const password = process.env.SUPER_ADMIN_PASSWORD;
const fullName = process.env.SUPER_ADMIN_NAME?.trim() || 'Super Admin';
const orgName = process.env.ORG_NAME?.trim() || 'Workforce Tracker';
const timezone = process.env.ORG_TIMEZONE?.trim() || 'Asia/Karachi';

if (!supabaseUrl || !serviceRoleKey || !email || !password) {
  console.error(
    'Missing required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD'
  );
  process.exit(1);
}

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  await admin.from('organizations').upsert({
    id: '00000000-0000-4000-8000-000000000001',
    name: orgName,
    timezone,
    min_supported_desktop_version: '0.1.0',
  });

  const { data: listData, error: listErr } = await admin.auth.admin.listUsers();
  if (listErr) throw listErr;

  const existing = listData?.users?.find((u) => u.email === email);
  let userId = existing?.id;

  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { role: 'super_admin' },
    });
    if (error || !data.user) throw error ?? new Error('Failed to create Super Admin user');
    userId = data.user.id;
  } else {
    await admin.auth.admin.updateUserById(userId, {
      password,
      app_metadata: { role: 'super_admin' },
    });
  }

  const { error: profErr } = await admin.from('profiles').upsert({
    id: userId,
    email,
    full_name: fullName,
    role: 'super_admin',
    team_id: null,
    job_title: 'Super Admin',
    is_active: true,
  });
  if (profErr) throw profErr;

  console.log(`Super Admin ready: ${email} (id: ${userId})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
