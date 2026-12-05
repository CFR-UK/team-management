import type { Role } from '../manage-user/policy.ts';

export function authorizeEvidenceView(params: {
  callerId: string;
  callerRole: Role;
  targetEmployeeId: string;
  targetEmployeeTeamId: string | null;
  targetTeamLeadId: string | null;
  evidenceType: 'screenshot' | 'webcam_verification';
  grant: {
    scope_type: 'all_employees' | 'specific_team' | 'assigned_team';
    team_id: string | null;
    can_view_screenshots: boolean;
    can_view_webcam: boolean;
  } | null;
}): { allowed: boolean; reason?: string } {
  if (params.callerRole === 'super_admin') {
    return { allowed: true };
  }

  if (params.callerRole === 'employee') {
    return { allowed: false, reason: 'Employees cannot open raw evidence viewer URLs for others.' };
  }

  if (!params.grant) {
    return { allowed: false, reason: 'Missing active evidence viewing grant.' };
  }

  const hasKindPerm =
    params.evidenceType === 'screenshot'
      ? params.grant.can_view_screenshots
      : params.grant.can_view_webcam;
  if (!hasKindPerm) {
    return { allowed: false, reason: `Grant does not permit viewing ${params.evidenceType}.` };
  }

  if (params.grant.scope_type === 'all_employees' && params.callerRole === 'admin') {
    return { allowed: true };
  }
  if (
    params.grant.scope_type === 'specific_team' &&
    params.grant.team_id &&
    params.grant.team_id === params.targetEmployeeTeamId
  ) {
    return { allowed: true };
  }
  if (
    params.grant.scope_type === 'assigned_team' &&
    params.targetTeamLeadId === params.callerId
  ) {
    return { allowed: true };
  }

  return { allowed: false, reason: 'Target employee is outside caller grant scope.' };
}
