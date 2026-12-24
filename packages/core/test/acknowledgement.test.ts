import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GATT, decodeFrame, encodeBiometric } from '@openhoop/protocol';
import { Session, openStore, probeLock, syncHistory } from '../src/index';
import type { SqlDriver, SqlValue, Store, SyncResult } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { historyEmptied, noteHistoryEmptied, rememberClockRestart } from '../src/clockRestart';
import { noteDamagedPart } from '../src/damagedHistory';
import { HistoryLedger, MAX_UNSTORED_RECORDS, recordKey } from '../src/historyLedger';
import type { HistoryRecord } from '../src/historyLedger';
import { FakeTransport, VirtualClock, biometricChunk, historyComplete, scriptBand, token } from './fakeTransport';

const NOW_S = 1_800_000_000;
const T0 = NOW_S - 86_400;
const DAY_S = 86_400;
const ALL = [0, 1, 2, 3];
const NOTHING_LEFT = [historyComplete(NOW_S)];

const [S, r0, r1, r2, r3, E] = biometricChunk(0, { firstT: T0, count: 4 }) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array];
const whole = [S, r0, r1, r2, r3, E];

function bad(frame: Uint8Array): Uint8Array {
  const out = frame.slice();
  out[out.length - 1] = (out[out.length - 1] ?? 0) ^ 0xff;
  return out;
}

let store: Store;
let deviceId: number;
let clock: VirtualClock;
/** Runs once, right after the first write of a chunk is committed and before the sync hears of it. */
let afterCommit: (() => void) | null;

beforeEach(async () => {
  clock = new VirtualClock(NOW_S * 1000);
  afterCommit = null;
  const inner = openNodeDriver(':memory:');
  const driver: SqlDriver = {
    exec: (sql) => inner.exec(sql),
    run: (sql, params) => inner.run(sql, params),
    all<T extends Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]> {
      return inner.all<T>(sql, params);
    },
    transaction: async (work) => {
      const result = await inner.transaction(work);
      afterCommit?.();
      afterCommit = null;
      return result;
    },
    close: () => inner.close(),
  };
  store = await openStore(driver);
  deviceId = (await store.upsertDevice({ bleId: 'AA:BB', name: null, model: '5.0', firmware: '50.38.1.0', serial: null, ownerSince: T0 - 1_000, configSnapshot: null })).id;
});

afterEach(async () => {
  await store.driver.close();
});

const seconds = async (): Promise<number[]> => (await store.samplesBetween(deviceId, T0, T0 + 1_000)).map((sample) => sample.t - T0);

interface Link {
  results: SyncResult[];
  /** What the store held each time the band was told that it may erase the chunk. */
  storedAtAck: number[][];
  requests: number;
}

interface LinkOptions {
  probe?: boolean;
  syncs?: number;
  onRequest?: (transport: FakeTransport, request: number) => void;
  dropAtAck?: boolean;
  /** What the band sends after an acknowledgement. */
  next?: readonly Uint8Array[];
}

/** One connection, on which each request gets the next answer. After an acknowledgement nothing is left. */
async function connect(answers: readonly (readonly Uint8Array[])[], opts: LinkOptions = {}): Promise<Link> {
  const transport = new FakeTransport();
  const storedAtAck: number[][] = [];
  let requests = 0;
  scriptBand(transport, {
    clock,
    onCommand: (out, emit) => {
      if (out.command === 22) {
        for (const frame of answers[requests] ?? NOTHING_LEFT) emit(GATT.dataFromStrap, frame);
        requests += 1;
        opts.onRequest?.(transport, requests);
        return true;
      }
      if (out.command !== 23) return false;
      if (opts.dropAtAck === true) transport.dropLink();
      void seconds().then((stored) => {
        storedAtAck.push(stored);
        for (const frame of opts.next ?? NOTHING_LEFT) emit(GATT.dataFromStrap, frame);
      });
      return true;
    },
  });
  const session = new Session(transport, { clock });
  await session.open();
  const probe = opts.probe === true ? await probeLock(session) : null;
  const results: SyncResult[] = [];
  for (let i = 0; i < (opts.syncs ?? 1); i++) results.push(await syncHistory(session, store, { deviceId, heldChunk: probe?.heldChunk ?? null, released: probe?.sawHistory ?? false }));
  return { results, storedAtAck, requests };
}

describe('a chunk is acknowledged only when every record that arrived is stored', () => {
  it.each<{ name: string; answers: Uint8Array[][]; opts?: LinkOptions }>([
    { name: 'when its start came again during the lock check', answers: [[S, r0, r1, S, r2, r3, E], [E]], opts: { probe: true } },
    { name: 'when the lock check held all of it and the sync gets only its start and end', answers: [whole, [S, E]], opts: { probe: true } },
    { name: 'when a damaged record came before a late start', answers: [[bad(r0), S, r1, r2, r3, E], whole] },
    { name: 'when the start was damaged too and came again', answers: [[bad(S), bad(r0), S, r1, r2, r3, E], whole] },
    { name: 'when the end came before a damaged record', answers: [[S, r0, r1, r2, E, bad(r3)], whole] },
    { name: 'when a second sync on the connection gets only the rest of it', answers: [[S, r0, r1], [S, r2, r3, E], whole], opts: { syncs: 2 } },
    { name: 'when a repeat ends before the records that were damaged', answers: [[S, r0, bad(r1), bad(r2), bad(r3), E], [S, r0, E, r1, r2, r3, E], whole] },
  ])('$name', async ({ answers, opts }) => {
    expect((await connect(answers, opts)).storedAtAck).toEqual([ALL]);
  });

  it('does not acknowledge what the lock check missed before a late start', async () => {
    const { results, storedAtAck } = await connect([[bad(r0), S, r1, r2, r3, E], [E], [E], [E]], { probe: true });
    expect(results[0]?.stoppedBy).toBe('pending');
    expect(storedAtAck).toEqual([]);
  });

  it('does not give up on a record that the lock check held', async () => {
    for (let day = 3; day > 0; day--) await noteDamagedPart(store, deviceId, token(0), T0 - day * DAY_S);
    const spoiled = [S, r0, bad(r1), r2, r3, E];
    expect((await connect([whole, spoiled, spoiled, spoiled], { probe: true })).storedAtAck).toEqual([ALL]);
  });

  it('waits for the rest when the end of a repeat comes long before it', async () => {
    const rest = (transport: FakeTransport, request: number): void => {
      if (request === 2) clock.schedule(1_500, () => [r1, r2, r3, E].forEach((frame) => transport.notify(GATT.dataFromStrap, frame)));
    };
    const link = await connect([[S, r0, bad(r1), bad(r2), bad(r3), E], [S, r0, E]], { onRequest: rest });
    expect(link).toMatchObject({ storedAtAck: [ALL], requests: 2 });
  });

  it('waits for the rest as well when nothing of the first copy was intact', async () => {
    const rest = (transport: FakeTransport, request: number): void => {
      if (request === 2) clock.schedule(1_500, () => [r1, r2, r3, E].forEach((frame) => transport.notify(GATT.dataFromStrap, frame)));
    };
    expect((await connect([whole.map(bad), [S, r0, E]], { syncs: 2, onRequest: rest })).storedAtAck).toEqual([ALL]);
  });

  it('takes the whole copy when the one that the lock check held turns out to lack a record', async () => {
    expect((await connect([[S, r0, r1, r2, E], whole], { probe: true })).storedAtAck).toEqual([ALL]);
  });

  it('does not use the copy that the lock check held when a damaged one brings a record it lacks', async () => {
    const { storedAtAck, requests } = await connect([[S, r0, r1, r2, E], [S, r0, bad(r1), r2, r3, E], whole], { probe: true });
    expect({ storedAtAck, requests }).toEqual({ storedAtAck: [ALL], requests: 3 });
  });

  it('does not ask again for a chunk because the end of the one before comes in the middle of it', async () => {
    const second = biometricChunk(1, { firstT: T0 + 100, count: 4 });
    const transport = new FakeTransport();
    scriptBand(transport, { clock, chunks: [whole, [...second.slice(0, 3), E, ...second.slice(3)]], complete: historyComplete(NOW_S) });
    const session = new Session(transport, { clock });
    await session.open();
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ samples: 8 });
    expect(transport.commandsSent().filter((command) => command === 22)).toHaveLength(1);
  });

  it('stops asking when the band keeps sending the end of a chunk it was told to erase', async () => {
    await connect([whole], { dropAtAck: true });
    const link = await connect(Array.from({ length: 40 }, () => [E]), { next: [] });
    expect(link.results[0]?.stoppedBy).toBe('pending');
    expect(link.requests).toBeLessThan(10);
  });

  it.each([
    { name: 'nothing', after: [], emptied: true },
    { name: 'a record without an end', after: [r0], emptied: false },
    { name: 'a damaged record', after: [bad(r0)], emptied: false },
  ])('knows whether the band is empty when it says so after $name', async ({ after, emptied }) => {
    const first = biometricChunk(1, { firstT: T0 + 100, count: 4 });
    expect((await connect([first], { next: [S, ...after, ...NOTHING_LEFT] })).results[0]).toMatchObject({ stoppedBy: 'complete', chunks: 1 });
    expect(await historyEmptied(store, deviceId, T0 - 1_000)).toBe(emptied);
  });

  it('waits for the rest when a record comes while the chunk is being stored', async () => {
    const onRequest = (transport: FakeTransport): void => {
      afterCommit = () => transport.notify(GATT.dataFromStrap, r3);
    };
    const link = await connect([[S, r0, r1, r2, E]], { onRequest });
    expect(link).toMatchObject({ storedAtAck: [ALL], requests: 1, results: [{ stoppedBy: 'complete', chunks: 1, samples: 4 }] });
  });

  it('forgets that it stored a chunk of which a damaged record came right after, also when the link drops then', async () => {
    const onRequest = (transport: FakeTransport): void => {
      afterCommit = () => {
        transport.notify(GATT.dataFromStrap, bad(r3));
        clock.schedule(500, () => transport.dropLink());
      };
    };
    const link = await connect([[S, r0, r1, r2, E]], { onRequest });
    expect(link).toMatchObject({ storedAtAck: [], results: [{ stoppedBy: 'disconnect', chunks: 0, samples: 0 }] });
    expect((await store.getSyncState(deviceId))?.lastEndToken).toBeNull();
    expect((await connect([[S, r0, r1, r2, bad(r3), E], whole])).storedAtAck).toEqual([ALL]);
  });

  it('keeps a record that the copy stored by an earlier sync lacked', async () => {
    expect((await connect([[S, r0, r1, r2, E]], { dropAtAck: true })).results[0]?.stoppedBy).toBe('disconnect');
    expect((await connect([[S, r0, bad(r1), r2, r3, E]])).storedAtAck).toEqual([ALL]);
  });

  it('dates the history from after a clock restart when a live record comes in the middle of it', async () => {
    await noteHistoryEmptied(store, deviceId, T0 - 1_000);
    const offset = 50_000 - NOW_S;
    await rememberClockRestart(store, deviceId, offset, NOW_S);
    const undated = [0, 1, 2].map((k) => encodeBiometric({ recordIndex: 10 + k, unixS: 20_000 + k, heartRate: 70 }));
    const live = encodeBiometric({ recordIndex: 900, unixS: NOW_S, heartRate: 61, packetType: 43 });
    expect((await connect([[S, r0, live, ...undated, E]])).storedAtAck).toHaveLength(1);
    const from = 20_000 - offset;
    expect((await store.samplesBetween(deviceId, from, from + 10)).map((sample) => sample.t - from)).toEqual([0, 1, 2]);
  });

  it('does not wait when nothing went wrong, with or without a lock check', async () => {
    for (const probe of [false, true]) {
      const chunks = Array.from({ length: 30 }, (_, n) => biometricChunk(n, { firstT: T0 + n * 10, count: 4 }));
      const transport = new FakeTransport();
      const manual = new VirtualClock(NOW_S * 1000);
      scriptBand(transport, { clock: manual, chunks, complete: historyComplete(NOW_S) });
      const session = new Session(transport, { clock: manual });
      await session.open();
      const heldChunk = probe ? (await probeLock(session)).heldChunk : null;
      expect(heldChunk !== null).toBe(probe);
      const before = manual.now();
      expect(await syncHistory(session, store, { deviceId, heldChunk, released: probe })).toMatchObject({ stoppedBy: 'complete', chunks: 30, samples: 120 });
      expect(manual.now() - before).toBe(0);
    }
  });
});

describe('the list of records that are not stored yet', () => {
  const record = (recordIndex: number, unixS = T0 + recordIndex): { packet: HistoryRecord; raw: Uint8Array } => {
    const raw = encodeBiometric({ recordIndex, unixS, heartRate: 60 });
    const packet = decodeFrame(raw);
    if (packet.kind !== 'record') throw new Error('not a record');
    return { packet, raw };
  };
  const bring = (ledger: HistoryLedger, indexes: readonly number[]): void => {
    ledger.noteRequest(0);
    for (const index of indexes) ledger.note(record(index).packet, record(index).raw);
  };

  it('puts records of several damaged copies in the order of the band', () => {
    const ledger = new HistoryLedger();
    bring(ledger, [1, 3, 4]);
    bring(ledger, [1, 2, 1, 4, 5]);
    bring(ledger, [0, 1]);
    expect(ledger.frames.map(({ packet }) => packet.recordIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('does not take a record for a stored one when the band started counting again', () => {
    expect(recordKey(record(7, T0).packet)).not.toBe(recordKey(record(7, T0 + 600).packet));
  });

  it('starts empty on every connection', async () => {
    const transport = new FakeTransport();
    scriptBand(transport, { clock, chunks: [[S, r0, r1]] });
    const session = new Session(transport, { clock });
    await session.open();
    expect(await syncHistory(session, store, { deviceId })).toMatchObject({ stoppedBy: 'idle' });
    expect(session.history.frames).toHaveLength(2);
    transport.dropLink();
    await session.close();
    await transport.connect('fake');
    await session.open();
    expect(session.history.isEmpty).toBe(true);
  });

  it('breaks off without an acknowledgement when a band never ends its chunk', async () => {
    const endless = Array.from({ length: MAX_UNSTORED_RECORDS + 1 }, (_, i) => encodeBiometric({ recordIndex: i, unixS: T0 + i, heartRate: 60 }));
    const link = await connect([[S, ...endless, E], [S, r0, E], [S, r0, E], [S, r0, E]], { syncs: 2 });
    expect(link.results.map((result) => result.stoppedBy)).toEqual(['corrupt', 'corrupt']);
    expect(link.storedAtAck).toEqual([]);
  });

  it('breaks off as well when that happened during the lock check and an earlier sync had stored the chunk', async () => {
    await connect([whole], { dropAtAck: true });
    const endless = Array.from({ length: MAX_UNSTORED_RECORDS + 1 }, (_, i) => encodeBiometric({ recordIndex: i, unixS: T0 + i, heartRate: 60 }));
    const link = await connect([[S, ...endless, E], [E]], { probe: true });
    expect(link.results[0]?.stoppedBy).toBe('corrupt');
    expect(link.storedAtAck).toEqual([]);
  }, 10_000);
});
