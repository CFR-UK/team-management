import { describe, expect, it } from 'vitest';
import { authorizeEvidenceView } from '../../functions/get-evidence-view-url/policy.js';
import {
  authorizeEvidenceUploadRequest,
  computeDeleteAfterIso,
} from '../../functions/request-upload-url/policy.js';

describe('Stage 3 evidence upload & audited view policies', () => {
  it('blocks evidence upload requests during breaks, closed sessions, future policies, or missing consent', () => {
    const base = {
      sessionStatus: 'active' as const,
      sessionEmployeeId: 'emp-1',
      callerId: 'emp-1',
      evidenceType: 'screenshot' as const,
      policyEnabledForType: true,
      policyEffectiveFromIso: '2026-12-01T00:00:00Z',
      nowIso: '2026-12-04T10:00:00Z',
      noticeAccepted: true,
      webcamConsentAccepted: false,
    };

    expect(authorizeEvidenceUploadRequest(base).allowed).toBe(true);
    expect(authorizeEvidenceUploadRequest({ ...base, sessionStatus: 'on_break' }).allowed).toBe(false);
    expect(authorizeEvidenceUploadRequest({ ...base, sessionStatus: 'closed' }).allowed).toBe(false);
    expect(authorizeEvidenceUploadRequest({ ...base, noticeAccepted: false }).allowed).toBe(false);
    expect(
      authorizeEvidenceUploadRequest({
        ...base,
        policyEffectiveFromIso: '2026-12-05T00:00:00Z',
      }).allowed
    ).toBe(false);
  });

  it('computes retention delete_after accurately from policy days', () => {
    expect(computeDeleteAfterIso('2026-12-01T00:00:00.000Z', 30)).toBe(
      '2026-12-31T00:00:00.000Z'
    );
  });

  it('enforces scoped admin_grants and role boundaries on evidence viewing', () => {
    // Super admin always allowed
    expect(
      authorizeEvidenceView({
        callerId: 'sa-1',
        callerRole: 'super_admin',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'screenshot',
        grant: null,
      }).allowed
    ).toBe(true);

    // Admin without can_view_screenshots denied
    expect(
      authorizeEvidenceView({
        callerId: 'admin-1',
        callerRole: 'admin',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'screenshot',
        grant: {
          scope_type: 'all_employees',
          team_id: null,
          can_view_screenshots: false,
          can_view_webcam: false,
        },
      }).allowed
    ).toBe(false);

    // Team Lead with specific_team grant for wrong team denied
    expect(
      authorizeEvidenceView({
        callerId: 'lead-2',
        callerRole: 'team_lead',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'screenshot',
        grant: {
          scope_type: 'specific_team',
          team_id: 'team-2',
          can_view_screenshots: true,
          can_view_webcam: false,
        },
      }).allowed
    ).toBe(false);

    // Authorized specific_team admin allowed
    expect(
      authorizeEvidenceView({
        callerId: 'admin-1',
        callerRole: 'admin',
        targetEmployeeId: 'emp-1',
        targetEmployeeTeamId: 'team-1',
        targetTeamLeadId: 'lead-1',
        evidenceType: 'screenshot',
        grant: {
          scope_type: 'specific_team',
          team_id: 'team-1',
          can_view_screenshots: true,
          can_view_webcam: false,
        },
      }).allowed
    ).toBe(true);
  });
});
