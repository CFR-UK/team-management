import { describe, expect, it } from 'vitest';
import {
  AdminGrantSchema,
  assertSafeClientSupabaseKey,
  compareSemver,
  ManageUserSchema,
  RegisterDeviceSchema,
  SignInCredentialsSchema,
} from '../src/index.js';

function makeFakeJwt(role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
  return `${header}.${payload}.signature`;
}

describe('@wfm/validation', () => {
  it('accepts valid credentials and rejects short passwords', () => {
    expect(
      SignInCredentialsSchema.safeParse({ email: 'emp@company.com', password: 'password123' }).success
    ).toBe(true);
    expect(
      SignInCredentialsSchema.safeParse({ email: 'bad-email', password: '123' }).success
    ).toBe(false);
  });

  it('requires team_id when admin grant scope_type is specific_team', () => {
    const invalid = AdminGrantSchema.safeParse({
      user_id: '11111111-1111-4111-8111-111111111111',
      scope_type: 'specific_team',
      team_id: null,
      can_view_screenshots: false,
      can_view_webcam: false,
      can_manage_employees: true,
      can_approve_timesheets: true,
      can_export_reports: true,
    });
    expect(invalid.success).toBe(false);
  });

  it('rejects non-win32 platform or malformed fingerprint on device registration', () => {
    const invalid = RegisterDeviceSchema.safeParse({
      device_fingerprint_hash: 'short',
      device_name: 'PC-1',
      platform: 'darwin',
      os_version: '14.0',
      app_version: '0.1.0',
    });
    expect(invalid.success).toBe(false);

    const valid = RegisterDeviceSchema.safeParse({
      device_fingerprint_hash: 'a'.repeat(64),
      device_name: 'DESKTOP-WIN11',
      platform: 'win32',
      os_version: '10.0.22631',
      app_version: '0.1.0',
    });
    expect(valid.success).toBe(true);
  });

  it('validates discriminated ManageUserSchema actions', () => {
    expect(
      ManageUserSchema.safeParse({
        action: 'create_user',
        email: 'new@company.com',
        password: 'StrongPassword123',
        full_name: 'Ayesha R.',
        role: 'employee',
        team_id: null,
        job_title: 'Engineer',
      }).success
    ).toBe(true);
  });

  it('compares semver versions accurately', () => {
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
  });

  it('blocks service_role JWTs and secret keys from client configuration', () => {
    expect(() => assertSafeClientSupabaseKey(makeFakeJwt('anon'))).not.toThrow();
    expect(() => assertSafeClientSupabaseKey('sb_publishable_abc123')).not.toThrow();
    expect(() => assertSafeClientSupabaseKey(makeFakeJwt('service_role'))).toThrow(/Forbidden/);
    expect(() => assertSafeClientSupabaseKey('sb_secret_abc123')).toThrow(/Forbidden/);
  });
});
