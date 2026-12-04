import type {
  ConsentStatus,
  MonitoringPolicyVersion,
  OsCameraPermissionStatus,
} from '@wfm/shared-types';

export interface WebcamEligibilityInput {
  authenticated: boolean;
  deviceStatus: 'active' | 'revoked' | null;
  sessionStatus: 'active' | 'on_break' | 'closed' | null;
  policy: Pick<
    MonitoringPolicyVersion,
    'webcam_enabled' | 'webcam_interval_minutes' | 'effective_from'
  > | null;
  consentStatus: ConsentStatus | 'pending';
  osPermissionStatus: OsCameraPermissionStatus;
  isScreenLocked: boolean;
  isOnline: boolean;
  sensitivePauseUntilIso: string | null;
  nowIso: string;
}

export interface WebcamEligibilityResult {
  eligible: boolean;
  skipReason:
    | null
    | 'not_authenticated'
    | 'device_revoked'
    | 'clocked_out'
    | 'on_break'
    | 'policy_disabled'
    | 'policy_not_yet_effective'
    | 'consent_not_accepted'
    | 'os_permission_not_granted'
    | 'screen_locked'
    | 'offline'
    | 'sensitive_pause';
}

export function evaluateWebcamEligibility(
  input: WebcamEligibilityInput
): WebcamEligibilityResult {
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
  if (!input.policy || !input.policy.webcam_enabled || !input.policy.webcam_interval_minutes) {
    return { eligible: false, skipReason: 'policy_disabled' };
  }
  if (Date.parse(input.policy.effective_from) > Date.parse(input.nowIso)) {
    return { eligible: false, skipReason: 'policy_not_yet_effective' };
  }
  if (input.consentStatus !== 'accepted') {
    return { eligible: false, skipReason: 'consent_not_accepted' };
  }
  if (input.osPermissionStatus !== 'granted') {
    return { eligible: false, skipReason: 'os_permission_not_granted' };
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
