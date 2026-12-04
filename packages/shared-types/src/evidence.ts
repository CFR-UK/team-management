export const SCREENSHOT_MODES = ['fixed', 'randomized'] as const;
export type ScreenshotMode = (typeof SCREENSHOT_MODES)[number];

export const CAPTURE_SCOPES = ['selected_display', 'all_displays'] as const;
export type CaptureScope = (typeof CAPTURE_SCOPES)[number];

export const EVIDENCE_TYPES = ['screenshot', 'webcam_verification'] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const EVIDENCE_UPLOAD_STATUSES = ['pending', 'uploaded', 'failed', 'skipped'] as const;
export type EvidenceUploadStatus = (typeof EVIDENCE_UPLOAD_STATUSES)[number];

export const VERIFICATION_REVIEW_STATUSES = [
  'pending',
  'verified',
  'not_clear',
  'not_available',
  'employee_disputed',
] as const;
export type VerificationReviewStatus = (typeof VERIFICATION_REVIEW_STATUSES)[number];

export const CONSENT_TYPES = ['monitoring_notice', 'webcam_verification'] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export const CONSENT_STATUSES = ['accepted', 'consent_not_granted', 'withdrawn'] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

export interface MonitoringPolicyVersion {
  id: string;
  name: string;
  version: number;
  notice_version: string;
  screenshot_enabled: boolean;
  screenshot_mode: ScreenshotMode;
  screenshot_interval_minutes: number | null;
  random_min_interval_minutes: number | null;
  random_max_interval_minutes: number | null;
  capture_scope: CaptureScope;
  capture_during_breaks: false;
  capture_outside_active_session: false;
  webcam_enabled: boolean;
  webcam_interval_minutes: number | null;
  screenshot_retention_days: number;
  webcam_retention_days: number;
  effective_from: string;
  superseded_at: string | null;
  created_by: string;
  created_at: string;
}

export interface ConsentRecord {
  id: string;
  employee_id: string;
  device_id: string;
  consent_type: ConsentType;
  notice_version: string;
  policy_version_id: string;
  status: ConsentStatus;
  accepted_at: string | null;
  withdrawn_at: string | null;
  created_at: string;
}

export interface EvidenceRecord {
  id: string;
  employee_id: string;
  session_id: string;
  device_id: string;
  evidence_type: EvidenceType;
  storage_bucket: 'evidence-screenshots' | 'evidence-webcam';
  storage_path: string | null;
  mime_type: string | null;
  byte_size: number | null;
  captured_at: string;
  upload_status: EvidenceUploadStatus;
  failure_reason: string | null;
  policy_version_id: string;
  review_status: VerificationReviewStatus;
  delete_after: string;
  deleted_at: string | null;
  created_at: string;
}

export interface DisplaySourceInfo {
  id: string;
  name: string;
  display_id: string;
  is_primary: boolean;
}

export interface DesktopMonitoringStatus {
  policy: MonitoringPolicyVersion | null;
  noticeAcknowledged: boolean;
  selectedDisplayId: string | null;
  isCaptureEligible: boolean;
  indicatorLabel: string;
  sensitivePauseUntil: string | null;
  nextCaptureAt: string | null;
  lastCaptureAt: string | null;
  lastCaptureStatus: EvidenceUploadStatus | null;
  lastFailureReason: string | null;
}

export type OsCameraPermissionStatus = 'granted' | 'denied' | 'not-determined' | 'unavailable';

export interface DesktopWebcamStatus {
  policyEnabled: boolean;
  webcamIntervalMinutes: number | null;
  consentStatus: ConsentStatus | 'pending';
  osPermissionStatus: OsCameraPermissionStatus;
  isCameraActive: boolean;
  isCaptureEligible: boolean;
  indicatorLabel: string;
  nextCaptureAt: string | null;
  lastVerificationAt: string | null;
  lastVerificationStatus: EvidenceUploadStatus | null;
  lastReason: string | null;
}

export interface VerificationReview {
  id: string;
  evidence_id: string;
  reviewer_id: string;
  status: VerificationReviewStatus;
  reason: string | null;
  reviewed_at: string;
  created_at: string;
}
