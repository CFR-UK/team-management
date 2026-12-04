import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { EventType } from '@wfm/shared-types';
import type { SafeStorageLike } from '../main/tokenStore.js';

export interface QueuedTimeEvent {
  local_seq: number;
  idempotency_key: string;
  event_type: EventType;
  occurred_at_client: string;
  device_id: string;
  session_id: string | null;
  metadata: Record<string, unknown>;
  synced: boolean;
  received_at_server: string | null;
}

interface PersistedQueueEnvelope {
  version: 1;
  events: QueuedTimeEvent[];
  hmac: string;
}

export class SignedOfflineQueue {
  private readonly queuePath: string;
  private readonly keyPath: string;
  private readonly safeStorage: SafeStorageLike;
  private hmacKey: Buffer | null = null;
  private events: QueuedTimeEvent[] = [];

  constructor(userDataDir: string, safeStorage: SafeStorageLike) {
    this.queuePath = join(userDataDir, 'offline-queue.json');
    this.keyPath = join(userDataDir, 'offline-queue.key.sealed');
    this.safeStorage = safeStorage;
    this.load();
  }

  private getOrCreateHmacKey(): Buffer {
    if (this.hmacKey) return this.hmacKey;
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error('OS DPAPI safeStorage unavailable; cannot protect offline queue key.');
    }
    if (existsSync(this.keyPath)) {
      const sealed = readFileSync(this.keyPath);
      const hex = this.safeStorage.decryptString(sealed);
      this.hmacKey = Buffer.from(hex, 'hex');
      return this.hmacKey;
    }
    const key = randomBytes(32);
    mkdirSync(dirname(this.keyPath), { recursive: true });
    const sealed = this.safeStorage.encryptString(key.toString('hex'));
    writeFileSync(this.keyPath, sealed);
    this.hmacKey = key;
    return key;
  }

  private signEvents(events: QueuedTimeEvent[]): string {
    const key = this.getOrCreateHmacKey();
    return createHmac('sha256', key).update(JSON.stringify(events)).digest('hex');
  }

  private load(): void {
    if (!existsSync(this.queuePath)) {
      this.events = [];
      return;
    }
    const raw = readFileSync(this.queuePath, 'utf8');
    const envelope = JSON.parse(raw) as PersistedQueueEnvelope;
    const expected = this.signEvents(envelope.events);
    const actualBuf = Buffer.from(envelope.hmac, 'hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      throw new Error('Offline queue integrity check failed (HMAC mismatch).');
    }
    this.events = envelope.events;
  }

  private persist(): void {
    mkdirSync(dirname(this.queuePath), { recursive: true });
    const envelope: PersistedQueueEnvelope = {
      version: 1,
      events: this.events,
      hmac: this.signEvents(this.events),
    };
    const tmpPath = `${this.queuePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(envelope), 'utf8');
    renameSync(tmpPath, this.queuePath);
  }

  enqueue(input: {
    idempotency_key: string;
    event_type: EventType;
    occurred_at_client: string;
    device_id: string;
    session_id: string | null;
    metadata?: Record<string, unknown>;
  }): QueuedTimeEvent {
    const nextSeq =
      this.events.length === 0 ? 1 : this.events[this.events.length - 1]!.local_seq + 1;
    const record: QueuedTimeEvent = {
      local_seq: nextSeq,
      idempotency_key: input.idempotency_key,
      event_type: input.event_type,
      occurred_at_client: input.occurred_at_client,
      device_id: input.device_id,
      session_id: input.session_id,
      metadata: input.metadata ?? {},
      synced: false,
      received_at_server: null,
    };
    this.events.push(record);
    this.persist();
    return record;
  }

  getPending(): QueuedTimeEvent[] {
    return this.events.filter((e) => !e.synced).sort((a, b) => a.local_seq - b.local_seq);
  }

  getAll(): QueuedTimeEvent[] {
    return [...this.events];
  }

  markSynced(
    receipts: Array<{
      idempotency_key: string;
      session_id: string | null;
      received_at_server: string;
    }>
  ): void {
    const byKey = new Map(receipts.map((r) => [r.idempotency_key, r]));
    let changed = false;
    for (const ev of this.events) {
      const r = byKey.get(ev.idempotency_key);
      if (r && !ev.synced) {
        ev.synced = true;
        ev.received_at_server = r.received_at_server;
        if (!ev.session_id && r.session_id) {
          ev.session_id = r.session_id;
        }
        changed = true;
      }
    }
    if (changed) {
      this.persist();
    }
  }
}
