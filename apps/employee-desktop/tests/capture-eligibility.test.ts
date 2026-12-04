import { describe, expect, it } from 'vitest';
import {
  computeNextCaptureDelayMs,
  evaluateCaptureEligibility,
  type CaptureEligibilityInput,
} from '../electron/main/captureEligibility.js';

function baseEligibleInput(): CaptureEligibilityInput {
  return {
    authenticated: true,
    deviceStatus: 'active',
    sessionStatus: 'active',
    policy: {
      screenshot_enabled: true,
      screenshot_mode: 'fixed',
      screenshot_interval_minutes: 30,
      random_min_interval_minutes: null,
      random_max_interval_minutes: null,
      effective_from: '2026-12-01T00:00:00Z',
    },
    noticeAcknowledged: true,
    selectedDisplayId: 'display-1',
    isScreenLocked: false,
    isOnline: true,
    sensitivePauseUntilIso: null,
    nowIso: '2026-12-04T10:00:00Z',
  };
}

describe('Stage 3 screenshot capture eligibility & scheduling', () => {
  it('allows capture only when every single eligibility condition holds', () => {
    expect(evaluateCaptureEligibility(baseEligibleInput())).toEqual({
      eligible: true,
      skipReason: null,
    });
  });

  it('blocks capture when clocked out, on break, locked, paused, offline, or unacknowledged', () => {
    expect(
      evaluateCaptureEligibility({ ...baseEligibleInput(), sessionStatus: null }).skipReason
    ).toBe('clocked_out');
    expect(
      evaluateCaptureEligibility({ ...baseEligibleInput(), sessionStatus: 'closed' }).skipReason
    ).toBe('clocked_out');
    expect(
      evaluateCaptureEligibility({ ...baseEligibleInput(), sessionStatus: 'on_break' }).skipReason
    ).toBe('on_break');
    expect(
      evaluateCaptureEligibility({ ...baseEligibleInput(), isScreenLocked: true }).skipReason
    ).toBe('screen_locked');
    expect(
      evaluateCaptureEligibility({ ...baseEligibleInput(), isOnline: false }).skipReason
    ).toBe('offline');
    expect(
      evaluateCaptureEligibility({ ...baseEligibleInput(), noticeAcknowledged: false }).skipReason
    ).toBe('notice_not_acknowledged');
    expect(
      evaluateCaptureEligibility({
        ...baseEligibleInput(),
        sensitivePauseUntilIso: '2026-12-04T10:05:00Z',
      }).skipReason
    ).toBe('sensitive_pause');
    expect(
      evaluateCaptureEligibility({ ...baseEligibleInput(), deviceStatus: 'revoked' }).skipReason
    ).toBe('device_revoked');
  });

  it('enforces policy effective_from and disabled flag', () => {
    const base = baseEligibleInput();
    expect(
      evaluateCaptureEligibility({
        ...base,
        policy: { ...base.policy!, effective_from: '2026-12-05T00:00:00Z' },
      }).skipReason
    ).toBe('policy_not_yet_effective');

    expect(
      evaluateCaptureEligibility({
        ...base,
        policy: { ...base.policy!, screenshot_enabled: false },
      }).skipReason
    ).toBe('policy_disabled');
  });

  it('computes fixed and randomized capture intervals deterministically', () => {
    expect(
      computeNextCaptureDelayMs({
        screenshot_mode: 'fixed',
        screenshot_interval_minutes: 30,
        random_min_interval_minutes: null,
        random_max_interval_minutes: null,
      })
    ).toBe(30 * 60_000);

    expect(
      computeNextCaptureDelayMs(
        {
          screenshot_mode: 'randomized',
          screenshot_interval_minutes: null,
          random_min_interval_minutes: 25,
          random_max_interval_minutes: 35,
        },
        0
      )
    ).toBe(25 * 60_000);

    expect(
      computeNextCaptureDelayMs(
        {
          screenshot_mode: 'randomized',
          screenshot_interval_minutes: null,
          random_min_interval_minutes: 25,
          random_max_interval_minutes: 35,
        },
        1
      )
    ).toBe(35 * 60_000);
  });
});
