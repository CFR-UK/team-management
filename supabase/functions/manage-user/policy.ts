export type Role = 'super_admin' | 'admin' | 'team_lead' | 'employee';

export interface ManageUserAuthorizationInput {
  callerId: string;
  callerRole: Role;
  callerCanManageEmployees: boolean;
  callerScopeType: 'all_employees' | 'specific_team' | 'assigned_team' | null;
  callerGrantedTeamId: string | null;
  action: 'create_user' | 'update_user';
  targetUserId?: string;
  targetCurrentRole?: Role;
  targetCurrentTeamId?: string | null;
  requestedRole?: Role;
  requestedTeamId?: string | null;
}

export function authorizeManageUser(input: ManageUserAuthorizationInput): {
  allowed: boolean;
  reason?: string;
} {
  if (input.callerRole === 'employee' || input.callerRole === 'team_lead') {
    return { allowed: false, reason: 'Employees and Team Leads cannot manage user accounts.' };
  }

  if (input.callerRole === 'super_admin') {
    if (
      input.action === 'update_user' &&
      input.targetUserId === input.callerId &&
      input.requestedRole &&
      input.requestedRole !== 'super_admin'
    ) {
      return { allowed: false, reason: 'Super Admin cannot demote themselves directly.' };
    }
    return { allowed: true };
  }

  // Caller is 'admin'
  if (!input.callerCanManageEmployees) {
    return { allowed: false, reason: 'Admin lacks can_manage_employees grant.' };
  }

  if (input.action === 'update_user' && input.targetUserId === input.callerId) {
    return { allowed: false, reason: 'Admins cannot modify or promote their own account.' };
  }

  if (input.requestedRole === 'super_admin' || input.requestedRole === 'admin') {
    return { allowed: false, reason: 'Only Super Admin can create or assign Admin/Super Admin roles.' };
  }

  if (
    input.action === 'update_user' &&
    (input.targetCurrentRole === 'super_admin' || input.targetCurrentRole === 'admin')
  ) {
    return { allowed: false, reason: 'Admins cannot modify Admin or Super Admin accounts.' };
  }

  if (input.callerScopeType === 'specific_team') {
    const targetTeam =
      input.action === 'create_user'
        ? input.requestedTeamId
        : (input.requestedTeamId ?? input.targetCurrentTeamId);
    if (!targetTeam || targetTeam !== input.callerGrantedTeamId) {
      return { allowed: false, reason: 'Target user is outside Admin granted team scope.' };
    }
  } else if (input.callerScopeType !== 'all_employees') {
    return { allowed: false, reason: 'Admin does not hold an employee-management scope.' };
  }

  return { allowed: true };
}
