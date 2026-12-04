import type { DeviceStatus, Profile, UserRole } from './domain.js';

export type ManageUserAction =
  | {
      action: 'create_user';
      email: string;
      password: string;
      full_name: string;
      role: UserRole;
      team_id: string | null;
      job_title: string | null;
    }
  | {
      action: 'update_user';
      user_id: string;
      full_name?: string;
      role?: UserRole;
      team_id?: string | null;
      job_title?: string | null;
      is_active?: boolean;
    };

export interface ManageUserResponse {
  profile: Profile;
}

export interface RegisterDeviceRequest {
  device_fingerprint_hash: string;
  device_name: string;
  platform: 'win32';
  os_version: string;
  app_version: string;
}

export interface RegisterDeviceResponse {
  device_id: string;
  status: DeviceStatus;
  update_required: boolean;
  min_supported_desktop_version: string;
  organization_timezone: string;
  account_active: boolean;
}
