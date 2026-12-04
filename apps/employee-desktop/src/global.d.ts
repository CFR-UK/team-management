import type { DesktopBridgeApi } from '@wfm/shared-types';

declare global {
  interface Window {
    wfmApi?: DesktopBridgeApi;
  }
}

export {};
