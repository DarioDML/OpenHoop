import { Command, decodeValidatedFrame, isDataLockFirmware } from '@openhoop/protocol';
import type { DataRange, Packet } from '@openhoop/protocol';
import { MAX_CLOCK_OFFSET_S, UNDATED_BEFORE_S, isBelievable } from './clockDrift';
import { historyEmptied, loadClockRestart, noteHistoryEmptied, restartedTime, saveClockRestart } from './clockRestart';
import type { ClockRestart } from './clockRestart';
import { isHistoryRecord, recordKey } from './damagedChunk';
import { forgetDamagedPart, noteDamagedPart, noteSkippedHistory } from './damagedHistory';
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

function endTokenOf(packet: Packet): Uint8Array | undefined {
  return packet.kind === 'metadata' ? packet.endToken : undefined;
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

interface ChunkTally {
  chunk: ChunkBuilder;
  samples: SampleRow[];
  events: EventRow[];
  packEvents: PackEventRow[];
  console: ConsoleRow[];
  signals: SignalRows;
  unknownFrames: number;
  discarded: number;
  content: number;
  recordKeys: number[];
  /** Newest record with a real date, so that records from after a clock restart are only placed later than it. */
  datedT: number | null;
  gaps: RecordGaps;
  /** Set when the chunk holds records whose time was corrected. */
  restartOffsetS: number | null;
  spontaneous: { packet: Packet; raw: Uint8Array }[];
}

interface HistoryFrame {
  packet: Extract<Packet, { kind: 'record' }>;
  raw: Uint8Array;
}

interface BrokenCopy {
  endToken: Uint8Array;
  tally: ChunkTally;
  /** True as long as nothing in it was damaged, but its start came before the sync was listening. */
  onlyHeadMissed: boolean;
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

function emptyTally(rules: Pick<FrameRules, 'restart' | 'gaps'>): ChunkTally {
  return {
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
    datedT: rules.restart?.datedT ?? null,
    gaps: rules.gaps.next(),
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

/** A copy with the records that came before its start marker put back in front. */
function withHead(head: readonly HistoryFrame[], copy: ChunkTally, rules: FrameRules): ChunkTally {
  const taken = new Set(copy.recordKeys);
  const out = emptyTally(rules);
  for (const { packet, raw } of head) {
    const key = recordKey(packet);
    if (taken.has(key)) continue;
    taken.add(key);
    addFrame(out, rules, packet, raw);
  }
  if (out.recordKeys.length === 0) return copy;
  for (const raw of copy.chunk.frames) addFrame(out, rules, decodeValidatedFrame(raw), raw);
  out.discarded += copy.discarded;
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

function historyFrames(tally: ChunkTally): HistoryFrame[] {
  return tally.chunk.frames.flatMap((raw) => {
    const packet = decodeValidatedFrame(raw);
    return isHistoryRecord(packet) ? [{ packet, raw }] : [];
  });
}

/** A damaged copy, with the records it lacks taken from an earlier copy of the same chunk and put back where the band sent them. */
function completedFrom(earlier: ChunkTally, copy: ChunkTally, rules: FrameRules): ChunkTally {
  const received = new Set(copy.recordKeys);
  const lackingBefore = new Map<number, HeldFrame[]>();
  let lacking: HeldFrame[] = [];
  for (const raw of earlier.chunk.frames) {
    const packet = decodeValidatedFrame(raw);
    if (!isHistoryRecord(packet)) continue;
    const key = recordKey(packet);
    if (!received.has(key)) lacking.push({ packet, raw });
    else if (lacking.length > 0) {
      lackingBefore.set(key, lacking);
      lacking = [];
    }
  }
  if (lacking.length === 0 && lackingBefore.size === 0) return copy;
  const out = emptyTally(rules);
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
  out.discarded = copy.discarded;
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
    if (rules.ownerFloor !== null && packet.kind === 'record' && t === packet.unixS && (tally.datedT === null || t > tally.datedT)) tally.datedT = t;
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

function newest(current: number | null, samples: SampleRow[]): number | null {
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
  /** The records of the last stored chunk, of which late copies can still come in. Null until its end was seen in this sync. */
  let storedKeys: ReadonlySet<number> | null = null;
  const isStored = ({ packet }: HistoryFrame): boolean => storedKeys?.has(recordKey(packet)) === true;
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
    if (missing !== null && tally.gaps.missing === 0) return;
    missing = (missing ?? 0) + tally.gaps.missing;
    await saveMissingRecords(store, deviceId, missing);
  };

  const commit = async (tally: ChunkTally, endToken: Uint8Array | null, alsoStore?: (inner: Store) => Promise<void>): Promise<void> => {
    totals.discardedBeforeOwner += tally.discarded;
    if (endToken !== null) storedKeys = new Set(tally.recordKeys);
    await countMissing(tally);
    if (tally.content === 0) return;
    const candidateNewest = newest(newestSampleT, tally.samples);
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
  /** Stores what the band may not send again. Nothing is acknowledged and the sync state stays, so the next sync asks for the same chunk. */
  const keepEvents = async (unhandled: readonly HeldFrame[]): Promise<void> => {
    for (const { packet, raw } of unhandled) addFrame(tally, rules, packet, raw);
    const loose = emptyTally(rules);
    for (const { packet, raw } of tally.spontaneous) {
      const alone = emptyTally(rules);
      addFrame(alone, rules, packet, raw);
      if (!(await hasRowOf(alone, store.driver))) addFrame(loose, rules, packet, raw);
    }
    if (loose.content === 0) return;
    const { events, packEvents, console } = loose;
    const unchanged = (await store.getSyncState(deviceId)) ?? { deviceId, lastEndToken: null, lastSyncAt: null, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
    await store.commitChunk(
      { deviceId, endToken: null, frames: loose.chunk.frames, encoded: await loose.chunk.encodeWith(opts.compressChunk), clockOffsetS: session.clockOffsetS(), restartOffsetS: loose.restartOffsetS, receivedAt: nowS() },
      [],
      { events, packEvents, console, signals: loose.signals, unknownFrames: 0, syncState: unchanged },
    );
  };

  // History that comes before our own request belongs to an earlier transfer, but an event is not sent again.
  const early: HeldFrame[] = [];
  const stopEarly = session.onPacket((packet, raw) => {
    if (mayBeSpontaneous(packet)) early.push({ packet, raw });
  });
  try {
    range = await session.dataRange();
  } catch (error) {
    if (error instanceof DisconnectedError) {
      await keepEvents(early);
      return finish('disconnect');
    }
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
    await keepEvents(early);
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

  const breakOff = async (stoppedBy: SyncStop): Promise<SyncResult> => {
    await keepEvents(queue.rest());
    return finish(stoppedBy);
  };

  let held = opts.heldChunk ?? null;
  const released = opts.released === true || held !== null;
  let askAgain = released;
  try {
    let reRequests = 0;
    let damagedAttempts = 0;
    let forgotDamage = false;
    let open = false;
    let chunkBaseline = 0;
    // A record before any HISTORY_START belongs to a chunk whose head was missed; a late copy of that start must not pass it off as whole.
    let headMissed = false;
    let head: HistoryFrame[] = [];
    let sawFrame = false;
    let sawHistory = false;
    /** Records seen since the last acknowledgement, which the band therefore still holds. */
    let unacknowledged = false;
    let loneEnds = 0;
    let reacknowledged = false;
    /** The last copy that arrived damaged, with what earlier copies had more. An MG sends a chunk only once per connection, so there may be no other. */
    let broken: BrokenCopy | null = null;

    /** Keeps what this copy brought for when the part is passed over, and what a whole copy must therefore have. */
    const brokenCopy = (earlier: BrokenCopy | null, endToken: Uint8Array, onlyHeadMissed: boolean): BrokenCopy => {
      session.damagedChunk.note(endToken, [...head.map(({ packet }) => recordKey(packet)), ...tally.recordKeys]);
      const copy = withHead(head, tally, rules);
      if (earlier === null || !sameBytes(endToken, earlier.endToken)) return { endToken, tally: copy, onlyHeadMissed };
      return { endToken, tally: completedFrom(earlier.tally, copy, rules), onlyHeadMissed: onlyHeadMissed && earlier.onlyHeadMissed };
    };
    const forgetHead = (): void => {
      head = [];
      headMissed = false;
    };
    /** After the end of a chunk that is stored already. The first time the records before it are its own, later they belong to the next chunk. */
    const keepHeadOfNext = (integrity: number): void => {
      if (storedKeys === null) {
        storedKeys = new Set(head.map(({ packet }) => recordKey(packet)));
        forgetHead();
      } else headMissed ||= head.length > 0 || integrity !== chunkBaseline;
    };

    const restart = async (): Promise<SyncStop | null> => {
      await abortTransfer();
      open = false;
      forgetHead();
      // Events and console lines may be spontaneous rather than history, so a re-request might not bring them back.
      tally = carryOver(tally, rules);
      if (reRequests >= MAX_HISTORY_REREQUESTS) return 'corrupt';
      reRequests += 1;
      const drained = await drainUntilQuiet();
      if (drained !== 'quiet') return drained;
      chunkBaseline = session.integrityErrors;
      request();
      return null;
    };

    request();
    // Events the band sends on its own must not put off giving up on history that never comes.
    let waitingSince = session.clock.now();
    let onlyChatter = false;
    let midChunk = false;
    for (;;) {
      if (!onlyChatter) waitingSince = session.clock.now();
      onlyChatter = false;
      const patienceMs = askAgain && !sawHistory ? Math.min(idleTimeoutMs, RELEASED_FIRST_FRAME_WAIT_MS) : idleTimeoutMs;
      const leftMs = waitingSince + (midChunk ? CHATTER_PATIENCE : 1) * patienceMs - session.clock.now();
      const event = await queue.next(Math.min(patienceMs, leftMs));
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
      if (event.type === 'idle') {
        // The end of the chunk can be hidden behind a frame whose own end never came.
        if (open && session.skipCutFrames()) continue;
        await abortTransfer();
        if (askAgain && !sawHistory) {
          askAgain = false;
          const drained = await drainUntilQuiet();
          if (drained !== 'quiet') return breakOff(drained);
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
      sawFrame = true;
      const { packet, raw, integrity } = event;
      if (packet.kind === 'record' || packet.kind === 'metadata') {
        sawHistory = true;
        midChunk = !isMeta(packet, 'HISTORY_END');
      } else onlyChatter = true;
      if (packet.kind === 'record') unacknowledged = true;

      if (!open) {
        if (isMeta(packet, 'HISTORY_START')) {
          open = true;
          unacknowledged = false;
          loneEnds = 0;
          chunkBaseline = integrity;
          addFrame(tally, rules, packet, raw);
        } else if (isMeta(packet, 'HISTORY_END')) {
          const token = endTokenOf(event.packet);
          if (held !== null && token !== undefined && sameBytes(token, held.endToken)) {
            for (const frame of held.frames) addFrame(tally, rules, frame.packet, frame.raw);
            held = null;
            forgetHead();
            try {
              await commit(tally, token);
            } catch (error) {
              await abortTransfer();
              throw error;
            }
            opts.onHeldStored?.();
            tally = emptyTally(rules);
            totals.chunks += 1;
            progress();
            try {
              await session.acknowledgeHistory(token);
            } catch (error) {
              if (error instanceof DisconnectedError) return breakOff('disconnect');
              throw error;
            }
            // Answering a request with only the pending HISTORY_END ends that transfer, so the next chunk needs a new one.
            request();
            continue;
          }
          if (!reacknowledged && token !== undefined && lastEndToken !== null && sameBytes(token, lastEndToken)) {
            // Already committed by a sync that lost its acknowledgement, so acknowledging it trims nothing unread.
            reacknowledged = true;
            keepHeadOfNext(integrity);
            try {
              await session.acknowledgeHistory(token);
            } catch (error) {
              if (error instanceof DisconnectedError) return breakOff('disconnect');
              throw error;
            }
            request();
            continue;
          }
          loneEnds += 1;
          if (token !== undefined && head.length > 0) broken = brokenCopy(broken, token, true);
          if (loneEnds >= MAX_LONE_HISTORY_ENDS) {
            if (broken === null || broken.onlyHeadMissed || token === undefined || !sameBytes(token, broken.endToken)) {
              await abortTransfer();
              return breakOff('pending');
            }
            if (!(await noteDamagedPart(store, deviceId, token, nowS()))) {
              await abortTransfer();
              return breakOff('corrupt');
            }
            for (const { packet: later, raw: bytes } of tally.spontaneous.slice(broken.tally.spontaneous.length)) addFrame(broken.tally, rules, later, bytes);
            addFrame(broken.tally, rules, packet, raw);
            try {
              await commitSkipped(broken.tally, token);
            } catch (error) {
              await abortTransfer();
              throw error;
            }
            broken = null;
            tally = emptyTally(rules);
            damagedAttempts = 0;
            loneEnds = 0;
            forgetHead();
            unacknowledged = false;
            totals.chunks += 1;
            progress();
            try {
              await session.acknowledgeHistory(token);
            } catch (error) {
              if (error instanceof DisconnectedError) return breakOff('disconnect');
              throw error;
            }
            request();
            continue;
          }
          // The head of this chunk was sent before our request opened the transfer, so acknowledging it would trim unread data.
          const stop = await restart();
          if (stop !== null) return breakOff(stop);
        } else if (isMeta(packet, 'HISTORY_COMPLETE')) {
          requested = false;
          if (tally.content > 0) {
            addFrame(tally, rules, packet, raw);
            await commit(tally, null);
            progress();
          }
          return complete(!unacknowledged && held === null);
        } else if (isHistoryRecord(packet)) {
          headMissed = true;
          if (!isStored({ packet, raw })) head.push({ packet, raw });
        } else if (mayBeSpontaneous(packet)) {
          addFrame(tally, rules, packet, raw);
        }
        continue;
      }

      if (isMeta(packet, 'HISTORY_END')) {
        const endToken = packet.endToken ?? null;
        const endsEarly = session.damagedChunk.hasMoreThan(packet.endToken, tally.recordKeys);
        const damaged = integrity !== chunkBaseline || headMissed || endsEarly;
        // A chunk that is stored already only needs its acknowledgement, whatever happened to this copy of it.
        const stored = damaged && endToken !== null && lastEndToken !== null && sameBytes(endToken, lastEndToken);
        if (stored) rules.gaps = tally.gaps;
        if (damaged && !stored) {
          damagedAttempts += 1;
          if (endToken !== null) {
            broken = brokenCopy(broken, endToken, false);
            tally = broken.tally;
          }
          if (damagedAttempts < MAX_DAMAGED_ATTEMPTS) {
            const stop = await restart();
            if (stop !== null) return breakOff(stop);
            continue;
          }
          if (endToken === null || !(await noteDamagedPart(store, deviceId, endToken, nowS()))) {
            await abortTransfer();
            return breakOff('corrupt');
          }
        }
        addFrame(tally, rules, packet, raw);
        try {
          if (!damaged) await commit(tally, endToken);
          else if (!stored) await commitSkipped(tally, endToken);
          if (!stored && !forgotDamage) {
            await forgetDamagedPart(store, deviceId);
            forgotDamage = true;
          }
        } catch (error) {
          await abortTransfer();
          throw error;
        }
        // This end can be a late copy that came in the middle of the next chunk, so only a new start may begin one.
        if (stored) {
          open = false;
          head = [...head, ...historyFrames(tally)].filter((frame) => !isStored(frame));
          keepHeadOfNext(integrity);
          tally = carryOver(tally, rules);
        } else {
          forgetHead();
          tally = emptyTally(rules);
          broken = null;
          damagedAttempts = 0;
        }
        chunkBaseline = integrity;
        totals.chunks += 1;
        progress();
        if (held !== null && endToken !== null && sameBytes(endToken, held.endToken)) {
          held = null;
          opts.onHeldStored?.();
        }
        if (endToken !== null) {
          unacknowledged = false;
          try {
            await session.acknowledgeHistory(endToken);
          } catch (error) {
            if (error instanceof DisconnectedError) return breakOff('disconnect');
            throw error;
          }
        }
        continue;
      }
      if (isMeta(packet, 'HISTORY_COMPLETE')) {
        requested = false;
        const intact = integrity === chunkBaseline;
        if (!intact) tally = carryOver(tally, rules);
        if (tally.content > 0) {
          addFrame(tally, rules, packet, raw);
          await commit(tally, null);
          progress();
        }
        return complete(intact && !unacknowledged && held === null);
      }
      addFrame(tally, rules, packet, raw);
    }
  } finally {
    queue.close();
  }
}
