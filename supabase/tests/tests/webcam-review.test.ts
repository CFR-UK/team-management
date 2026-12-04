import { describe, expect, it } from 'vitest';
import { authorizeVerificationReviewAction } from '../../functions/review-verification/policy.js';

describe('Stage 4 webcam manual review & employee dispute policies', () => {
  it('requires can_view_webcam grant for non-super-admin reviewers', () => {
    expect(
      authorizeVerificationReviewAction({
        callerId: 'admin-1',
        callerRole: 'admin',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'webcam_verification',
        requestedStatus: 'verified',
        grant: {
          scope_type: 'all_employees',
          team_id: null,
          can_view_screenshots: true,
          can_view_webcam: false,
        },
      }).allowed
    ).toBe(false);

    expect(
      authorizeVerificationReviewAction({
        callerId: 'admin-1',
        callerRole: 'admin',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'webcam_verification',
        requestedStatus: 'verified',
        grant: {
          scope_type: 'all_employees',
          team_id: null,
          can_view_screenshots: false,
          can_view_webcam: true,
        },
      }).allowed
    ).toBe(true);
  });

  it('allows only the owning employee to submit employee_disputed', () => {
    expect(
      authorizeVerificationReviewAction({
        callerId: 'emp-2',
        callerRole: 'employee',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'webcam_verification',
        requestedStatus: 'employee_disputed',
        grant: null,
      }).allowed
    ).toBe(false);

    expect(
      authorizeVerificationReviewAction({
        callerId: 'emp-1',
        callerRole: 'employee',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'webcam_verification',
        requestedStatus: 'employee_disputed',
        grant: null,
      }).allowed
    ).toBe(true);
  });
});
