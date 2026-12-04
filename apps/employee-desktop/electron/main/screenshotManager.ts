import { desktopCapturer, screen } from 'electron';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  DesktopMonitoringStatus,
  DisplaySourceInfo,
  EvidenceRecord,
  EvidenceUploadStatus,
  MonitoringPolicyVersion,
} from '@wfm/shared-types';
import {
  computeNextCaptureDelayMs,
  evaluateCaptureEligibility,
} from './captureEligibility.js';
import type { DesktopTimeCoordinator } from './timeCoordinator.js';

export class DesktopScreenshotManager {
  private readonly getClient: () => SupabaseClient;
  private readonly getSessionMeta: () => {
    userId: string;
    deviceId: string | null;
    deviceStatus: 'active' | 'revoked' | null;
  } | null;
  private readonly timeCoordinator: DesktopTimeCoordinator;

  private activePolicy: MonitoringPolicyVersion | null = null;
  private noticeAcknowledged = false;
  private selectedDisplayId: string | null = null;
  private isScreenLocked = false;
  private sensitivePauseUntil: string | null = null;
  private nextCaptureAt: string | null = null;
  private lastCaptureAt: string | null = null;
  private lastCaptureStatus: EvidenceUploadStatus | null = null;
  private lastFailureReason: string | null = null;
  private captureTimer: NodeJS.Timeout | null = null;

  constructor(params: {
    getClient: () => SupabaseClient;
    getSessionMeta: () => {
      userId: string;
      deviceId: string | null;
      deviceStatus: 'active' | 'revoked' | null;
    } | null;
    timeCoordinator: DesktopTimeCoordinator;
  }) {
    this.getClient = params.getClient;
    this.getSessionMeta = params.getSessionMeta;
    this.timeCoordinator = params.timeCoordinator;
  }

  setScreenLocked(locked: boolean): void {
    this.isScreenLocked = locked;
  }

  async listDisplays(): Promise<DisplaySourceInfo[]> {
    const primaryId = String(screen.getPrimaryDisplay().id);
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 1, height: 1 },
    });
    const list = sources.map((s) => ({
      id: s.id,
      name: s.name || 'Display',
      display_id: s.display_id || s.id,
      is_primary: (s.display_id || s.id) === primaryId,
    }));
    if (!this.selectedDisplayId && list.length > 0) {
      this.selectedDisplayId = (list.find((d) => d.is_primary) ?? list[0])!.display_id;
    }
    return list;
  }

  async selectDisplay(displayId: string): Promise<DesktopMonitoringStatus> {
    this.selectedDisplayId = displayId;
    return this.getMonitoringStatus();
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
        .eq('consent_type', 'monitoring_notice')
        .eq('policy_version_id', this.activePolicy.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      this.noticeAcknowledged = consent?.status === 'accepted';
    } else {
      this.noticeAcknowledged = false;
    }
  }

  async acknowledgeMonitoringNotice(
    policyVersionId: string,
    noticeVersion: string
  ): Promise<DesktopMonitoringStatus> {
    const meta = this.getSessionMeta();
    if (!meta || !meta.deviceId) {
      throw new Error('Cannot acknowledge notice without registered device.');
    }
    const client = this.getClient();
    const { error } = await client.from('consent_records').insert({
      employee_id: meta.userId,
      device_id: meta.deviceId,
      consent_type: 'monitoring_notice',
      notice_version: noticeVersion,
      policy_version_id: policyVersionId,
      status: 'accepted',
      accepted_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    this.noticeAcknowledged = true;
    this.scheduleNextCapture();
    return this.getMonitoringStatus();
  }

  async startSensitivePause(minutes: 5 | 10 | 15, reason: string): Promise<DesktopMonitoringStatus> {
    const until = new Date(Date.now() + minutes * 60_000).toISOString();
    this.sensitivePauseUntil = until;
    await this.timeCoordinator.emitCustomEvent('sensitive_pause_start', {
      minutes,
      reason,
      until,
    });
    return this.getMonitoringStatus();
  }

  async endSensitivePause(): Promise<DesktopMonitoringStatus> {
    this.sensitivePauseUntil = null;
    await this.timeCoordinator.emitCustomEvent('sensitive_pause_end', {});
    return this.getMonitoringStatus();
  }

  async listMyEvidenceStatus(): Promise<EvidenceRecord[]> {
    const meta = this.getSessionMeta();
    if (!meta) return [];
    const client = this.getClient();
    const { data, error } = await client
      .from('evidence')
      .select('*')
      .eq('employee_id', meta.userId)
      .order('captured_at', { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return (data ?? []) as EvidenceRecord[];
  }

  scheduleNextCapture(): void {
    this.stopScheduler();
    if (!this.activePolicy || !this.activePolicy.screenshot_enabled) {
      this.nextCaptureAt = null;
      return;
    }
    const delayMs = computeNextCaptureDelayMs(this.activePolicy);
    this.nextCaptureAt = new Date(Date.now() + delayMs).toISOString();
    this.captureTimer = setTimeout(() => {
      void this.runScheduledCapture();
    }, delayMs);
  }

  stopScheduler(): void {
    if (this.captureTimer) {
      clearTimeout(this.captureTimer);
      this.captureTimer = null;
    }
    this.nextCaptureAt = null;
  }

  async getMonitoringStatus(): Promise<DesktopMonitoringStatus> {
    await this.refreshPolicyAndConsent();
    const meta = this.getSessionMeta();
    const state = await this.timeCoordinator.getActiveState();
    const nowIso = new Date().toISOString();

    if (this.sensitivePauseUntil && Date.parse(this.sensitivePauseUntil) <= Date.parse(nowIso)) {
      this.sensitivePauseUntil = null;
    }

    const check = evaluateCaptureEligibility({
      authenticated: Boolean(meta),
      deviceStatus: meta?.deviceStatus ?? null,
      sessionStatus: state.session?.status ?? null,
      policy: this.activePolicy,
      noticeAcknowledged: this.noticeAcknowledged,
      selectedDisplayId: this.selectedDisplayId,
      isScreenLocked: this.isScreenLocked,
      isOnline: state.isOnline,
      sensitivePauseUntilIso: this.sensitivePauseUntil,
      nowIso,
    });

    let indicatorLabel = 'Monitoring Off (Clocked Out)';
    if (state.session?.status === 'on_break') {
      indicatorLabel = 'Capture Paused (On Break)';
    } else if (check.skipReason === 'sensitive_pause') {
      indicatorLabel = 'Capture Paused (Sensitive Content)';
    } else if (check.eligible && this.activePolicy) {
      const modeDesc =
        this.activePolicy.screenshot_mode === 'fixed'
          ? `Fixed ${this.activePolicy.screenshot_interval_minutes}m`
          : `Random ${this.activePolicy.random_min_interval_minutes}-${this.activePolicy.random_max_interval_minutes}m`;
      indicatorLabel = `Work Monitoring ACTIVE (${modeDesc})`;
    } else if (state.session?.status === 'active') {
      indicatorLabel = `Monitoring Inactive (${check.skipReason ?? 'disabled'})`;
    }

    return {
      policy: this.activePolicy,
      noticeAcknowledged: this.noticeAcknowledged,
      selectedDisplayId: this.selectedDisplayId,
      isCaptureEligible: check.eligible,
      indicatorLabel,
      sensitivePauseUntil: this.sensitivePauseUntil,
      nextCaptureAt: this.nextCaptureAt,
      lastCaptureAt: this.lastCaptureAt,
      lastCaptureStatus: this.lastCaptureStatus,
      lastFailureReason: this.lastFailureReason,
    };
  }

  private async runScheduledCapture(): Promise<void> {
    try {
      await this.refreshPolicyAndConsent();
      const meta = this.getSessionMeta();
      const state = await this.timeCoordinator.getActiveState();
      const nowIso = new Date().toISOString();

      const check = evaluateCaptureEligibility({
        authenticated: Boolean(meta),
        deviceStatus: meta?.deviceStatus ?? null,
        sessionStatus: state.session?.status ?? null,
        policy: this.activePolicy,
        noticeAcknowledged: this.noticeAcknowledged,
        selectedDisplayId: this.selectedDisplayId,
        isScreenLocked: this.isScreenLocked,
        isOnline: state.isOnline,
        sensitivePauseUntilIso: this.sensitivePauseUntil,
        nowIso,
      });

      if (!check.eligible || !meta?.deviceId || !state.session || !this.activePolicy) {
        this.lastCaptureStatus = 'skipped';
        this.lastFailureReason = check.skipReason;
        return;
      }

      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1920, height: 1080 },
      });
      const target = sources.find(
        (s) => (s.display_id || s.id) === this.selectedDisplayId
      );

      if (!target || target.thumbnail.isEmpty()) {
        this.lastCaptureStatus = 'failed';
        this.lastFailureReason = 'capture_failed_no_display_or_permission';
        return;
      }

      const jpegBuffer = target.thumbnail.toJPEG(75);
      const client = this.getClient();

      const { data: uploadTicket, error: ticketErr } = await client.functions.invoke<{
        evidence_id: string;
        signed_upload_url: string;
      }>('request-upload-url', {
        body: {
          session_id: state.session.id,
          device_id: meta.deviceId,
          policy_version_id: this.activePolicy.id,
          evidence_type: 'screenshot',
          captured_at: nowIso,
          mime_type: 'image/jpeg',
        },
      });

      if (ticketErr || !uploadTicket) {
        this.lastCaptureStatus = 'failed';
        this.lastFailureReason = ticketErr?.message ?? 'request_upload_url_failed';
        return;
      }

      const putRes = await fetch(uploadTicket.signed_upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg' },
        body: new Uint8Array(jpegBuffer),
      });

      if (!putRes.ok) {
        await client.functions.invoke('confirm-evidence-upload', {
          body: {
            evidence_id: uploadTicket.evidence_id,
            upload_status: 'failed',
            failure_reason: `storage_put_http_${putRes.status}`,
          },
        });
        this.lastCaptureStatus = 'failed';
        this.lastFailureReason = `storage_put_http_${putRes.status}`;
        return;
      }

      const { error: confirmErr } = await client.functions.invoke('confirm-evidence-upload', {
        body: {
          evidence_id: uploadTicket.evidence_id,
          upload_status: 'uploaded',
        },
      });

      if (confirmErr) {
        this.lastCaptureStatus = 'failed';
        this.lastFailureReason = confirmErr.message;
        return;
      }

      this.lastCaptureAt = nowIso;
      this.lastCaptureStatus = 'uploaded';
      this.lastFailureReason = null;
    } finally {
      if (this.activePolicy?.screenshot_enabled) {
        this.scheduleNextCapture();
      }
    }
  }
}
