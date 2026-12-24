import type { Packet } from '@openhoop/protocol';

export type HistoryRecord = Extract<Packet, { kind: 'record' }>;

export interface HistoryFrame {
  packet: HistoryRecord;
  raw: Uint8Array;
}

/** Live records can arrive at any moment and are never sent again, so they say nothing about a chunk. */
export function isHistoryRecord(packet: Packet): packet is HistoryRecord {
  return packet.kind === 'record' && packet.packetType === 47;
}

const KINDS = 2 ** 8;
const TIMES = 2 ** 13;

/**
 * Tells records apart. The layout is part of it because each kind of record may have a numbering of its own, and the time
 * because a band that lost power may count from the start again.
 */
export function recordKey({ recordIndex, unixS, layout }: HistoryRecord): number {
  return (recordIndex * TIMES + (unixS % TIMES)) * KINDS + layout;
}

/**
 * A bound on memory. A real band was seen to send 55 to 90 notifications per chunk, the simulated one 560 records. A chunk
 * above this could not be read by any sync: nothing is lost, but it blocks what comes after it.
 */
export const MAX_UNSTORED_RECORDS = 10_000;
/** Late copies come within a second, so only the newest stored records need to be known. */
const REMEMBERED_RECORDS = 2_000;

/**
 * Every intact history record received on this connection since the first request that is not stored yet.
 *
 * The band erases what is acknowledged, and its start and end markers can be lost, repeated or late like any other frame.
 * So they do not decide what was received: a chunk may only be acknowledged once this is empty, which takes a committed
 * write or the decision to pass a damaged part over.
 *
 * What never reaches the app cannot be in here. If the first end of a chunk overtakes its last records and they come only
 * after the acknowledgement, or never because the link drops, those records are lost.
 */
export class HistoryLedger {
  private readonly unstored = new Map<number, HistoryFrame & { request: number }>();
  /** The keys of `unstored` as the band sent them, also when a later copy fills a gap of an earlier one. */
  private order: number[] = [];
  private newest: number | null = null;
  private readonly stored = new Set<number>();
  private readonly acknowledged = new Set<string>();
  private requests = 0;
  private heard = false;
  private damageBefore = 0;
  private repeating = false;
  private overflowed = false;

  /** A chunk that is asked for again can be cut short by a late copy of an end marker. */
  get mayEndEarly(): boolean {
    return this.repeating;
  }

  get isFull(): boolean {
    return this.overflowed;
  }

  get isEmpty(): boolean {
    return this.unstored.size === 0 && !this.overflowed;
  }

  get frames(): HistoryFrame[] {
    return this.order.flatMap((key) => this.unstored.get(key) ?? []);
  }

  noteRequest(integrityErrors: number): void {
    this.repeating = this.heard || (this.requests > 0 && integrityErrors !== this.damageBefore);
    if (this.requests === 0) this.damageBefore = integrityErrors;
    this.requests += 1;
    this.newest = null;
  }

  noteAcknowledged(endToken: Uint8Array, integrityErrors: number): void {
    if (this.wasAcknowledged(endToken)) return;
    this.acknowledged.add(endToken.join());
    this.heard = false;
    this.repeating = false;
    this.damageBefore = integrityErrors;
  }

  wasAcknowledged(endToken: Uint8Array): boolean {
    return this.acknowledged.has(endToken.join());
  }

  note(packet: Packet, raw: Uint8Array): void {
    if (this.requests === 0) return;
    if (packet.kind === 'metadata') this.heard ||= packet.metaName !== 'HISTORY_COMPLETE';
    if (!isHistoryRecord(packet)) return;
    const key = recordKey(packet);
    if (this.stored.has(key)) return;
    this.heard = true;
    const known = this.unstored.get(key);
    if (known?.request === this.requests) return;
    if (known !== undefined) known.request = this.requests;
    else if (!this.add(key, { packet, raw, request: this.requests })) return;
    this.newest = key;
  }

  /** Whether these are all the records that are not stored yet, and maybe more. */
  isCoveredBy(keys: readonly number[]): boolean {
    if (this.overflowed || this.unstored.size > keys.length) return false;
    const covered = new Set(keys);
    return this.order.every((key) => covered.has(key));
  }

  /** These records are in the store, or were given up. */
  settle(keys: readonly number[]): void {
    for (const key of keys) {
      this.unstored.delete(key);
      this.stored.add(key);
    }
    this.order = this.unstored.size === 0 ? [] : this.order.filter((key) => this.unstored.has(key));
    if (this.newest !== null && !this.unstored.has(this.newest)) this.newest = null;
    for (const key of this.stored) {
      if (this.stored.size <= REMEMBERED_RECORDS) break;
      this.stored.delete(key);
    }
  }

  private add(key: number, frame: HistoryFrame & { request: number }): boolean {
    if (this.overflowed) return false;
    if (this.unstored.size >= MAX_UNSTORED_RECORDS) {
      this.overflowed = true;
      this.unstored.clear();
      this.order = [];
      return false;
    }
    this.unstored.set(key, frame);
    if (this.newest === this.order.at(-1)) this.order.push(key);
    else this.order.splice(this.newest === null ? 0 : this.order.indexOf(this.newest) + 1, 0, key);
    return true;
  }
}
