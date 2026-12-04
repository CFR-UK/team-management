import type { Role } from '../manage-user/policy.js';

export function authorizeTimesheetAction(params: {
  callerId: string;
  callerRole: Role;
  targetEmployeeId: string;
  targetEmployeeTeamId: string | null;
  callerTeamId: string | null;
  targetTeamLeadId: string | null;
  action: 'submit' | 'approve' | 'reject' | 'approve_correction' | 'reject_correction';
  grant: {
    scope_type: 'all_employees' | 'specific_team' | 'assigned_team';
    team_id: string | null;
    can_approve_timesheets: boolean;
  } | null;
}): { allowed: boolean; reason?: string } {
  if (params.action === 'submit') {
    if (params.callerId !== params.targetEmployeeId) {
      return { allowed: false, reason: 'Only the employee can submit their own timesheet.' };
    }
    return { allowed: true };
  }

  if (params.callerRole === 'employee') {
    return { allowed: false, reason: 'Employees cannot approve or reject timesheets/corrections.' };
  }

  if (params.callerRole === 'super_admin') {
    return { allowed: true };
  }

  // Self-approval guard for Team Lead / Admin
  if (params.callerId === params.targetEmployeeId) {
    return { allowed: false, reason: 'Approvers cannot approve their own timesheet or correction.' };
  }

  if (params.callerRole === 'team_lead') {
    const inTeam =
      params.targetTeamLeadId === params.callerId ||
      (params.callerTeamId !== null && params.callerTeamId === params.targetEmployeeTeamId);
    if (!inTeam) {
      return { allowed: false, reason: 'Target employee is outside Team Lead team.' };
    }
    if (params.grant && !params.grant.can_approve_timesheets) {
      return { allowed: false, reason: 'Approval permission disabled in grant.' };
    }
    return { allowed: true };
  }

  // Admin
  if (!params.grant || !params.grant.can_approve_timesheets) {
    return { allowed: false, reason: 'Admin lacks can_approve_timesheets grant.' };
  }
  if (params.grant.scope_type === 'all_employees') {
    return { allowed: true };
  }
  if (
    params.grant.scope_type === 'specific_team' &&
    params.grant.team_id &&
    params.grant.team_id === params.targetEmployeeTeamId
  ) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'Target employee outside Admin grant scope.' };
}
