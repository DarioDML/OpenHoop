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

export type RecordKey = `${number}:${number}:${number}`;

/**
 * Tells records apart. The layout is part of it because each kind of record may have a numbering of its own, and the time
 * because a band that lost power may count from the start again. All of it together does not fit in a number.
 */
export function recordKey({ recordIndex, unixS, layout }: HistoryRecord): RecordKey {
  return `${recordIndex}:${unixS}:${layout}`;
}

function indexOf(key: RecordKey): number {
  return Number.parseInt(key, 10);
}

/**
 * A bound on memory. A sync stores what it reads long before this, so only a band that keeps sending while nobody reads
 * gets here. Nothing is acknowledged on that connection any more, and the next one starts afresh.
 */
export const MAX_UNSTORED_RECORDS = 50_000;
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
 *
 * Damage only tells that something came, not what. So a damaged record is also lost if the band sends its chunk again
 * without it, from start to end and undamaged, or if an earlier sync stored the chunk without it, unnoticed, and the band
 * did not get the acknowledgement.
 *
 * The list ends with the connection, because the band sends the whole chunk again on the next one. A record is lost if that
 * copy lacks it unnoticed.
 */
export class HistoryLedger {
  private readonly unstored = new Map<RecordKey, HistoryFrame & { request: number }>();
  /** The keys of `unstored` as the band sent them, also when a later copy fills a gap of an earlier one. */
  private order: RecordKey[] = [];
  private newest: RecordKey | null = null;
  private readonly stored = new Set<RecordKey>();
  private readonly acknowledged = new Set<string>();
  private requests = 0;
  private heard = false;
  private damageBefore = 0;
  private repeating = false;
  private overflowed = false;
  private damaged = false;
  private ahead = 0;
  private count = 0;
  private storedTo: number | null = null;
  private erasedTo: number | null = null;

  /** How often a record came that this request had not brought yet. */
  get arrivals(): number {
    return this.count;
  }

  /** An earlier request brought damage since the last acknowledgement, so records can exist that are not in this list. */
  get mayLackRecords(): boolean {
    return this.damaged;
  }

  /** The most records of the pending chunk that were stored before its end was seen. */
  get storedAhead(): number {
    return this.ahead;
  }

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
    this.damaged = this.requests > 0 && integrityErrors !== this.damageBefore;
    this.repeating = this.heard || this.damaged;
    if (this.requests === 0) this.damageBefore = integrityErrors;
    this.requests += 1;
    this.newest = null;
  }

  noteAcknowledged(endToken: Uint8Array, integrityErrors: number): void {
    if (this.wasAcknowledged(endToken)) return;
    this.acknowledged.add(endToken.join());
    this.heard = false;
    this.repeating = false;
    this.damaged = false;
    this.ahead = 0;
    this.erasedTo = this.storedTo;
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
    this.count += 1;
  }

  /** A long chunk is stored in parts. Their keys are not remembered, only how many there were, which bounds the memory. */
  noteStoredAhead(count: number): void {
    this.ahead = Math.max(this.ahead, count);
  }

  /** Whether a copy with these records, after a number that were stored ahead, holds all that is not stored yet, and maybe more. */
  isCoveredBy(keys: readonly RecordKey[], storedAhead = 0): boolean {
    if (this.overflowed || this.unstored.size > keys.length || storedAhead + keys.length < this.ahead) return false;
    const covered = new Set(keys);
    return this.order.every((key) => covered.has(key));
  }

  /**
   * What a copy with these records lacks, if that belongs to chunks that were erased before it came. No copy will bring
   * those records again. They are the ones numbered below the newest erased record, or that fill the numbers from there to
   * the first record of this copy.
   */
  straysBefore(keys: readonly RecordKey[]): HistoryFrame[] {
    const { erasedTo } = this;
    const first = keys.reduce((least, key) => Math.min(least, indexOf(key)), Number.POSITIVE_INFINITY);
    if (keys.length === 0 || erasedTo === null || first <= erasedTo) return [];
    const received = new Set(keys);
    const lacking = this.frames.filter(({ packet }) => !received.has(recordKey(packet)));
    const later = new Set(lacking.flatMap(({ packet }) => (packet.recordIndex > erasedTo ? [packet.recordIndex] : [])));
    const fillsTheGap = later.size === first - erasedTo - 1 && [...later].every((index) => index < first);
    return later.size === 0 || fillsTheGap ? lacking : [];
  }

  /** These records are in the store, or were given up. */
  settle(keys: readonly RecordKey[]): void {
    if (keys.length > 0) this.storedTo = keys.reduce((most, key) => Math.max(most, indexOf(key)), 0);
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

  private add(key: RecordKey, frame: HistoryFrame & { request: number }): boolean {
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
