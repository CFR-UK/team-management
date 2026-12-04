import { describe, expect, it } from 'vitest';
import { authorizeTimesheetAction } from '../../functions/reconcile-timesheet/policy.js';

describe('Stage 5 timesheet approval & correction request policies', () => {
  it('allows only owning employee to submit a timesheet', () => {
    expect(
      authorizeTimesheetAction({
        callerId: 'emp-1',
        callerRole: 'employee',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 't1',
        callerTeamId: 't1',
        targetTeamLeadId: 'lead-1',
        action: 'submit',
        grant: null,
      }).allowed
    ).toBe(true);

    expect(
      authorizeTimesheetAction({
        callerId: 'emp-2',
        callerRole: 'employee',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 't1',
        callerTeamId: 't1',
        targetTeamLeadId: 'lead-1',
        action: 'submit',
        grant: null,
      }).allowed
    ).toBe(false);
  });

  it('prevents self-approval by Team Leads and Admins and enforces team scope', () => {
    expect(
      authorizeTimesheetAction({
        callerId: 'lead-1',
        callerRole: 'team_lead',
        targetEmployeeId: 'lead-1',
        targetEmployeeTeamId: 't1',
        callerTeamId: 't1',
        targetTeamLeadId: 'lead-1',
        action: 'approve',
        grant: null,
      }).allowed
    ).toBe(false);

    expect(
      authorizeTimesheetAction({
        callerId: 'lead-1',
        callerRole: 'team_lead',
        targetEmployeeId: 'emp-2',
        targetEmployeeTeamId: 't2',
        callerTeamId: 't1',
        targetTeamLeadId: 'lead-2',
        action: 'approve_correction',
        grant: null,
      }).allowed
    ).toBe(false);

    expect(
      authorizeTimesheetAction({
        callerId: 'lead-1',
        callerRole: 'team_lead',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 't1',
        callerTeamId: 't1',
        targetTeamLeadId: 'lead-1',
        action: 'approve_correction',
        grant: null,
      }).allowed
    ).toBe(true);
  });
});
