import { authorizeEvidenceView } from '../get-evidence-view-url/policy.ts';
import type { Role } from '../manage-user/policy.ts';

export function authorizeVerificationReviewAction(params: {
  callerId: string;
  callerRole: Role;
  targetEmployeeId: string;
  targetEmployeeTeamId: string | null;
  targetTeamLeadId: string | null;
  evidenceType: 'screenshot' | 'webcam_verification';
  requestedStatus: 'verified' | 'not_clear' | 'not_available' | 'employee_disputed';
  grant: {
    scope_type: 'all_employees' | 'specific_team' | 'assigned_team';
    team_id: string | null;
    can_view_screenshots: boolean;
    can_view_webcam: boolean;
  } | null;
}): { allowed: boolean; reason?: string } {
  if (params.evidenceType !== 'webcam_verification') {
    return { allowed: false, reason: 'Verification reviews apply only to webcam_verification evidence.' };
  }

  if (params.requestedStatus === 'employee_disputed') {
    if (params.callerId !== params.targetEmployeeId) {
      return { allowed: false, reason: 'Only the owning employee may submit a dispute.' };
    }
    return { allowed: true };
  }

  return authorizeEvidenceView({
    callerId: params.callerId,
    callerRole: params.callerRole,
    targetEmployeeId: params.targetEmployeeId,
    targetEmployeeTeamId: params.targetEmployeeTeamId,
    targetTeamLeadId: params.targetTeamLeadId,
    evidenceType: 'webcam_verification',
    grant: params.grant,
  });
}
