import { Command, decodeValidatedFrame, isDataLockFirmware } from '@openhoop/protocol';
import type { DataRange, Packet } from '@openhoop/protocol';
import { MAX_CLOCK_OFFSET_S, UNDATED_BEFORE_S, isBelievable } from './clockDrift';
import { historyEmptied, loadClockRestart, noteHistoryEmptied, restartedTime, saveClockRestart } from './clockRestart';
import type { ClockRestart } from './clockRestart';
import { isHistoryRecord, recordKey } from './historyLedger';
import type { HistoryFrame, RecordKey } from './historyLedger';
import { forgetDamagedPart, noteDamagedPart, noteSkippedHistory } from './damagedHistory';
import { recordKeysOf } from './lockProbe';
import type { HeldChunk, HeldFrame } from './lockProbe';
import { RecordGaps, saveMissingRecords } from './recordGaps';
import { ChunkBuilder } from './store/chunkCodec';
import type { ChunkCompressor } from './store/chunkCodec';
import { consoleRowFromPacket, eventRowFromPacket, packEventFromPacket, sampleFromPacket } from './mapping';
import type { Session } from './session';
import { isLiveSignal } from './rawStreams';
import { emptySignals, mergeSignals, signalRangeOf, signalsFromPacket } from './signals';
import type { SignalRows } from './signals';
import { CommandFailedError, DisconnectedError, LINK_QUIET_MAX_MS, LINK_QUIET_MS } from './session';
import { bindStore } from './store/store';
import type { ConsoleRow, EventRow, PackEventRow, SampleRow, SqlDriver, Store, SyncStateRow } from './store/types';

export { MAX_CLOCK_OFFSET_S };
export const MAX_DAMAGED_ATTEMPTS = 3;
export const MAX_HISTORY_REREQUESTS = 20;

export interface SyncProgress {
  chunks: number;
  frames: number;
  samples: number;
  discardedBeforeOwner: number;
  unknownFrames: number;
  newestSampleT: number | null;
}

export type SyncStop = 'complete' | 'disconnect' | 'abort' | 'idle' | 'locked' | 'clock' | 'corrupt' | 'pending';

// The band answers every request with only the HISTORY_END of a chunk it still holds; after this many, stop asking.
export const MAX_LONE_HISTORY_ENDS = 3;

/** A real band was seen to send 55 to 90 notifications per chunk, the simulated one 560 records. A longer chunk is stored in parts of this size. */
export const RECORDS_PER_WRITE = 10_000;

// A chunk can hold only events for a while, so in the middle of one they put off giving up, but not for ever.
const CHATTER_PATIENCE = 8;

// A band that still counts the lock probe's transfer as active ends it on the next request and sends nothing.
// It answers within a second, so a short wait and one more request get the history.
export const RELEASED_FIRST_FRAME_WAIT_MS = 5_000;

export interface SyncResult {
  chunks: number;
  frames: number;
  samples: number;
  discardedBeforeOwner: number;
  unknownFrames: number;
  stoppedBy: SyncStop;
  /** The band sent nothing and said its lock state is not set up or timed out. */
  lockUninitialized: boolean;
  signalRange: { from: number; to: number } | null;
  /** Set when the sync broke off and the band events of the unfinished chunk could not be stored. */
  storeError?: Error;
}

export interface SyncOptions {
  deviceId: number;
  onProgress?: (progress: SyncProgress) => void;
  signal?: AbortSignal;
  idleTimeoutMs?: number;
  clockPolicy?: 'strict' | 'store-all';
  heldChunk?: HeldChunk | null;
  /** Called once the held chunk is in the store; until then the caller has the only copy the band will give on this link. */
  onHeldStored?: () => void;
  released?: boolean;
  /** Compresses and hashes each chunk off the JavaScript thread; without it the chunk is encoded in JavaScript. */
  compressChunk?: ChunkCompressor;
}

export function lockAfterSync<T extends string>(current: T, result: Pick<SyncResult, 'stoppedBy' | 'chunks'> & Partial<Pick<SyncResult, 'lockUninitialized'>>): T | 'open' | 'locked' | 'no-data' {
  if (result.stoppedBy === 'locked') return 'locked';
  if (result.lockUninitialized === true) return 'no-data';
  return result.chunks > 0 ? 'open' : current;
}

function widen(a: { from: number; to: number } | null, b: { from: number; to: number } | null): { from: number; to: number } | null {
  if (a === null) return b;
  if (b === null) return a;
  return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

export class OwnerSinceRequiredError extends Error {
  constructor(readonly deviceId: number) {
    super(`device ${deviceId} has no owner-since date; refusing to read history that may belong to a previous owner`);
    this.name = 'OwnerSinceRequiredError';
  }
}

type SyncEvent =
  | { type: 'frame'; packet: Packet; raw: Uint8Array; integrity: number }
  | { type: 'disconnect' }
  | { type: 'abort' }
  | { type: 'idle' }
  | { type: 'failed'; error: CommandFailedError };

class EventQueue {
  private readonly priority: SyncEvent[] = [];
  private priorityHead = 0;
  private readonly items: SyncEvent[] = [];
  private itemsHead = 0;
  private waiter: ((event: SyncEvent) => void) | null = null;
  private readonly cleanups: (() => void)[] = [];

  constructor(
    private readonly session: Session,
    signal: AbortSignal | undefined,
  ) {
    this.cleanups.push(
      session.onPacket((packet, raw) => {
        if (packet.kind === 'commandResponse' || packet.kind === 'realtimeHr' || isLiveSignal(packet)) return;
        this.push({ type: 'frame', packet, raw, integrity: session.integrityErrors });
      }),
      session.onDisconnect(() => this.push({ type: 'disconnect' })),
    );
    if (signal !== undefined) {
      const onAbort = (): void => this.push({ type: 'abort' });
      signal.addEventListener('abort', onAbort);
      this.cleanups.push(() => signal.removeEventListener('abort', onAbort));
      if (signal.aborted) this.push({ type: 'abort' });
    }
  }

  push(event: SyncEvent): void {
    const waiter = this.waiter;
    if (waiter !== null) {
      this.waiter = null;
      waiter(event);
    } else if (event.type === 'disconnect' || event.type === 'abort') {
      this.priority.push(event);
    } else {
      this.items.push(event);
    }
  }

  next(timeoutMs: number): Promise<SyncEvent> {
    if (this.priorityHead < this.priority.length) {
      const queued = this.priority[this.priorityHead++] as SyncEvent;
      if (this.priorityHead === this.priority.length) {
        this.priority.length = 0;
        this.priorityHead = 0;
      }
      return Promise.resolve(queued);
    }
    if (this.itemsHead < this.items.length) {
      const queued = this.items[this.itemsHead++] as SyncEvent;
      if (this.itemsHead === this.items.length) {
        this.items.length = 0;
        this.itemsHead = 0;
      } else if (this.itemsHead > 1024 && this.itemsHead * 2 >= this.items.length) {
        this.items.splice(0, this.itemsHead);
        this.itemsHead = 0;
      }
      return Promise.resolve(queued);
    }
    if (timeoutMs <= 0) return Promise.resolve({ type: 'idle' });
    return new Promise<SyncEvent>((resolve) => {
      const cancel = this.session.clock.schedule(timeoutMs, () => {
        if (this.waiter !== deliver) return;
        this.waiter = null;
        resolve({ type: 'idle' });
      });
      const deliver = (event: SyncEvent): void => {
        cancel();
        resolve(event);
      };
      this.waiter = deliver;
    });
  }

  /** The frames that arrived but were not handled yet. */
  rest(): HeldFrame[] {
    const left = this.items.splice(0).slice(this.itemsHead);
    this.itemsHead = 0;
    return left.flatMap((event) => (event.type === 'frame' ? [{ packet: event.packet, raw: event.raw }] : []));
  }

  close(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.waiter = null;
  }
}

/** The part of a long chunk that was stored before its end was seen. */
interface StoredAhead {
  records: number;
  /** What the newest of these parts held. A late copy comes soon, so it repeats a record of that part or of its own. */
  keys: ReadonlySet<RecordKey>;
  discarded: number;
  missing: number;
  newestT: number | null;
  datedT: number | null;
  gaps: RecordGaps;
}

interface ChunkTally {
  ahead: StoredAhead | null;
  chunk: ChunkBuilder;
  samples: SampleRow[];
  events: EventRow[];
  packEvents: PackEventRow[];
  console: ConsoleRow[];
  signals: SignalRows;
  unknownFrames: number;
  discarded: number;
  content: number;
  recordKeys: RecordKey[];
  /** Newest record with a real date, so that records from after a clock restart are only placed later than it. */
  datedT: number | null;
  gaps: RecordGaps;
  /** Set when the chunk holds records whose time was corrected. */
  restartOffsetS: number | null;
  spontaneous: { packet: Packet; raw: Uint8Array }[];
}

interface FrameRules {
  deviceId: number;
  /** Null stores everything, whatever the band dates it. */
  ownerFloor: number | null;
  /** An earlier sync under this owner date read the band to its end, so no record of a previous owner is left on it. */
  emptied: boolean;
  restart: ClockRestart | null;
  /** Counted up to the last chunk that was taken in, so that a chunk asked for again counts its gaps once. */
  gaps: RecordGaps;
  nowS: () => number;
}

function emptyTally(rules: Pick<FrameRules, 'restart' | 'gaps'>, ahead: StoredAhead | null = null): ChunkTally {
  return {
    ahead,
    chunk: new ChunkBuilder(),
    samples: [],
    events: [],
    packEvents: [],
    console: [],
    signals: emptySignals(),
    unknownFrames: 0,
    discarded: 0,
    content: 0,
    recordKeys: [],
    datedT: ahead === null ? (rules.restart?.datedT ?? null) : ahead.datedT,
    gaps: (ahead ?? rules).gaps.next(),
    restartOffsetS: null,
    spontaneous: [],
  };
}

function isChunkMarker(packet: Packet): boolean {
  return packet.kind === 'metadata' && (packet.metaName === 'HISTORY_START' || packet.metaName === 'HISTORY_END');
}

function isMeta(packet: Packet, name: string): packet is Extract<Packet, { kind: 'metadata' }> {
  return packet.kind === 'metadata' && packet.metaName === name;
}

function addFrame(tally: ChunkTally, rules: FrameRules, packet: Packet, raw: Uint8Array): void {
  const before = tally.chunk.frames.length;
  if (packet.kind === 'record') tally.gaps.add(packet);
  if (isHistoryRecord(packet)) tally.recordKeys.push(recordKey(packet));
  addFrameKind(tally, rules, packet, raw);
  if (tally.chunk.frames.length === before) return;
  if (!isChunkMarker(packet)) tally.content += 1;
  if (mayBeSpontaneous(packet)) tally.spontaneous.push({ packet, raw });
}

function mayBeSpontaneous(packet: Packet): boolean {
  return packet.kind === 'event' || packet.kind === 'packEvent' || packet.kind === 'console';
}

function carryOver(damaged: ChunkTally, rules: FrameRules): ChunkTally {
  const next = emptyTally(rules);
  for (const { packet, raw } of damaged.spontaneous) addFrame(next, rules, packet, raw);
  return next;
}

/** The same copy, open for more frames after it was encoded. */
function reopened(copy: ChunkTally, rules: FrameRules): ChunkTally {
  const out = emptyTally(rules, copy.ahead);
  for (const raw of copy.chunk.frames) addFrame(out, rules, decodeValidatedFrame(raw), raw);
  out.discarded = copy.discarded;
  return out;
}

/** Whether the store has the event or console line that is the only content of this tally. */
async function hasRowOf({ events, packEvents, console: lines }: ChunkTally, driver: SqlDriver): Promise<boolean> {
  for (const [table, rows] of [['events', events], ['battery_pack_events', packEvents]] as const) {
    for (const { deviceId, t, event, payloadHex } of rows) {
      return (await driver.all(`SELECT id FROM ${table} WHERE device_id = ? AND t = ? AND event = ? AND payload_hex = ?`, [deviceId, t, event, payloadHex])).length > 0;
    }
  }
  for (const { deviceId, t, sequence } of lines) {
    return (await driver.all('SELECT id FROM console_log WHERE device_id = ? AND t = ? AND sequence = ?', [deviceId, t, sequence])).length > 0;
  }
  return true;
}

/** A damaged copy, with the records it lacks taken from earlier copies of the same chunk and put back where the band sent them. */
function completedFrom(earlier: readonly HistoryFrame[], copy: ChunkTally, rules: FrameRules): ChunkTally {
  const received = new Set(copy.recordKeys);
  const lackingBefore = new Map<RecordKey, HeldFrame[]>();
  let lacking: HeldFrame[] = [];
  for (const frame of earlier) {
    const key = recordKey(frame.packet);
    if (!received.has(key)) lacking.push(frame);
    else if (lacking.length > 0) {
      lackingBefore.set(key, lacking);
      lacking = [];
    }
  }
  if (lacking.length === 0 && lackingBefore.size === 0) return copy;
  const out = emptyTally(rules, copy.ahead);
  const add = (frames: readonly HeldFrame[]): void => {
    for (const { packet, raw } of frames) addFrame(out, rules, packet, raw);
  };
  for (const raw of copy.chunk.frames) {
    const packet = decodeValidatedFrame(raw);
    if (isHistoryRecord(packet)) {
      const key = recordKey(packet);
      add(lackingBefore.get(key) ?? []);
      lackingBefore.delete(key);
    }
    addFrame(out, rules, packet, raw);
  }
  // Also what stood before a record that is not stored, such as one from before the owner date.
  for (const frames of lackingBefore.values()) add(frames);
  add(lacking);
  out.discarded += copy.discarded;
  return out;
}

/** The time to store a frame under, 'raw' to keep its bytes without a reading, or null to discard it. */
function timeOf(tally: ChunkTally, rules: FrameRules, unixS: number): number | 'raw' | null {
  const { ownerFloor, restart, emptied } = rules;
  if (ownerFloor === null) return unixS;
  const nowS = rules.nowS();
  if (restart !== null && unixS < UNDATED_BEFORE_S) {
    const t = emptied ? restartedTime(restart, unixS, tally.datedT, ownerFloor, nowS) : null;
    if (t !== null) tally.restartOffsetS = restart.offsetS;
    return t;
  }
  if (unixS < ownerFloor) return null;
  // Nobody knows when a record from the future was made, so it may be a previous owner's until the band was read to its end.
  if (!isBelievable(unixS, nowS)) return emptied ? 'raw' : null;
  return unixS;
}

function addFrameKind(tally: ChunkTally, rules: FrameRules, received: Packet, raw: Uint8Array): void {
  const { deviceId } = rules;
  let packet = received;
  if (packet.kind === 'record' || packet.kind === 'event' || packet.kind === 'packEvent' || packet.kind === 'console') {
    const t = timeOf(tally, rules, packet.unixS);
    if (t === null) {
      if (packet.kind === 'record') tally.discarded += 1;
      return;
    }
    if (t === 'raw') {
      tally.chunk.addOwned(raw);
      return;
    }
    if (rules.ownerFloor !== null && isHistoryRecord(packet) && t === packet.unixS && (tally.datedT === null || t > tally.datedT)) tally.datedT = t;
    if (t !== packet.unixS) packet = { ...packet, unixS: t };
  }
  switch (packet.kind) {
    case 'record': {
      tally.chunk.addOwned(raw);
      const recordType = packet.record.type;
      if (recordType === 'unknown') {
        tally.unknownFrames += 1;
      } else if (recordType === 'biometric') {
        const sample = sampleFromPacket(deviceId, packet);
        if (sample !== null) {
          sample.source = 'history';
          tally.samples.push(sample);
        }
      } else {
        mergeSignals(tally.signals, signalsFromPacket(deviceId, packet));
      }
      return;
    }
    case 'event':
      tally.chunk.addOwned(raw);
      tally.events.push(eventRowFromPacket(deviceId, packet));
      return;
    case 'packEvent': {
      tally.chunk.addOwned(raw);
      const row = packEventFromPacket(deviceId, packet);
      if (row !== null) tally.packEvents.push(row);
      return;
    }
    case 'console':
      tally.chunk.addOwned(raw);
      tally.console.push(consoleRowFromPacket(deviceId, packet));
      return;
    case 'unknown':
      tally.chunk.addOwned(raw);
      tally.unknownFrames += 1;
      return;
    default:
      tally.chunk.addOwned(raw);
  }
}

function newest(current: number | null, samples: readonly Pick<SampleRow, 't'>[]): number | null {
  let out = current;
  for (const s of samples) if (out === null || s.t > out) out = s.t;
  return out;
}

export function clockTrusted(offsetS: number | null): boolean {
  return offsetS !== null && Math.abs(offsetS) <= MAX_CLOCK_OFFSET_S;
}

export async function syncHistory(session: Session, store: Store, opts: SyncOptions): Promise<SyncResult> {
  const { deviceId } = opts;
  const idleTimeoutMs = opts.idleTimeoutMs ?? 15_000;
  const clockPolicy = opts.clockPolicy ?? 'strict';
  const device = await store.getDevice(deviceId);
  if (device === null) throw new Error(`device ${deviceId} is not in the store`);
  if (device.ownerSince === null) throw new OwnerSinceRequiredError(deviceId);
  const ownerFloor = clockPolicy === 'strict' ? device.ownerSince : null;

  const totals: SyncResult = {
    chunks: 0,
    frames: 0,
    samples: 0,
    discardedBeforeOwner: 0,
    unknownFrames: 0,
    stoppedBy: 'complete',
    lockUninitialized: false,
    signalRange: null,
  };
  const finish = (stoppedBy: SyncStop): SyncResult => ({ ...totals, stoppedBy });

  // A band clock that restarted near zero dates every new record before ownerSince; filtering on it would destroy them.
  if (clockPolicy === 'strict' && !clockTrusted(session.clockOffsetS())) return finish('clock');
  if (opts.signal?.aborted === true) return finish('abort');

  const previous = await store.getSyncState(deviceId);
  let lastEndToken = previous?.lastEndToken ?? null;
  const { history } = session;
  const nowS = (): number => Math.floor(session.clock.now() / 1000);
  const newestStored = previous?.newestSampleT ?? null;
  let newestSampleT = newestStored !== null && ownerFloor !== null && !isBelievable(newestStored, nowS()) ? null : newestStored;
  const rules: FrameRules = {
    deviceId,
    ownerFloor,
    emptied: await historyEmptied(store, deviceId, device.ownerSince),
    restart: await loadClockRestart(store, deviceId),
    gaps: new RecordGaps(),
    nowS,
  };
  const { ownerSince } = device;
  let missing: number | null = null;
  let range: DataRange | null = null;

  const progress = (): void =>
    opts.onProgress?.({
      chunks: totals.chunks,
      frames: totals.frames,
      samples: totals.samples,
      discardedBeforeOwner: totals.discardedBeforeOwner,
      unknownFrames: totals.unknownFrames,
      newestSampleT,
    });

  const syncState = (endToken: Uint8Array | null): SyncStateRow => ({
    deviceId,
    lastEndToken: endToken ?? lastEndToken,
    lastSyncAt: Math.floor(session.clock.now() / 1000),
    newestSampleT,
    readPage: range?.readPage ?? previous?.readPage ?? null,
    writePage: range?.writePage ?? previous?.writePage ?? null,
    trimPage: range?.trimPage ?? previous?.trimPage ?? null,
    totalPages: range?.totalPages ?? previous?.totalPages ?? null,
  });

  const countMissing = async (tally: ChunkTally): Promise<void> => {
    rules.gaps = tally.gaps;
    const more = tally.gaps.missing + (tally.ahead?.missing ?? 0);
    if (missing !== null && more === 0) return;
    missing = (missing ?? 0) + more;
    await saveMissingRecords(store, deviceId, missing);
  };

  const commit = async (tally: ChunkTally, endToken: Uint8Array | null, alsoStore?: (inner: Store) => Promise<void>): Promise<void> => {
    totals.discardedBeforeOwner += tally.discarded + (tally.ahead?.discarded ?? 0);
    await countMissing(tally);
    if (tally.content === 0 && tally.ahead === null) return history.settle(tally.recordKeys);
    const aheadT = tally.ahead?.newestT ?? null;
    const candidateNewest = newest(newest(newestSampleT, tally.samples), aheadT === null ? [] : [{ t: aheadT }]);
    const state = syncState(endToken);
    state.newestSampleT = candidateNewest;
    const chunk = {
      deviceId,
      endToken,
      frames: tally.chunk.frames,
      encoded: await tally.chunk.encodeWith(opts.compressChunk),
      clockOffsetS: session.clockOffsetS(),
      restartOffsetS: tally.restartOffsetS,
      receivedAt: nowS(),
    };
    const extras = {
      events: tally.events,
      packEvents: tally.packEvents,
      console: tally.console,
      signals: tally.signals,
      unknownFrames: tally.unknownFrames,
      syncState: state,
    };
    const { restart } = rules;
    const next = restart === null || restart.datedT === tally.datedT ? restart : { ...restart, datedT: tally.datedT };
    if (next === restart && alsoStore === undefined) await store.commitChunk(chunk, tally.samples, extras);
    else {
      await store.driver.transaction(async (tx) => {
        const inner = bindStore(tx);
        await inner.commitChunk(chunk, tally.samples, extras);
        if (next !== restart) await saveClockRestart(inner, deviceId, next);
        await alsoStore?.(inner);
      });
      rules.restart = next;
    }
    history.settle(tally.recordKeys);
    newestSampleT = candidateNewest;
    if (endToken !== null) lastEndToken = endToken;
    totals.frames += tally.chunk.frames.length;
    totals.samples += tally.samples.length;
    totals.unknownFrames += tally.unknownFrames;
    totals.signalRange = widen(totals.signalRange, signalRangeOf(tally.signals));
  };

  /** Stores the intact records of a chunk that stays damaged. Damage among a previous owner's records is no gap in this history. */
  const commitSkipped = async (tally: ChunkTally, endToken: Uint8Array | null): Promise<void> => {
    if (tally.content > 0) await commit(tally, endToken, (inner) => noteSkippedHistory(inner, deviceId, nowS()));
    else {
      await commit(tally, endToken);
      await store.driver.transaction(async (tx) => {
        const inner = bindStore(tx);
        if (endToken !== null) await inner.setSyncState(syncState(endToken));
        if (tally.discarded === 0) await noteSkippedHistory(inner, deviceId, nowS());
      });
      if (endToken !== null) lastEndToken = endToken;
    }
    await forgetDamagedPart(store, deviceId);
  };

  let tally = emptyTally(rules);
  /** Stores frames apart from their chunk. The sync state stays, so the next sync asks for the same chunk. */
  const storeApart = async (loose: ChunkTally): Promise<void> => {
    if (loose.content === 0) return;
    const { samples, events, packEvents, console, signals, unknownFrames } = loose;
    const unchanged = (await store.getSyncState(deviceId)) ?? { deviceId, lastEndToken: null, lastSyncAt: null, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
    await store.commitChunk(
      { deviceId, endToken: null, frames: loose.chunk.frames, encoded: await loose.chunk.encodeWith(opts.compressChunk), clockOffsetS: session.clockOffsetS(), restartOffsetS: loose.restartOffsetS, receivedAt: nowS() },
      samples,
      { events, packEvents, console, signals, unknownFrames, syncState: unchanged },
    );
  };
  const storeRecords = async (frames: readonly HistoryFrame[]): Promise<void> => {
    const loose = emptyTally(rules);
    for (const { packet, raw } of frames) addFrame(loose, rules, packet, raw);
    await storeApart(loose);
    history.settle(loose.recordKeys);
  };
  /** Bounds the memory that a long chunk takes. Its end still decides whether it may be acknowledged. */
  const storeAhead = async (): Promise<void> => {
    await storeApart(tally);
    history.settle(tally.recordKeys);
    const { ahead, samples, signals, datedT, gaps } = tally;
    const keys = new Set(tally.recordKeys);
    const repeated = ahead === null ? 0 : [...keys].filter((key) => ahead.keys.has(key)).length;
    const records = (ahead?.records ?? 0) + keys.size - repeated;
    history.noteStoredAhead(records);
    totals.frames += tally.chunk.frames.length;
    totals.samples += samples.length;
    totals.unknownFrames += tally.unknownFrames;
    totals.signalRange = widen(totals.signalRange, signalRangeOf(signals));
    tally = emptyTally(rules, {
      records,
      keys,
      discarded: (ahead?.discarded ?? 0) + tally.discarded,
      missing: (ahead?.missing ?? 0) + gaps.missing,
      newestT: newest(ahead?.newestT ?? null, samples),
      datedT,
      gaps,
    });
  };
  /** Stores what the band may not send again. */
  const keepEvents = async (unhandled: readonly HeldFrame[]): Promise<void> => {
    for (const { packet, raw } of unhandled) addFrame(tally, rules, packet, raw);
    const loose = emptyTally(rules);
    for (const { packet, raw } of tally.spontaneous) {
      const alone = emptyTally(rules);
      addFrame(alone, rules, packet, raw);
      if (!(await hasRowOf(alone, store.driver))) addFrame(loose, rules, packet, raw);
    }
    await storeApart(loose);
  };
  /** The caller still gets the reason the sync broke off, because it goes on with what was stored before. */
  const breakOffWith = async (unhandled: readonly HeldFrame[], stoppedBy: SyncStop): Promise<SyncResult> => {
    try {
      await keepEvents(unhandled);
    } catch (error) {
      totals.storeError = error instanceof Error ? error : new Error(String(error));
    }
    return finish(stoppedBy);
  };

  // History that comes before our own request belongs to an earlier transfer, but an event is not sent again.
  const early: HeldFrame[] = [];
  const stopEarly = session.onPacket((packet, raw) => {
    if (mayBeSpontaneous(packet)) early.push({ packet, raw });
  });
  try {
    range = await session.dataRange();
  } catch (error) {
    if (error instanceof DisconnectedError) return breakOffWith(early, 'disconnect');
    if (!(error instanceof CommandFailedError)) throw error;
  } finally {
    stopEarly();
  }
  // An answer without any history proves nothing when the band said it still holds some.
  const complete = async (nothingLeft: boolean): Promise<SyncResult> => {
    if (nothingLeft && (range?.pagesBehind === 0 || totals.chunks > 0)) await noteHistoryEmptied(store, deviceId, ownerSince);
    if (nothingLeft && missing === null) await saveMissingRecords(store, deviceId, 0);
    return finish('complete');
  };
  if (range?.pagesBehind === 0) {
    await breakOffWith(early, 'complete');
    return complete(true);
  }
  for (const { packet, raw } of early) addFrame(tally, rules, packet, raw);

  const queue = new EventQueue(session, opts.signal);
  let requested = false;
  const abortTransfer = async (): Promise<void> => {
    if (!requested || !session.isConnected) return;
    requested = false;
    try {
      await session.post(Command.ABORT_HISTORICAL_TRANSMITS, Uint8Array.of(0));
    } catch (error) {
      if (!(error instanceof DisconnectedError)) throw error;
    }
  };
  const request = (): void => {
    requested = true;
    void session.send(Command.SEND_HISTORICAL_DATA, Uint8Array.of(0)).then(
      () => undefined,
      (error: unknown) => {
        if (error instanceof CommandFailedError) queue.push({ type: 'failed', error });
      },
    );
  };
  const drainUntilQuiet = async (): Promise<'quiet' | 'disconnect' | 'abort'> => {
    const until = session.clock.now() + LINK_QUIET_MAX_MS;
    for (;;) {
      const left = until - session.clock.now();
      if (left <= 0) return 'quiet';
      const event = await queue.next(Math.min(LINK_QUIET_MS, left));
      if (event.type === 'disconnect' || event.type === 'abort') return event.type;
      if (event.type === 'idle') return 'quiet';
      if (event.type === 'frame' && mayBeSpontaneous(event.packet)) addFrame(tally, rules, event.packet, event.raw);
    }
  };

  const breakOff = (stoppedBy: SyncStop): Promise<SyncResult> => breakOffWith(queue.rest(), stoppedBy);

  let held = opts.heldChunk ?? null;
  const released = opts.released === true || held !== null;
  let askAgain = released;
  try {
    let reRequests = 0;
    let damagedAttempts = 0;
    let forgotDamage = false;
    /** The chunk that came with its start but damaged. One of which only the start was missed is never passed over. */
    let damagedToken: Uint8Array | null = null;
    let loneEnds = 0;
    let reacknowledged = false;
    // This copy of the chunk. It runs from a request on a quiet link, or from an acknowledgement, because markers can be lost, repeated or late.
    let started = false;
    let headMissed = false;
    let integrityBefore = 0;
    /** An end that was not trusted yet, because the rest of the chunk may still be on its way. */
    let earlyEnd: Extract<SyncEvent, { type: 'frame' }> | null = null;
    let sawFrame = false;
    let sawHistory = false;
    // Events the band sends on its own must not put off giving up on history that never comes.
    let waitingSince = session.clock.now();
    let arrivals = 0;

    const beginCopy = (): void => {
      waitingSince = session.clock.now();
      headMissed = false;
      earlyEnd = null;
      integrityBefore = session.integrityErrors;
    };

    const restart = async (): Promise<SyncStop | null> => {
      await abortTransfer();
      // Events and console lines may be spontaneous rather than history, so a re-request might not bring them back.
      tally = carryOver(tally, rules);
      if (reRequests >= MAX_HISTORY_REREQUESTS) return 'corrupt';
      reRequests += 1;
      const drained = await drainUntilQuiet();
      if (drained !== 'quiet') return drained;
      started = false;
      beginCopy();
      request();
      return null;
    };

    /** False when the link is gone. */
    const acknowledge = async (endToken: Uint8Array): Promise<boolean> => {
      try {
        await session.acknowledgeHistory(endToken);
        return true;
      } catch (error) {
        if (error instanceof DisconnectedError) return false;
        throw error;
      }
    };

    /** The band still has what could not be stored, so it must not go on sending. */
    const orAbort = async (write: () => Promise<void>): Promise<void> => {
      try {
        await write();
      } catch (error) {
        await abortTransfer();
        throw error;
      }
    };

    beginCopy();
    request();
    let onlyChatter = false;
    let midChunk = false;
    for (;;) {
      if (!onlyChatter) waitingSince = session.clock.now();
      onlyChatter = false;
      const patienceMs = earlyEnd !== null ? LINK_QUIET_MS : askAgain && !sawHistory ? Math.min(idleTimeoutMs, RELEASED_FIRST_FRAME_WAIT_MS) : idleTimeoutMs;
      const longestMs = earlyEnd !== null ? LINK_QUIET_MAX_MS : (midChunk ? CHATTER_PATIENCE : 1) * patienceMs;
      let event: SyncEvent = await queue.next(Math.min(patienceMs, waitingSince + longestMs - session.clock.now()));
      if (event.type === 'disconnect') return breakOff('disconnect');
      if (event.type === 'abort') {
        await abortTransfer();
        return breakOff('abort');
      }
      if (event.type === 'failed') {
        if (sawFrame) continue;
        await abortTransfer();
        throw event.error;
      }
      const linkIsQuiet = event.type === 'idle';
      const waitedForRest = earlyEnd !== null;
      if (event.type === 'idle') {
        // The end of the chunk can be hidden behind a frame whose own end never came.
        if (started && session.skipCutFrames()) continue;
        if (earlyEnd === null) {
          await abortTransfer();
          if (askAgain && !sawHistory) {
            askAgain = false;
            const drained = await drainUntilQuiet();
            if (drained !== 'quiet') return breakOff(drained);
            beginCopy();
            request();
            continue;
          }
          const silent = !sawFrame && !released;
          if (silent && session.hello?.locked === undefined && session.isConnected) {
            try {
              await session.helloStatus();
            } catch (error) {
              if (error instanceof DisconnectedError) return breakOff('disconnect');
              throw error;
            }
          }
          const hello = session.hello;
          if (!silent || hello === null) return breakOff('idle');
          if (hello.lockUninitialized === true) return { ...(await breakOff('idle')), lockUninitialized: true };
          return breakOff(hello.locked === true || isDataLockFirmware(hello.firmware) ? 'locked' : 'idle');
        }
        event = earlyEnd;
        earlyEnd = null;
      }
      sawFrame = true;
      const { packet, raw, integrity } = event;
      if (isHistoryRecord(packet) || packet.kind === 'metadata') {
        sawHistory = true;
        midChunk = !isMeta(packet, 'HISTORY_END');
        // Late copies do not prove that the rest is still on its way.
        onlyChatter = waitedForRest && !linkIsQuiet && history.arrivals === arrivals;
        arrivals = history.arrivals;
      } else onlyChatter = true;

      if (history.isFull) {
        await abortTransfer();
        return breakOff('corrupt');
      }

      if (packet.kind === 'metadata' && packet.metaName === 'HISTORY_COMPLETE') {
        requested = false;
        const damaged = integrity > integrityBefore;
        const nothingLeft = history.isEmpty && history.storedAhead === 0 && !damaged && held === null;
        if (!started || damaged) tally = carryOver(tally, rules);
        if (tally.content > 0) {
          addFrame(tally, rules, packet, raw);
          await commit(tally, null);
          progress();
        }
        return complete(nothingLeft);
      }

      if (!isMeta(packet, 'HISTORY_END')) {
        if (isMeta(packet, 'HISTORY_START')) {
          started = true;
          loneEnds = 0;
        } else if (!started) {
          if (isHistoryRecord(packet)) headMissed = true;
          else if (!mayBeSpontaneous(packet)) continue;
        }
        addFrame(tally, rules, packet, raw);
        if (tally.recordKeys.length >= RECORDS_PER_WRITE) {
          await orAbort(storeAhead);
          progress();
        }
        continue;
      }

      const endToken = packet.endToken ?? null;
      const wasStarted: boolean = started;
      if (endToken !== null && history.wasAcknowledged(endToken) && (started || !reacknowledged)) {
        // Either a late copy of this end or a lost acknowledgement. What came before it may belong to the next chunk.
        if (history.isEmpty) tally = carryOver(tally, rules);
        else await orAbort(() => storeRecords(history.frames));
        if (!(await acknowledge(endToken))) return breakOff('disconnect');
        if (!started) {
          reacknowledged = true;
          request();
        }
        continue;
      }

      const undamaged = session.integrityErrors === integrityBefore;
      const storedAhead = tally.ahead?.records ?? 0;
      const lacksAll = history.mayLackRecords && storedAhead + tally.recordKeys.length === 0;
      const clean = started && !headMissed && undamaged && !lacksAll;
      const strays = clean && damagedAttempts >= MAX_DAMAGED_ATTEMPTS - 1 ? history.straysBefore(tally.recordKeys) : [];
      const intact = clean && history.isCoveredBy([...recordKeysOf(strays), ...tally.recordKeys], storedAhead);
      const heldFrames = held !== null && undamaged && endToken !== null && sameBytes(endToken, held.endToken) && history.isCoveredBy(recordKeysOf(held.frames)) ? held.frames : null;
      if (intact && heldFrames === null && history.mayEndEarly && !linkIsQuiet) {
        earlyEnd = event;
        continue;
      }

      const storedEarlier = !intact && heldFrames === null && endToken !== null && lastEndToken !== null && sameBytes(endToken, lastEndToken) && !history.wasAcknowledged(endToken);
      const before: { totals: SyncResult; missing: number | null; gaps: RecordGaps; lastEndToken: Uint8Array | null } = { totals: { ...totals }, missing, gaps: rules.gaps, lastEndToken };
      if (intact || heldFrames !== null) {
        if (intact) addFrame(tally, rules, packet, raw);
        else {
          tally = carryOver(tally, rules);
          for (const frame of heldFrames ?? []) addFrame(tally, rules, frame.packet, frame.raw);
        }
        await orAbort(async () => {
          if (intact && strays.length > 0) await storeRecords(strays);
          await commit(tally, endToken);
          if (!forgotDamage) await forgetDamagedPart(store, deviceId);
          forgotDamage = true;
        });
      } else if (storedEarlier) {
        // This copy may still bring a record that the earlier one lacked without anyone noticing.
        await storeRecords(history.frames);
        rules.gaps = tally.gaps;
        started = false;
      } else {
        if (started) {
          damagedAttempts += 1;
          damagedToken = endToken ?? damagedToken;
        } else loneEnds += 1;
        if (started ? damagedAttempts < MAX_DAMAGED_ATTEMPTS : loneEnds < MAX_LONE_HISTORY_ENDS) {
          const stop = await restart();
          if (stop !== null) return breakOff(stop);
          continue;
        }
        if (!started && (endToken === null || damagedToken === null || !sameBytes(endToken, damagedToken))) {
          await abortTransfer();
          return breakOff('pending');
        }
        if (endToken === null || !(await noteDamagedPart(store, deviceId, endToken, nowS()))) {
          await abortTransfer();
          return breakOff('corrupt');
        }
        tally = completedFrom(history.frames, tally, rules);
        addFrame(tally, rules, packet, raw);
        await orAbort(() => commitSkipped(tally, endToken));
      }

      if (!history.isEmpty || (intact && session.integrityErrors !== integrityBefore)) {
        // More of this chunk came while it was being stored, so its end was early and it may not be erased yet.
        Object.assign(totals, before.totals);
        missing = before.missing;
        rules.gaps = before.gaps;
        tally = reopened(tally, rules);
        lastEndToken = before.lastEndToken;
        await store.setSyncState(syncState(null));
        started = wasStarted;
        earlyEnd = event;
        continue;
      }
      if (wasStarted || !storedEarlier) totals.chunks += 1;
      progress();
      if (held !== null && endToken !== null && sameBytes(endToken, held.endToken)) {
        held = null;
        opts.onHeldStored?.();
      }
      tally = storedEarlier ? carryOver(tally, rules) : emptyTally(rules);
      damagedAttempts = 0;
      damagedToken = null;
      loneEnds = 0;
      beginCopy();
      if (endToken === null) continue;
      if (!(await acknowledge(endToken))) return breakOff('disconnect');
      // Answering a request with only the pending HISTORY_END ends that transfer, so the next chunk needs a new one.
      if (!wasStarted) request();
    }
  } finally {
    queue.close();
  }
}
