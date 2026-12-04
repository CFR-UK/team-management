import { describe, expect, it } from 'vitest';
import { ROLE_LABELS } from '../src/index.js';

describe('@wfm/ui', () => {
  it('defines display labels for all four RBAC roles', () => {
    expect(ROLE_LABELS.super_admin).toBe('Super Admin');
    expect(ROLE_LABELS.admin).toBe('Admin');
    expect(ROLE_LABELS.team_lead).toBe('Team Lead');
    expect(ROLE_LABELS.employee).toBe('Employee');
  });
});
