import { CommandFailedError, CommandTimeoutError, DisconnectedError, Session, consoleRowFromPacket, eventRowFromPacket, openStore, probeLock, syncHistory } from '@openhoop/core';
import type { HeldChunk, SampleRow, Store, SyncResult, Transport } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { Command, decodeFrame, toHex } from '@openhoop/protocol';
import type { Packet } from '@openhoop/protocol';
import { historySample } from '../src/index';
import type { Scenario } from '../src/testing/index';
import { InjectedWriteError } from '../src/testing/index';
import type { SimClock } from '../src/testing/index';

const PAGE_RECORDS = 14;
const RING_PAGES = 131_072;
const YEAR_S = 365 * 86_400;
const NOTHING: ReadonlySet<number> = new Set();

export interface StoreUnderTest {
  store: Store;
  deviceId: number;
}

export async function newStore(ownerSince: number): Promise<StoreUnderTest> {
  const store = await openStore(openNodeDriver(':memory:'));
  const device = await store.upsertDevice({
    bleId: 'sim',
    name: 'WHOOP SIM',
    model: '5.0',
    firmware: '50.38.1.0',
    serial: 'SIM',
    ownerSince,
    configSnapshot: null,
  });
  return { store, deviceId: device.id };
}

export function storeFor(scenario: Scenario): Promise<StoreUnderTest> {
  return newStore(scenario.startS - YEAR_S);
}

function sampleKey(s: SampleRow): string {
  return [s.t, s.source, s.hr, s.rr.join(' '), s.steps, s.skinTempC, s.spo2Raw, s.state, s.motionG, s.auxTempC, s.hrQuality].join('|');
}

/** What must be in the store once the band was told that everything before endS may go. Made without the sync code. */
export function expectedRows(scenario: Scenario, deviceId: number, fromS: number, endS: number, unreadable: ReadonlySet<number> = NOTHING): { samples: string[]; events: string[]; console: string[] } {
  const samples: string[] = [];
  const events = new Set<string>();
  const lines = new Set<string>();
  for (let t = fromS; t < endS; t++) {
    const second = scenario.timeline.second(scenario.seed, t);
    if (second !== null && !unreadable.has(t)) samples.push(sampleKey(historySample(deviceId, t, second)));
    for (const frame of scenario.timeline.frames(t)) {
      const packet = decodeFrame(frame);
      if (packet.kind === 'event') events.add(eventKey(eventRowFromPacket(deviceId, packet)));
      if (packet.kind === 'console') lines.add(consoleKey(consoleRowFromPacket(deviceId, packet)));
    }
  }
  return { samples, events: [...events].sort(), console: [...lines].sort() };
}

function eventKey(e: { t: number; event: number; payloadHex: string }): string {
  return `${e.t}|${e.event}|${e.payloadHex}`;
}

function consoleKey(c: { t: number; sequence: number; text: string }): string {
  return `${c.t}|${c.sequence}|${c.text}`;
}

export interface StoredRows {
  samples: string[];
  events: string[];
  console: string[];
}

export async function storedRows({ store, deviceId }: StoreUnderTest, fromS: number, endS: number): Promise<StoredRows> {
  const samples = (await store.samplesBetween(deviceId, fromS, endS)).map(sampleKey);
  const events = await store.driver.all<{ t: number; event: number; payload_hex: string }>('SELECT t, event, payload_hex FROM events WHERE t >= ? AND t < ?', [fromS, endS]);
  const lines = await store.driver.all<{ t: number; sequence: number; text: string }>('SELECT t, sequence, text FROM console_log WHERE t >= ? AND t < ?', [fromS, endS]);
  return {
    samples,
    events: events.map((e) => eventKey({ t: e.t, event: e.event, payloadHex: e.payload_hex })).sort(),
    console: lines.map(consoleKey).sort(),
  };
}

export async function rowCounts({ store }: StoreUnderTest): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of ['samples_1hz', 'events', 'console_log']) {
    out[table] = (await store.driver.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]?.n ?? 0;
  }
  return out;
}

function firstDifference(expected: readonly string[], actual: readonly string[]): string | null {
  const length = Math.max(expected.length, actual.length);
  for (let i = 0; i < length; i++) if (expected[i] !== actual[i]) return `row ${i}: expected ${expected[i]}, stored ${actual[i]}`;
  return null;
}

export class TrimmedBeforeStoredError extends Error {
  constructor(detail: string) {
    super(`the band was told it may delete history that is not stored: ${detail}`);
    this.name = 'TrimmedBeforeStoredError';
  }
}

/** Reads the store each time a chunk is about to be acknowledged, before the band hears of it. */
export class TrimWatch {
  acknowledgements = 0;
  provenUntil: number;

  constructor(
    private readonly scenario: Scenario,
    private readonly target: StoreUnderTest,
    /** Seconds the band cannot send whole. They may be missing, but `onUnreadable` decides whether they may be given up now. */
    private readonly unreadable: ReadonlySet<number> = NOTHING,
    private readonly onUnreadable: () => void = () => undefined,
    /** Later seconds are not compared, because the scenario does not say when they were recorded. */
    private readonly knownUntilS = Number.POSITIVE_INFINITY,
  ) {
    this.provenUntil = scenario.startS;
  }

  readonly beforeWrite = async (frame: Uint8Array): Promise<void> => {
    if (frame[10] !== Command.HISTORICAL_DATA_RESULT) return;
    this.acknowledgements += 1;
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const page = view.getUint32(12, true) + view.getUint32(16, true) * RING_PAGES;
    const until = Math.min(this.scenario.startS + page * PAGE_RECORDS, this.knownUntilS);
    if (until <= this.provenUntil) return;
    await assertStored(this.scenario, this.target, this.provenUntil, until, this.unreadable);
    for (const t of this.unreadable) {
      if (t < this.provenUntil || t >= until) continue;
      this.onUnreadable();
      break;
    }
    this.provenUntil = until;
  };
}

/** Samples must match exactly; events may hold more, because the band also sends some on its own. */
export async function assertStored(scenario: Scenario, target: StoreUnderTest, fromS: number, endS: number, unreadable: ReadonlySet<number> = NOTHING): Promise<void> {
  const expected = expectedRows(scenario, target.deviceId, fromS, endS, unreadable);
  const actual = await storedRows(target, fromS, endS);
  const wrong = firstDifference(expected.samples, actual.samples);
  if (wrong !== null) throw new TrimmedBeforeStoredError(`${wrong} (${expected.samples.length} expected, ${actual.samples.length} stored)`);
  const events = new Set(actual.events);
  const lines = new Set(actual.console);
  const lost = [...expected.events.filter((e) => !events.has(e)), ...expected.console.filter((c) => !lines.has(c))];
  if (lost.length > 0) throw new TrimmedBeforeStoredError(`missing ${lost.join(', ')}`);
}

/** Every archived frame must still pass its checksums and be one the band really sent. */
export async function assertArchiveIntact({ store, deviceId }: StoreUnderTest, sent: ReadonlySet<string> | null): Promise<number> {
  let frames = 0;
  for (const chunkId of await store.listChunkIds(deviceId)) {
    for (const frame of await store.readChunkFrames(chunkId)) {
      decodeFrame(frame);
      frames += 1;
      if (sent !== null && !sent.has(toHex(frame))) throw new Error(`archived a frame the band never sent: ${toHex(frame)}`);
    }
  }
  return frames;
}

/** Band events that arrived intact must be stored, also when the sync broke off before their chunk was. */
async function assertEventsKept({ store, deviceId }: StoreUnderTest, received: readonly Packet[], nowS: number): Promise<void> {
  const ownerSince = (await store.getDevice(deviceId))?.ownerSince ?? 0;
  const expected = received.flatMap((packet) => (packet.kind === 'event' && packet.unixS >= ownerSince && packet.unixS <= nowS ? [eventKey(eventRowFromPacket(deviceId, packet))] : []));
  if (expected.length === 0) return;
  const rows = await store.driver.all<{ t: number; event: number; payload_hex: string }>('SELECT t, event, payload_hex FROM events');
  const stored = new Set(rows.map((e) => eventKey({ t: e.t, event: e.event, payloadHex: e.payload_hex })));
  const lost = expected.filter((key) => !stored.has(key));
  if (lost.length > 0) throw new Error(`a sync that broke off lost ${lost.length} of ${expected.length} band events: ${lost.slice(0, 5).join(', ')}`);
}

function isLinkError(error: unknown): boolean {
  return error instanceof CommandTimeoutError || error instanceof CommandFailedError || error instanceof DisconnectedError || error instanceof InjectedWriteError || (error instanceof Error && error.message === 'not connected');
}

export interface AttemptOptions {
  probe?: boolean;
  /** How many syncs run on the one connection. */
  syncs?: number;
  signal?: AbortSignal;
  onSession?: (session: Session) => void;
  beforeSync?: (session: Session) => Promise<void>;
}

export interface Attempt {
  results: SyncResult[];
  /** An error a caller is expected to handle, such as a lost link; anything else is thrown. */
  linkError: Error | null;
}

/** One connection the way the app makes it: connect, bond, open, maybe probe the lock, sync, close. */
export async function connectAndSync(transport: Transport, clock: SimClock, target: StoreUnderTest, opts: AttemptOptions = {}): Promise<Attempt> {
  const results: SyncResult[] = [];
  const [found] = await transport.scan(1_000);
  if (found === undefined) throw new Error('no band found');
  await transport.connect(found.id);
  await transport.bond();
  const session = new Session(transport, { clock });
  opts.onSession?.(session);
  try {
    await session.open();
    await opts.beforeSync?.(session);
    let heldChunk: HeldChunk | null = null;
    let released = false;
    if (opts.probe === true) {
      const probed = await probeLock(session);
      heldChunk = probed.heldChunk;
      released = probed.sawHistory;
    }
    for (let i = 0; i < (opts.syncs ?? 1) && session.isConnected; i++) {
      const received: Packet[] = [];
      const stop = session.onPacket((packet) => received.push(packet));
      const result = await syncHistory(session, target.store, { deviceId: target.deviceId, heldChunk, released, ...(opts.signal === undefined ? {} : { signal: opts.signal }) }).finally(stop);
      results.push(result);
      if (result.stoppedBy !== 'complete') await assertEventsKept(target, received, Math.floor(clock.now() / 1000));
      heldChunk = null;
      released ||= results.some((r) => r.chunks > 0);
    }
    return { results, linkError: null };
  } catch (error) {
    if (!(error instanceof Error) || !isLinkError(error)) throw error;
    return { results, linkError: error };
  } finally {
    await session.close();
    await transport.disconnect();
  }
}
