export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const parse = (v: string) =>
    v
      .split('-')[0]!
      .split('.')
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0);
  const [aMaj = 0, aMin = 0, aPatch = 0] = parse(a);
  const [bMaj = 0, bMin = 0, bPatch = 0] = parse(b);
  if (aMaj !== bMaj) return aMaj < bMaj ? -1 : 1;
  if (aMin !== bMin) return aMin < bMin ? -1 : 1;
  if (aPatch !== bPatch) return aPatch < bPatch ? -1 : 1;
  return 0;
}

export function evaluateDeviceGate(params: {
  accountActive: boolean;
  deviceStatus: 'active' | 'revoked';
  appVersion: string;
  minSupportedVersion: string;
}): {
  gateState: 'ready' | 'account_inactive' | 'device_revoked' | 'update_required';
  updateRequired: boolean;
} {
  if (!params.accountActive) {
    return { gateState: 'account_inactive', updateRequired: false };
  }
  if (params.deviceStatus === 'revoked') {
    return { gateState: 'device_revoked', updateRequired: false };
  }
  const updateRequired = compareSemver(params.appVersion, params.minSupportedVersion) < 0;
  if (updateRequired) {
    return { gateState: 'update_required', updateRequired: true };
  }
  return { gateState: 'ready', updateRequired: false };
}
