import { describe, expect, it } from 'vitest';
import {
  evaluateWebcamEligibility,
  type WebcamEligibilityInput,
} from '../electron/main/webcamEligibility.js';

function baseWebcamInput(): WebcamEligibilityInput {
  return {
    authenticated: true,
    deviceStatus: 'active',
    sessionStatus: 'active',
    policy: {
      webcam_enabled: true,
      webcam_interval_minutes: 60,
      effective_from: '2026-12-01T00:00:00Z',
    },
    consentStatus: 'accepted',
    osPermissionStatus: 'granted',
    isScreenLocked: false,
    isOnline: true,
    sensitivePauseUntilIso: null,
    nowIso: '2026-12-05T10:00:00Z',
  };
}

describe('Stage 4 consent-gated webcam verification eligibility', () => {
  it('allows still capture only when consent, OS permission, active non-break session, and policy all hold', () => {
    expect(evaluateWebcamEligibility(baseWebcamInput())).toEqual({
      eligible: true,
      skipReason: null,
    });
  });

  it('strictly blocks camera access when consent is pending, declined, or withdrawn', () => {
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), consentStatus: 'pending' }).skipReason
    ).toBe('consent_not_accepted');
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), consentStatus: 'consent_not_granted' })
        .skipReason
    ).toBe('consent_not_accepted');
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), consentStatus: 'withdrawn' }).skipReason
    ).toBe('consent_not_accepted');
  });

  it('strictly blocks camera access when Windows OS permission is denied or unavailable', () => {
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), osPermissionStatus: 'denied' }).skipReason
    ).toBe('os_permission_not_granted');
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), osPermissionStatus: 'not-determined' })
        .skipReason
    ).toBe('os_permission_not_granted');
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), osPermissionStatus: 'unavailable' })
        .skipReason
    ).toBe('os_permission_not_granted');
  });

  it('strictly blocks camera access on break, clocked out, screen locked, or sensitive pause', () => {
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), sessionStatus: 'on_break' }).skipReason
    ).toBe('on_break');
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), sessionStatus: null }).skipReason
    ).toBe('clocked_out');
    expect(
      evaluateWebcamEligibility({ ...baseWebcamInput(), isScreenLocked: true }).skipReason
    ).toBe('screen_locked');
    expect(
      evaluateWebcamEligibility({
        ...baseWebcamInput(),
        sensitivePauseUntilIso: '2026-12-05T10:05:00Z',
      }).skipReason
    ).toBe('sensitive_pause');
  });
});
