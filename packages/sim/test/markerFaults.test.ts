import { beforeAll, describe, expect, it } from 'vitest';
import { loadSkippedHistory } from '@openhoop/core';
import type { Session } from '@openhoop/core';
import { decodeFrame } from '@openhoop/protocol';
import { CALM, ChaosTransport, SeededRandom, SimClock, buildScenario, scenarioBand } from '../src/testing/index';
import type { FrameFault, Scenario } from '../src/testing/index';
import { noteDamagedPart } from '../../core/src/damagedHistory';
import { forEachSeed, fuzzSeeds, fuzzTimeout } from './fuzz';
import { TrimWatch, assertStored, connectAndSync, storeFor } from './replayHarness';

const FILE = 'packages/sim/test/markerFaults.test.ts';
const PAGE_RECORDS = 14;
const CHUNK_FRAMES = PAGE_RECORDS + 2;
const CHUNKS = 3;
const MAX_CALM_ATTEMPTS = 6;
const DAY_S = 86_400;

function threeChunks(): Scenario {
  const whole = buildScenario('fullNight', 3);
  const startS = whole.startS + 7_300;
  return { ...whole, startS, nowS: startS + CHUNKS * PAGE_RECORDS - 1 };
}

const scenario = threeChunks();
/** The end markers of the chunks, to tell the store which one failed on earlier days. */
const endTokens: Uint8Array[] = [];

interface Case {
  oncePerLink: boolean;
  probe: boolean;
  syncs: number;
  /** This chunk came damaged on three earlier days, so the app gives up on what stays damaged in it now. */
  damagedForDays: number | null;
  faults: ReadonlyMap<number, FrameFault>;
}

/** Dated apart from the history, because a live record and a history record of the same second share a row. */
const LIVE: FrameFault = { kind: 'live', unixS: scenario.startS - 60 };

const PLAIN: Case = { oncePerLink: false, probe: false, syncs: 1, damagedForDays: null, faults: new Map() };

function describeFault([at, fault]: readonly [number, FrameFault]): string {
  const how = 'after' in fault ? ` after ${fault.after}` : 'before' in fault ? ` by ${fault.before}` : '';
  return `${fault.kind} frame ${at}${how}`;
}

function describeCase({ oncePerLink, probe, syncs, damagedForDays, faults }: Case): string {
  const known = damagedForDays === null ? '' : `, chunk ${damagedForDays} damaged for days`;
  return `${[...faults].map(describeFault).join(', ')}; ${oncePerLink ? 'a chunk only once per connection' : 'a chunk again on request'}, ${probe ? 'lock check first' : 'no lock check'}, ${syncs} syncs${known}`;
}

/**
 * One connection with the faults, then undisturbed ones until all is read. Before the band hears an acknowledgement, every
 * record that ever arrived intact must be in the store, and one that never did only passes with a newly recorded skip.
 */
async function run(test: Case, onFrame?: (frame: Uint8Array) => void): Promise<void> {
  const clock = new SimClock(scenario.nowS * 1000);
  const target = await storeFor(scenario);
  try {
    const { store, deviceId } = target;
    const damagedToken = test.damagedForDays === null ? undefined : endTokens[test.damagedForDays];
    for (let day = 3; damagedToken !== undefined && day > 0; day--) await noteDamagedPart(store, deviceId, damagedToken, scenario.nowS - day * DAY_S);
    const neverIntact = new Set(Array.from({ length: CHUNKS * PAGE_RECORDS }, (_, i) => scenario.startS + i));
    const onSession = (session: Session): void => {
      session.onPacket((packet) => {
        if (packet.kind === 'record' && packet.packetType === 47) neverIntact.delete(packet.unixS);
      });
    };
    let givesUp = false;
    let skips = 0;
    const watch = new TrimWatch(scenario, target, neverIntact, () => (givesUp = true));
    const beforeWrite = async (frame: Uint8Array): Promise<void> => {
      await watch.beforeWrite(frame);
      if (!givesUp) return;
      givesUp = false;
      const parts = (await loadSkippedHistory(store, deviceId))?.parts ?? 0;
      if (parts <= skips) throw new Error('acknowledged a chunk with records that never arrived whole, without recording that they were given up');
      skips = parts;
    };
    const band = scenarioBand(scenario, () => clock.now() / 1000, { recordsPerChunk: PAGE_RECORDS, chunkOncePerLink: test.oncePerLink });
    const link = new ChaosTransport(band, new SeededRandom(1), clock, onFrame === undefined ? { beforeWrite } : { beforeWrite, onSourceFrame: onFrame });
    link.use({ ...CALM, faults: test.faults });
    await clock.run(connectAndSync(link, clock, target, { probe: test.probe, syncs: test.syncs, onSession }));
    link.use(CALM);
    for (let tries = 1; ; tries++) {
      const [result] = (await clock.run(connectAndSync(link, clock, target, { onSession }))).results;
      if (result?.stoppedBy === 'complete') break;
      if (tries >= MAX_CALM_ATTEMPTS) throw new Error(`still ${result?.stoppedBy} after ${tries} undisturbed syncs`);
    }
    expect(link.listenerErrors).toEqual([]);
    expect(watch.provenUntil).toBeGreaterThanOrEqual(scenario.nowS + 1);
    await assertStored(scenario, target, scenario.startS, scenario.nowS + 1, neverIntact);
    if (test.damagedForDays === null) expect(neverIntact.size).toBe(0);
  } catch (error) {
    throw new Error(`${describeCase(test)}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  } finally {
    await target.store.driver.close();
  }
}

beforeAll(async () => {
  await run(PLAIN, (frame) => {
    const packet = decodeFrame(frame);
    if (packet.kind === 'metadata' && packet.endToken !== undefined && endTokens.length < CHUNKS) endTokens.push(packet.endToken);
  });
  expect(endTokens).toHaveLength(CHUNKS);
});

const FAULTS: readonly FrameFault[] = [
  { kind: 'damage' },
  { kind: 'lose' },
  LIVE,
  { kind: 'early', before: 1 },
  { kind: 'early', before: 5 },
  ...[1, 2, 7].map((after): FrameFault => ({ kind: 'delay', after })),
  ...[1, 2, 7, CHUNK_FRAMES - 1, CHUNK_FRAMES + 4].map((after): FrameFault => ({ kind: 'repeat', after })),
];

describe.each([
  { band: 'a band that sends a chunk again on request', oncePerLink: false },
  { band: 'a band that then repeats only the end of the chunk', oncePerLink: true },
])('one fault at every place, with $band', ({ oncePerLink }) => {
  it.each([
    { name: 'without a lock check', probe: false },
    { name: 'after a lock check', probe: true },
  ])('loses nothing $name', async ({ probe }) => {
    const failures: string[] = [];
    for (let at = 0; at < 2 * CHUNK_FRAMES + 1; at++) {
      for (const fault of FAULTS) {
        const test = { ...PLAIN, oncePerLink, probe, faults: new Map([[at, fault]]) };
        await run(test).catch((error: unknown) => failures.push(error instanceof Error ? error.message : String(error)));
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);
});

const KINDS = ['damage', 'damage', 'damage', 'repeat', 'repeat', 'lose', 'lose', 'delay', 'early', 'live'] as const;

function anyFault(random: SeededRandom): FrameFault {
  const kind = random.pick(KINDS);
  if (kind === 'live') return LIVE;
  if (kind === 'early') return { kind, before: random.int(1, 6) };
  return kind === 'repeat' || kind === 'delay' ? { kind, after: random.int(1, 2 * CHUNK_FRAMES) } : { kind };
}

/** Faults close to each other, more often on a start or an end than on a record, and sometimes in every copy of the chunk. */
function closeFaults(random: SeededRandom): ReadonlyMap<number, FrameFault> {
  const faults = new Map<number, FrameFault>();
  const near = random.int(0, 3 * CHUNK_FRAMES);
  for (let i = random.int(2, 5); i > 0; i--) {
    const at = Math.max(0, random.chance(0.6) ? Math.round(near / CHUNK_FRAMES) * CHUNK_FRAMES + random.int(-1, 1) : near + random.int(-6, 6));
    const fault = anyFault(random);
    for (let copy = random.chance(0.3) ? 3 : 0; copy >= 0; copy--) faults.set(at + copy * CHUNK_FRAMES, fault);
  }
  if (random.chance(0.1)) for (let i = random.int(1, PAGE_RECORDS); i > 0; i--) faults.set(CHUNK_FRAMES + i, { kind: 'lose' });
  return faults;
}

function randomCase(random: SeededRandom): Case {
  return {
    oncePerLink: random.chance(0.5),
    probe: random.chance(0.5),
    syncs: random.int(1, 3),
    damagedForDays: random.chance(0.4) ? random.int(0, CHUNKS - 1) : null,
    faults: closeFaults(random),
  };
}

function each(from: number, to: number, fault: FrameFault): [number, FrameFault][] {
  return Array.from({ length: to - from + 1 }, (_, i) => [from + i, fault]);
}

const DAMAGE: FrameFault = { kind: 'damage' };
const LOSE: FrameFault = { kind: 'lose' };
const LATE_START: [number, FrameFault][] = [[0, { kind: 'delay', after: 1 }], [1, DAMAGE]];

describe('orders that once made the band erase what was not stored', () => {
  it.each<{ name: string; test: Partial<Case>; faults: [number, FrameFault][] }>([
    { name: 'a start repeated during the lock check', test: { probe: true, oncePerLink: true }, faults: [[0, { kind: 'repeat', after: 3 }]] },
    { name: 'damage before a late start', test: {}, faults: LATE_START },
    { name: 'damage before a late start during the lock check', test: { probe: true, oncePerLink: true }, faults: LATE_START },
    { name: 'only the start and end after a lock check that brought it all', test: { probe: true }, faults: each(17, 30, LOSE) },
    { name: 'the rest of a chunk in a second sync', test: { syncs: 2 }, faults: [[15, LOSE], ...each(17, 20, LOSE)] },
    { name: 'a repeat that ends before the records that were damaged', test: {}, faults: [...each(10, 14, DAMAGE), [31, { kind: 'early', before: 5 }]] },
    { name: 'giving up on a record that the lock check brought', test: { probe: true, damagedForDays: 0 }, faults: [[18, DAMAGE], [34, DAMAGE], [50, DAMAGE]] },
  ])('$name', async ({ test, faults }) => {
    await run({ ...PLAIN, ...test, faults: new Map(faults) });
  });
});

describe('several faults close together', () => {
  it('lose nothing', async () => {
    await forEachSeed('lose nothing', FILE, fuzzSeeds(600), (seed) => run(randomCase(new SeededRandom(seed))));
  }, fuzzTimeout(120_000));
});
