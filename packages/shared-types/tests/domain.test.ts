import { describe, expect, it } from 'vitest';
import { USER_ROLES, WORK_MODES } from '../src/domain.js';

describe('@wfm/shared-types', () => {
  it('exposes the exact approved RBAC roles', () => {
    expect(USER_ROLES).toEqual(['super_admin', 'admin', 'team_lead', 'employee']);
  });

  it('exposes hybrid work modes', () => {
    expect(WORK_MODES).toEqual(['office', 'remote', 'other']);
  });
});
