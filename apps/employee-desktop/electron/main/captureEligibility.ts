import type { MonitoringPolicyVersion } from '@wfm/shared-types';

export interface CaptureEligibilityInput {
  authenticated: boolean;
  deviceStatus: 'active' | 'revoked' | null;
  sessionStatus: 'active' | 'on_break' | 'closed' | null;
  policy: Pick<
    MonitoringPolicyVersion,
    | 'screenshot_enabled'
    | 'screenshot_mode'
    | 'screenshot_interval_minutes'
    | 'random_min_interval_minutes'
    | 'random_max_interval_minutes'
    | 'effective_from'
  > | null;
  noticeAcknowledged: boolean;
  selectedDisplayId: string | null;
  isScreenLocked: boolean;
  isOnline: boolean;
  sensitivePauseUntilIso: string | null;
  nowIso: string;
}

export interface CaptureEligibilityResult {
  eligible: boolean;
  skipReason:
    | null
    | 'not_authenticated'
    | 'device_revoked'
    | 'clocked_out'
    | 'on_break'
    | 'policy_disabled'
    | 'policy_not_yet_effective'
    | 'notice_not_acknowledged'
    | 'no_display_selected'
    | 'screen_locked'
    | 'offline'
    | 'sensitive_pause';
}

export function evaluateCaptureEligibility(
  input: CaptureEligibilityInput
): CaptureEligibilityResult {
  if (!input.authenticated) {
    return { eligible: false, skipReason: 'not_authenticated' };
  }
  if (input.deviceStatus !== 'active') {
    return { eligible: false, skipReason: 'device_revoked' };
  }
  if (!input.sessionStatus || input.sessionStatus === 'closed') {
    return { eligible: false, skipReason: 'clocked_out' };
  }
  if (input.sessionStatus === 'on_break') {
    return { eligible: false, skipReason: 'on_break' };
  }
  if (!input.policy || !input.policy.screenshot_enabled) {
    return { eligible: false, skipReason: 'policy_disabled' };
  }
  if (Date.parse(input.policy.effective_from) > Date.parse(input.nowIso)) {
    return { eligible: false, skipReason: 'policy_not_yet_effective' };
  }
  if (!input.noticeAcknowledged) {
    return { eligible: false, skipReason: 'notice_not_acknowledged' };
  }
  if (!input.selectedDisplayId) {
    return { eligible: false, skipReason: 'no_display_selected' };
  }
  if (input.isScreenLocked) {
    return { eligible: false, skipReason: 'screen_locked' };
  }
  if (!input.isOnline) {
    return { eligible: false, skipReason: 'offline' };
  }
  if (
    input.sensitivePauseUntilIso &&
    Date.parse(input.sensitivePauseUntilIso) > Date.parse(input.nowIso)
  ) {
    return { eligible: false, skipReason: 'sensitive_pause' };
  }

  return { eligible: true, skipReason: null };
}

export function computeNextCaptureDelayMs(
  policy: Pick<
    MonitoringPolicyVersion,
    | 'screenshot_mode'
    | 'screenshot_interval_minutes'
    | 'random_min_interval_minutes'
    | 'random_max_interval_minutes'
  >,
  randomUnit = Math.random()
): number {
  if (policy.screenshot_mode === 'fixed') {
    const mins = policy.screenshot_interval_minutes ?? 30;
    return Math.max(5, mins) * 60_000;
  }
  const minMins = policy.random_min_interval_minutes ?? 25;
  const maxMins = Math.max(minMins, policy.random_max_interval_minutes ?? 35);
  const clampedRandom = Math.min(1, Math.max(0, randomUnit));
  const chosenMinutes = minMins + clampedRandom * (maxMins - minMins);
  return Math.round(chosenMinutes * 60_000);
}
