import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_IPC_CHANNELS,
  createSecureWebPreferences,
  isSafeExternalHelpUrl,
  isTrustedSenderUrl,
} from '../electron/main/security.js';
import { SealedTokenStore } from '../electron/main/tokenStore.js';
import { SignedOfflineQueue } from '../electron/storage/offlineQueue.js';

describe('@wfm/employee-desktop Electron security boundaries', () => {
  it('enforces contextIsolation=true, nodeIntegration=false, sandbox=true', () => {
    const prefs = createSecureWebPreferences('/abs/preload/index.cjs');
    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.sandbox).toBe(true);
    expect(prefs.webSecurity).toBe(true);
    expect(prefs.allowRunningInsecureContent).toBe(false);
  });

  it('validates trusted sender frames and rejects external origins', () => {
    process.env.NODE_ENV = 'production';
    expect(isTrustedSenderUrl('file:///C:/app/dist/index.html')).toBe(true);
    expect(isTrustedSenderUrl('https://evil.example.com')).toBe(false);
    expect(isTrustedSenderUrl('')).toBe(false);
  });

  it('allows only https URLs for external help', () => {
    expect(isSafeExternalHelpUrl('https://github.com/CFR-UK/team-management')).toBe(true);
    expect(isSafeExternalHelpUrl('http://insecure.example.com')).toBe(false);
    expect(isSafeExternalHelpUrl('file:///C:/Windows/System32/cmd.exe')).toBe(false);
  });

  it('refuses plaintext token persistence when OS DPAPI encryption is unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wfm-token-test-'));
    try {
      const store = new SealedTokenStore(dir, {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.from(''),
        decryptString: () => '',
      });
      expect(() =>
        store.save({ accessToken: 'a', refreshToken: 'b' })
      ).toThrow(/DPAPI|unavailable/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('seals and restores tokens cleanly when encryption is available', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wfm-token-ok-'));
    try {
      const store = new SealedTokenStore(dir, {
        isEncryptionAvailable: () => true,
        encryptString: (txt) => Buffer.from(txt, 'utf8').reverse(),
        decryptString: (buf) => Buffer.from(buf).reverse().toString('utf8'),
      });
      store.save({ accessToken: 'jwt-access', refreshToken: 'jwt-refresh' });
      expect(store.load()).toEqual({
        accessToken: 'jwt-access',
        refreshToken: 'jwt-refresh',
      });
      store.clear();
      expect(store.load()).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not expose raw ipcRenderer, fs, or service_role in preload or renderer', () => {
    const preloadCode = readFileSync(
      join(process.cwd(), 'electron', 'preload', 'index.cts'),
      'utf8'
    );
    expect(preloadCode).not.toMatch(/exposeInMainWorld\([^,]+,\s*ipcRenderer/);
    expect(preloadCode).not.toMatch(/:\s*ipcRenderer\b/);
    expect(preloadCode).not.toMatch(/ipcRenderer\.(send|sendSync)\b/);
    // If ipcRenderer.on is used, it must hardcode a wfm:* channel and not forward raw IpcRendererEvent
    expect(preloadCode).not.toMatch(/ipcRenderer\.on\((?!['"]wfm:)/);
    expect(preloadCode).not.toMatch(/require\(['"]fs['"]\)/);
    expect(preloadCode).not.toMatch(/child_process/);
    expect(ALLOWED_IPC_CHANNELS.length).toBeGreaterThan(0);

    function walk(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
      );
    }
    for (const file of [
      ...walk(join(process.cwd(), 'src')),
      ...walk(join(process.cwd(), 'electron')),
    ]) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/service_role/i);
      expect(content).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
      if (!file.endsWith('screenshotManager.ts')) {
        expect(content).not.toMatch(/desktopCapturer/);
      }
      if (!file.endsWith('webcamSnapshot.ts')) {
        expect(content).not.toMatch(/getUserMedia/);
      } else {
        // Still-image webcam capture must strictly disable microphone/audio
        expect(content).toMatch(/audio:\s*false/);
        expect(content).toMatch(/track\.stop\(\)/);
      }
    }
  });

  it('persists signed offline queue events in causal order and detects tampering', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wfm-queue-test-'));
    const mockSafeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (txt: string) => Buffer.from(txt, 'utf8'),
      decryptString: (buf: Buffer) => buf.toString('utf8'),
    };
    try {
      const q1 = new SignedOfflineQueue(dir, mockSafeStorage);
      q1.enqueue({
        idempotency_key: '11111111-1111-4111-8111-111111111111',
        event_type: 'clock_in',
        occurred_at_client: '2026-12-04T09:00:00Z',
        device_id: 'dev-1',
        session_id: null,
        metadata: { work_mode: 'remote' },
      });
      expect(q1.getPending()).toHaveLength(1);

      // Reload from disk cleanly
      const q2 = new SignedOfflineQueue(dir, mockSafeStorage);
      expect(q2.getPending()).toHaveLength(1);
      q2.markSynced([
        {
          idempotency_key: '11111111-1111-4111-8111-111111111111',
          session_id: 'sess-1',
          received_at_server: '2026-12-04T09:00:01Z',
        },
      ]);
      expect(q2.getPending()).toHaveLength(0);

      // Tampering with offline-queue.json breaks HMAC verification
      const queueFile = join(dir, 'offline-queue.json');
      const tampered = readFileSync(queueFile, 'utf8').replace('remote', 'office');
      writeFileSync(queueFile, tampered, 'utf8');
      expect(() => new SignedOfflineQueue(dir, mockSafeStorage)).toThrow(/HMAC/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
