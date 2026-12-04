import { createHash } from 'node:crypto';
import os from 'node:os';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  DesktopAuthSession,
  DesktopGateState,
  Profile,
  RegisterDeviceResponse,
  SignInCredentials,
} from '@wfm/shared-types';
import {
  assertSafeClientSupabaseKey,
  RegisterDeviceSchema,
  SignInCredentialsSchema,
} from '@wfm/validation';
import type { SealedTokenStore } from './tokenStore.js';

export class DesktopSessionService {
  private readonly supabaseUrl: string;
  private readonly supabaseAnonKey: string;
  private readonly appVersion: string;
  private readonly tokenStore: SealedTokenStore;
  private client: SupabaseClient | null = null;
  private currentSession: DesktopAuthSession | null = null;

  constructor(params: {
    supabaseUrl: string;
    supabaseAnonKey: string;
    appVersion: string;
    tokenStore: SealedTokenStore;
  }) {
    this.supabaseUrl = params.supabaseUrl;
    this.supabaseAnonKey = params.supabaseAnonKey;
    this.appVersion = params.appVersion;
    this.tokenStore = params.tokenStore;
  }

  private getClient(): SupabaseClient {
    if (this.client) return this.client;
    assertSafeClientSupabaseKey(this.supabaseAnonKey);
    this.client = createClient(this.supabaseUrl, this.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: true,
      },
    });
    return this.client;
  }

  computeDeviceFingerprint(): string {
    const raw = `${os.hostname()}|${os.platform()}|${os.arch()}|${os.userInfo().username}`;
    return createHash('sha256').update(raw).digest('hex');
  }

  async signIn(credentials: SignInCredentials): Promise<DesktopAuthSession> {
    const parsed = SignInCredentialsSchema.parse(credentials);
    const client = this.getClient();

    const { data, error } = await client.auth.signInWithPassword({
      email: parsed.email,
      password: parsed.password,
    });

    if (error || !data.session || !data.user) {
      throw new Error(error?.message ?? 'Authentication failed.');
    }

    this.tokenStore.save({
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    });

    return this.buildSessionContext(data.user.id, data.user.email ?? parsed.email);
  }

  async restoreSession(): Promise<DesktopAuthSession | null> {
    if (!this.supabaseUrl || !this.supabaseAnonKey) return null;
    const saved = this.tokenStore.load();
    if (!saved) return null;

    const client = this.getClient();
    const { data, error } = await client.auth.setSession({
      access_token: saved.accessToken,
      refresh_token: saved.refreshToken,
    });

    if (error || !data.session || !data.user) {
      this.tokenStore.clear();
      this.currentSession = null;
      return null;
    }

    this.tokenStore.save({
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    });

    return this.buildSessionContext(data.user.id, data.user.email ?? '');
  }

  async recheckDevice(): Promise<DesktopAuthSession | null> {
    if (!this.currentSession) return this.restoreSession();
    return this.buildSessionContext(this.currentSession.userId, this.currentSession.email);
  }

  getCachedSession(): DesktopAuthSession | null {
    return this.currentSession;
  }

  getAuthenticatedClient(): SupabaseClient {
    return this.getClient();
  }

  getSessionMeta(): {
    userId: string;
    deviceId: string | null;
    deviceStatus: 'active' | 'revoked' | null;
    teamId: string | null;
  } | null {
    if (!this.currentSession) return null;
    return {
      userId: this.currentSession.userId,
      deviceId: this.currentSession.deviceId,
      deviceStatus: this.currentSession.deviceStatus,
      teamId: this.currentSession.profile.team_id,
    };
  }

  async signOut(): Promise<void> {
    try {
      if (this.client) {
        await this.client.auth.signOut();
      }
    } finally {
      this.tokenStore.clear();
      this.currentSession = null;
    }
  }

  private async buildSessionContext(userId: string, email: string): Promise<DesktopAuthSession> {
    const client = this.getClient();
    const { data: profile, error: profErr } = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (profErr || !profile) {
      throw new Error(profErr?.message ?? 'User profile not found.');
    }

    const typedProfile = profile as Profile;
    const devicePayload = RegisterDeviceSchema.parse({
      device_fingerprint_hash: this.computeDeviceFingerprint(),
      device_name: os.hostname(),
      platform: 'win32',
      os_version: os.release(),
      app_version: this.appVersion,
    });

    const { data: regData, error: regErr } = await client.functions.invoke<RegisterDeviceResponse>(
      'register-device',
      { body: devicePayload }
    );

    if (regErr || !regData) {
      throw new Error(regErr?.message ?? 'Failed to verify device registration.');
    }

    let gateState: DesktopGateState = 'ready';
    if (!typedProfile.is_active || !regData.account_active) {
      gateState = 'account_inactive';
    } else if (regData.status === 'revoked') {
      gateState = 'device_revoked';
    } else if (regData.update_required) {
      gateState = 'update_required';
    }

    const session: DesktopAuthSession = {
      userId,
      email,
      profile: typedProfile,
      deviceId: regData.device_id,
      deviceStatus: regData.status,
      gateState,
      minSupportedVersion: regData.min_supported_desktop_version,
      currentAppVersion: this.appVersion,
      timezone: regData.organization_timezone,
    };

    this.currentSession = session;
    return session;
  }
}
