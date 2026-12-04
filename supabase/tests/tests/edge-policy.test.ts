import { describe, expect, it } from 'vitest';
import { authorizeManageUser } from '../../functions/manage-user/policy.js';
import { evaluateDeviceGate } from '../../functions/register-device/policy.js';

describe('Edge Function RBAC & device gate policies', () => {
  it('blocks employees and team leads from managing users', () => {
    expect(
      authorizeManageUser({
        callerId: 'u1',
        callerRole: 'employee',
        callerCanManageEmployees: false,
        callerScopeType: null,
        callerGrantedTeamId: null,
        action: 'create_user',
        requestedRole: 'employee',
      }).allowed
    ).toBe(false);

    expect(
      authorizeManageUser({
        callerId: 'u2',
        callerRole: 'team_lead',
        callerCanManageEmployees: true,
        callerScopeType: 'assigned_team',
        callerGrantedTeamId: null,
        action: 'create_user',
        requestedRole: 'employee',
      }).allowed
    ).toBe(false);
  });

  it('blocks Admin from creating Super Admin, creating Admin, or promoting self', () => {
    const createSuper = authorizeManageUser({
      callerId: 'admin-1',
      callerRole: 'admin',
      callerCanManageEmployees: true,
      callerScopeType: 'all_employees',
      callerGrantedTeamId: null,
      action: 'create_user',
      requestedRole: 'super_admin',
    });
    expect(createSuper.allowed).toBe(false);

    const createAdmin = authorizeManageUser({
      callerId: 'admin-1',
      callerRole: 'admin',
      callerCanManageEmployees: true,
      callerScopeType: 'all_employees',
      callerGrantedTeamId: null,
      action: 'create_user',
      requestedRole: 'admin',
    });
    expect(createAdmin.allowed).toBe(false);

    const selfUpdate = authorizeManageUser({
      callerId: 'admin-1',
      callerRole: 'admin',
      callerCanManageEmployees: true,
      callerScopeType: 'all_employees',
      callerGrantedTeamId: null,
      action: 'update_user',
      targetUserId: 'admin-1',
      targetCurrentRole: 'admin',
      requestedRole: 'super_admin',
    });
    expect(selfUpdate.allowed).toBe(false);
  });

  it('restricts team-scoped Admin to granted team', () => {
    const wrongTeam = authorizeManageUser({
      callerId: 'admin-1',
      callerRole: 'admin',
      callerCanManageEmployees: true,
      callerScopeType: 'specific_team',
      callerGrantedTeamId: 'team-a',
      action: 'create_user',
      requestedRole: 'employee',
      requestedTeamId: 'team-b',
    });
    expect(wrongTeam.allowed).toBe(false);

    const rightTeam = authorizeManageUser({
      callerId: 'admin-1',
      callerRole: 'admin',
      callerCanManageEmployees: true,
      callerScopeType: 'specific_team',
      callerGrantedTeamId: 'team-a',
      action: 'create_user',
      requestedRole: 'employee',
      requestedTeamId: 'team-a',
    });
    expect(rightTeam.allowed).toBe(true);
  });

  it('allows Super Admin to manage any role except self-demotion', () => {
    expect(
      authorizeManageUser({
        callerId: 'sa-1',
        callerRole: 'super_admin',
        callerCanManageEmployees: false,
        callerScopeType: null,
        callerGrantedTeamId: null,
        action: 'create_user',
        requestedRole: 'admin',
      }).allowed
    ).toBe(true);

    expect(
      authorizeManageUser({
        callerId: 'sa-1',
        callerRole: 'super_admin',
        callerCanManageEmployees: false,
        callerScopeType: null,
        callerGrantedTeamId: null,
        action: 'update_user',
        targetUserId: 'sa-1',
        targetCurrentRole: 'super_admin',
        requestedRole: 'employee',
      }).allowed
    ).toBe(false);
  });

  it('evaluates device revocation and minimum version gates accurately', () => {
    expect(
      evaluateDeviceGate({
        accountActive: false,
        deviceStatus: 'active',
        appVersion: '1.0.0',
        minSupportedVersion: '0.1.0',
      }).gateState
    ).toBe('account_inactive');

    expect(
      evaluateDeviceGate({
        accountActive: true,
        deviceStatus: 'revoked',
        appVersion: '1.0.0',
        minSupportedVersion: '0.1.0',
      }).gateState
    ).toBe('device_revoked');

    expect(
      evaluateDeviceGate({
        accountActive: true,
        deviceStatus: 'active',
        appVersion: '0.1.0',
        minSupportedVersion: '0.2.0',
      }).gateState
    ).toBe('update_required');

    expect(
      evaluateDeviceGate({
        accountActive: true,
        deviceStatus: 'active',
        appVersion: '0.2.1',
        minSupportedVersion: '0.2.0',
      }).gateState
    ).toBe('ready');
  });
});
