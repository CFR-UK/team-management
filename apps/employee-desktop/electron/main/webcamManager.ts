import { systemPreferences, type BrowserWindow } from 'electron';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ConsentStatus,
  DesktopWebcamStatus,
  EvidenceUploadStatus,
  MonitoringPolicyVersion,
  OsCameraPermissionStatus,
} from '@wfm/shared-types';
import type { DesktopTimeCoordinator } from './timeCoordinator.js';
import { evaluateWebcamEligibility } from './webcamEligibility.js';

export class DesktopWebcamManager {
  private readonly getClient: () => SupabaseClient;
  private readonly getSessionMeta: () => {
    userId: string;
    deviceId: string | null;
    deviceStatus: 'active' | 'revoked' | null;
  } | null;
  private readonly timeCoordinator: DesktopTimeCoordinator;
  private readonly getWindow: () => BrowserWindow | null;

  private activePolicy: MonitoringPolicyVersion | null = null;
  private consentStatus: ConsentStatus | 'pending' = 'pending';
  private osPermissionStatus: OsCameraPermissionStatus = 'not-determined';
  private isScreenLocked = false;
  private sensitivePauseUntil: string | null = null;
  private isCameraActive = false;
  private nextCaptureAt: string | null = null;
  private lastVerificationAt: string | null = null;
  private lastVerificationStatus: EvidenceUploadStatus | null = null;
  private lastReason: string | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(params: {
    getClient: () => SupabaseClient;
    getSessionMeta: () => {
      userId: string;
      deviceId: string | null;
      deviceStatus: 'active' | 'revoked' | null;
    } | null;
    timeCoordinator: DesktopTimeCoordinator;
    getWindow: () => BrowserWindow | null;
  }) {
    this.getClient = params.getClient;
    this.getSessionMeta = params.getSessionMeta;
    this.timeCoordinator = params.timeCoordinator;
    this.getWindow = params.getWindow;
  }

  setScreenLocked(locked: boolean): void {
    this.isScreenLocked = locked;
  }

  setSensitivePauseUntil(untilIso: string | null): void {
    this.sensitivePauseUntil = untilIso;
  }

  async refreshPolicyAndConsent(): Promise<void> {
    const meta = this.getSessionMeta();
    if (!meta) return;
    const client = this.getClient();
    const nowIso = new Date().toISOString();

    const { data: policy } = await client
      .from('monitoring_policy_versions')
      .select('*')
      .lte('effective_from', nowIso)
      .order('effective_from', { ascending: false })
      .limit(1)
      .maybeSingle();

    this.activePolicy = (policy as MonitoringPolicyVersion | null) ?? null;

    if (this.activePolicy) {
      const { data: consent } = await client
        .from('consent_records')
        .select('status')
        .eq('employee_id', meta.userId)
        .eq('consent_type', 'webcam_verification')
        .eq('policy_version_id', this.activePolicy.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      this.consentStatus = (consent?.status as ConsentStatus | undefined) ?? 'pending';
    } else {
      this.consentStatus = 'pending';
    }

    try {
      const raw = systemPreferences.getMediaAccessStatus('camera');
      if (raw === 'granted' || raw === 'denied' || raw === 'not-determined') {
        this.osPermissionStatus = raw;
      } else {
        this.osPermissionStatus = 'unavailable';
      }
    } catch {
      // On Windows versions where getMediaAccessStatus isn't applicable, Renderer reports OS prompt status
    }
  }

  async respondConsent(
    action: 'accept' | 'decline' | 'withdraw',
    policyVersionId: string,
    noticeVersion: string
  ): Promise<DesktopWebcamStatus> {
    const meta = this.getSessionMeta();
    if (!meta || !meta.deviceId) {
      throw new Error('Cannot record consent without registered device.');
    }
    const status: ConsentStatus =
      action === 'accept'
        ? 'accepted'
        : action === 'decline'
          ? 'consent_not_granted'
          : 'withdrawn';
    const nowIso = new Date().toISOString();
    const client = this.getClient();
    const { error } = await client.from('consent_records').insert({
      employee_id: meta.userId,
      device_id: meta.deviceId,
      consent_type: 'webcam_verification',
      notice_version: noticeVersion,
      policy_version_id: policyVersionId,
      status,
      accepted_at: status === 'accepted' ? nowIso : null,
      withdrawn_at: status === 'withdrawn' ? nowIso : null,
    });
    if (error) throw new Error(error.message);
    this.consentStatus = status;
    if (status === 'accepted') {
      this.scheduleNextCapture();
    } else {
      this.stopScheduler();
    }
    return this.getWebcamStatus();
  }

  async reportOsPermission(status: OsCameraPermissionStatus): Promise<DesktopWebcamStatus> {
    this.osPermissionStatus = status;
    if (status !== 'granted') {
      this.stopScheduler();
    } else {
      this.scheduleNextCapture();
    }
    return this.getWebcamStatus();
  }

  scheduleNextCapture(): void {
    this.stopScheduler();
    if (
      !this.activePolicy?.webcam_enabled ||
      !this.activePolicy.webcam_interval_minutes ||
      this.consentStatus !== 'accepted' ||
      this.osPermissionStatus !== 'granted'
    ) {
      return;
    }
    const delayMs = Math.max(15, this.activePolicy.webcam_interval_minutes) * 60_000;
    this.nextCaptureAt = new Date(Date.now() + delayMs).toISOString();
    this.timer = setTimeout(() => {
      void this.triggerStillCaptureIfEligible();
    }, delayMs);
  }

  stopScheduler(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.nextCaptureAt = null;
    this.isCameraActive = false;
  }

  private async triggerStillCaptureIfEligible(): Promise<void> {
    await this.refreshPolicyAndConsent();
    const meta = this.getSessionMeta();
    const state = await this.timeCoordinator.getActiveState();
    const nowIso = new Date().toISOString();

    const check = evaluateWebcamEligibility({
      authenticated: Boolean(meta),
      deviceStatus: meta?.deviceStatus ?? null,
      sessionStatus: state.session?.status ?? null,
      policy: this.activePolicy,
      consentStatus: this.consentStatus,
      osPermissionStatus: this.osPermissionStatus,
      isScreenLocked: this.isScreenLocked,
      isOnline: state.isOnline,
      sensitivePauseUntilIso: this.sensitivePauseUntil,
      nowIso,
    });

    if (!check.eligible) {
      this.lastVerificationStatus = 'skipped';
      this.lastReason = check.skipReason;
      this.scheduleNextCapture();
      return;
    }

    const win = this.getWindow();
    if (!win || win.isDestroyed()) {
      this.lastVerificationStatus = 'skipped';
      this.lastReason = 'window_unavailable_for_visible_camera_indicator';
      this.scheduleNextCapture();
      return;
    }

    this.isCameraActive = true;
    win.webContents.send('wfm:webcamCaptureRequested');
  }

  async uploadWebcamSnapshot(jpegBase64: string): Promise<DesktopWebcamStatus> {
    this.isCameraActive = false;
    try {
      await this.refreshPolicyAndConsent();
      const meta = this.getSessionMeta();
      const state = await this.timeCoordinator.getActiveState();
      const nowIso = new Date().toISOString();

      const check = evaluateWebcamEligibility({
        authenticated: Boolean(meta),
        deviceStatus: meta?.deviceStatus ?? null,
        sessionStatus: state.session?.status ?? null,
        policy: this.activePolicy,
        consentStatus: this.consentStatus,
        osPermissionStatus: this.osPermissionStatus,
        isScreenLocked: this.isScreenLocked,
        isOnline: state.isOnline,
        sensitivePauseUntilIso: this.sensitivePauseUntil,
        nowIso,
      });

      if (!check.eligible || !meta?.deviceId || !state.session || !this.activePolicy) {
        this.lastVerificationStatus = 'skipped';
        this.lastReason = check.skipReason;
        return this.getWebcamStatus();
      }

      const client = this.getClient();
      const { data: ticket, error: ticketErr } = await client.functions.invoke<{
        evidence_id: string;
        signed_upload_url: string;
      }>('request-upload-url', {
        body: {
          session_id: state.session.id,
          device_id: meta.deviceId,
          policy_version_id: this.activePolicy.id,
          evidence_type: 'webcam_verification',
          captured_at: nowIso,
          mime_type: 'image/jpeg',
        },
      });

      if (ticketErr || !ticket) {
        this.lastVerificationStatus = 'failed';
        this.lastReason = ticketErr?.message ?? 'request_upload_url_failed';
        return this.getWebcamStatus();
      }

      const bytes = Buffer.from(jpegBase64, 'base64');
      const putRes = await fetch(ticket.signed_upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg' },
        body: new Uint8Array(bytes),
      });

      if (!putRes.ok) {
        await client.functions.invoke('confirm-evidence-upload', {
          body: {
            evidence_id: ticket.evidence_id,
            upload_status: 'failed',
            failure_reason: `storage_put_http_${putRes.status}`,
          },
        });
        this.lastVerificationStatus = 'failed';
        this.lastReason = `storage_put_http_${putRes.status}`;
        return this.getWebcamStatus();
      }

      await client.functions.invoke('confirm-evidence-upload', {
        body: {
          evidence_id: ticket.evidence_id,
          upload_status: 'uploaded',
        },
      });
      this.lastVerificationAt = nowIso;
      this.lastVerificationStatus = 'uploaded';
      this.lastReason = null;
      return this.getWebcamStatus();
    } finally {
      this.scheduleNextCapture();
    }
  }

  async recordWebcamUnavailable(reason: string): Promise<DesktopWebcamStatus> {
    this.isCameraActive = false;
    this.lastVerificationStatus = 'skipped';
    this.lastReason = reason;
    this.scheduleNextCapture();
    return this.getWebcamStatus();
  }

  async disputeVerification(evidenceId: string, reason: string): Promise<void> {
    const client = this.getClient();
    const { error } = await client.functions.invoke('review-verification', {
      body: {
        evidence_id: evidenceId,
        status: 'employee_disputed',
        reason,
      },
    });
    if (error) throw new Error(error.message);
  }

  async getWebcamStatus(): Promise<DesktopWebcamStatus> {
    await this.refreshPolicyAndConsent();
    const meta = this.getSessionMeta();
    const state = await this.timeCoordinator.getActiveState();
    const nowIso = new Date().toISOString();

    const check = evaluateWebcamEligibility({
      authenticated: Boolean(meta),
      deviceStatus: meta?.deviceStatus ?? null,
      sessionStatus: state.session?.status ?? null,
      policy: this.activePolicy,
      consentStatus: this.consentStatus,
      osPermissionStatus: this.osPermissionStatus,
      isScreenLocked: this.isScreenLocked,
      isOnline: state.isOnline,
      sensitivePauseUntilIso: this.sensitivePauseUntil,
      nowIso,
    });

    let indicatorLabel = 'Webcam Verification Off';
    if (this.isCameraActive) {
      indicatorLabel = 'CAMERA ACTIVE (Capturing Still Frame)';
    } else if (!this.activePolicy?.webcam_enabled) {
      indicatorLabel = 'Webcam Verification Disabled by Policy';
    } else if (this.consentStatus === 'withdrawn') {
      indicatorLabel = 'Webcam Consent Withdrawn';
    } else if (this.consentStatus === 'consent_not_granted') {
      indicatorLabel = 'Webcam Consent Not Granted';
    } else if (this.consentStatus !== 'accepted') {
      indicatorLabel = 'Webcam Consent Required';
    } else if (this.osPermissionStatus !== 'granted') {
      indicatorLabel = `Camera OS Permission: ${this.osPermissionStatus}`;
    } else if (check.eligible) {
      indicatorLabel = `Webcam Verification Ready (${this.activePolicy.webcam_interval_minutes}m)`;
    } else {
      indicatorLabel = `Webcam Paused (${check.skipReason ?? 'inactive'})`;
    }

    return {
      policyEnabled: Boolean(this.activePolicy?.webcam_enabled),
      webcamIntervalMinutes: this.activePolicy?.webcam_interval_minutes ?? null,
      consentStatus: this.consentStatus,
      osPermissionStatus: this.osPermissionStatus,
      isCameraActive: this.isCameraActive,
      isCaptureEligible: check.eligible,
      indicatorLabel,
      nextCaptureAt: this.nextCaptureAt,
      lastVerificationAt: this.lastVerificationAt,
      lastVerificationStatus: this.lastVerificationStatus,
      lastReason: this.lastReason,
    };
  }
}
