export function authorizeEvidenceUploadRequest(params: {
  sessionStatus: 'active' | 'on_break' | 'closed' | 'needs_review' | null;
  sessionEmployeeId: string | null;
  callerId: string;
  evidenceType: 'screenshot' | 'webcam_verification';
  policyEnabledForType: boolean;
  policyEffectiveFromIso: string;
  nowIso: string;
  noticeAccepted: boolean;
  webcamConsentAccepted: boolean;
}): { allowed: boolean; reason?: string } {
  if (!params.sessionStatus || params.sessionEmployeeId !== params.callerId) {
    return { allowed: false, reason: 'No active work session owned by caller.' };
  }
  if (params.sessionStatus !== 'active') {
    return { allowed: false, reason: `Capture forbidden while session status is ${params.sessionStatus}.` };
  }
  if (Date.parse(params.policyEffectiveFromIso) > Date.parse(params.nowIso)) {
    return { allowed: false, reason: 'Policy effective_from is in the future.' };
  }
  if (!params.policyEnabledForType) {
    return { allowed: false, reason: `${params.evidenceType} capture is disabled by policy.` };
  }
  if (!params.noticeAccepted) {
    return { allowed: false, reason: 'Monitoring notice has not been acknowledged.' };
  }
  if (params.evidenceType === 'webcam_verification' && !params.webcamConsentAccepted) {
    return { allowed: false, reason: 'Explicit webcam consent is required.' };
  }
  return { allowed: true };
}

export function computeDeleteAfterIso(capturedAtIso: string, retentionDays: number): string {
  const ms = Date.parse(capturedAtIso) + retentionDays * 86_400_000;
  return new Date(ms).toISOString();
}
