import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface PersistedSessionTokens {
  accessToken: string;
  refreshToken: string;
}

export class SealedTokenStore {
  private readonly filePath: string;
  private readonly safeStorage: SafeStorageLike;

  constructor(userDataDir: string, safeStorage: SafeStorageLike) {
    this.filePath = join(userDataDir, 'auth-session.sealed');
    this.safeStorage = safeStorage;
  }

  save(tokens: PersistedSessionTokens): void {
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error('OS credential encryption (DPAPI) is unavailable; refusing plaintext storage.');
    }
    mkdirSync(dirname(this.filePath), { recursive: true });
    const encrypted = this.safeStorage.encryptString(JSON.stringify(tokens));
    writeFileSync(this.filePath, encrypted);
  }

  load(): PersistedSessionTokens | null {
    if (!existsSync(this.filePath)) return null;
    if (!this.safeStorage.isEncryptionAvailable()) return null;
    const raw = readFileSync(this.filePath);
    const json = this.safeStorage.decryptString(raw);
    return JSON.parse(json) as PersistedSessionTokens;
  }

  clear(): void {
    if (existsSync(this.filePath)) {
      unlinkSync(this.filePath);
    }
  }
}
