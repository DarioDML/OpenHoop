import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Session } from '@openhoop/core';
import { Command, toHex } from '@openhoop/protocol';
import { CALM, ChaosTransport, DAMAGE_KINDS, SPONTANEOUS_EVENT, SCENARIO_NAMES, SPLITTERS, SeededRandom, SimClock, buildScenario, scenarioBand } from '../src/testing/index';
import type { ChaosPlan, ChaosStats, DamageKind, Scenario } from '../src/testing/index';
import { forEachSeed, fuzzSeeds, fuzzTimeout } from './fuzz';
import { TrimWatch, assertArchiveIntact, assertStored, connectAndSync, rowCounts, storeFor, storedRows } from './replayHarness';
import type { Attempt } from './replayHarness';

const FILE = 'packages/sim/test/syncFuzz.test.ts';
const PAGE_RECORDS = 14;
const MAX_CALM_ATTEMPTS = 6;
const NO_DAMAGE: Readonly<Record<DamageKind, number>> = CALM.damage;

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};
beforeAll(() => {
  process.on('unhandledRejection', onUnhandled);
});

const totals: ChaosStats & { runs: number; attempts: number; stops: Record<string, number> } = {
  runs: 0, attempts: 0, stops: {}, frames: 0, damaged: 0, duplicated: 0, reordered: 0, strange: 0, garbage: 0, empty: 0, coalesced: 0, notifications: 0, lostWrites: 0, failedWrites: 0, cuts: 0,
};
afterAll(() => {
  process.off('unhandledRejection', onUnhandled);
  if (process.env['OPENHOOP_FUZZ_REPORT'] !== undefined) console.log(`sync fuzz: ${JSON.stringify(totals)}`);
});

function rate(random: SeededRandom, max: number): number {
  return random.chance(0.4) ? random.unit() * max : 0;
}

function randomPlan(random: SeededRandom): ChaosPlan {
  const damage = { ...NO_DAMAGE };
  for (const kind of DAMAGE_KINDS) damage[kind] = rate(random, 0.02);
  return {
    damage,
    duplicate: rate(random, 0.05),
    lateDuplicate: rate(random, 0.05),
    reorder: rate(random, 0.05),
    strange: 0,
    garbage: rate(random, 0.02),
    emptyNotification: rate(random, 0.1),
    coalesce: rate(random, 0.6),
    splitter: random.pick(SPLITTERS),
    spontaneousEvent: rate(random, 0.03),
    loseWrite: rate(random, 0.1),
    failWrite: rate(random, 0.05),
    cutAfterFrames: random.chance(0.4) ? random.int(1, 400) : null,
  };
}

/** A few minutes out of one of the scenarios, across a half-hour mark so that band events are in it too. */
function shortScenario(random: SeededRandom): Scenario {
  const whole = buildScenario(random.pick(SCENARIO_NAMES), random.int(1, 1_000));
  const marks = Math.floor((whole.nowS - whole.startS) / 1_800) - 1;
  const mark = Math.ceil(whole.startS / 1_800) * 1_800 + random.int(1, marks) * 1_800;
  return { ...whole, startS: mark - random.int(60, 300), nowS: mark + random.int(60, 300) };
}

interface Setup {
  scenario: Scenario;
  recordsPerChunk: number;
  oncePerLink?: boolean;
  plans: readonly ChaosPlan[];
  attempt: (index: number) => { probe: boolean; syncs: number; abortAfterFrames: number | null };
}

const OWN_EVENT_AGE_S = 60;

/** Notes the band's own events from the first history request until the band says it is done. */
class EventWatch {
  seen = new Set<string>();
  private open = false;

  constructor(
    private readonly sent: Set<string>,
    private readonly nowS: () => number,
  ) {}

  readonly onCommand = (frame: Uint8Array): void => {
    if (frame[10] === Command.SEND_HISTORICAL_DATA) this.open = true;
  };

  readonly attach = (session: Session): void => {
    this.seen = new Set();
    this.open = false;
    session.onPacket((packet, raw) => {
      if (packet.kind === 'metadata' && packet.metaName === 'HISTORY_COMPLETE') this.open = false;
      if (packet.kind !== 'event' || packet.event !== SPONTANEOUS_EVENT) return;
      this.sent.add(toHex(raw));
      // The band dates its own events now. An invented frame can be the same kind of event with any date, and a sync leaves out what it cannot believe.
      const own = Math.abs(packet.unixS - this.nowS()) <= OWN_EVENT_AGE_S;
      if (this.open && own) this.seen.add(`${packet.unixS}|${packet.event}|${toHex(packet.payload)}`);
    });
  };
}

async function survive(seed: number, setup: Setup): Promise<void> {
  const { scenario } = setup;
  const random = new SeededRandom(seed).fork(99);
  const clock = new SimClock(scenario.nowS * 1000);
  const target = await storeFor(scenario);
  const watch = new TrimWatch(scenario, target);
  const sent = new Set<string>();
  const events = new EventWatch(sent, () => clock.now() / 1000);
  let framesSeen = 0;
  let abort: { controller: AbortController; after: number } | null = null;
  const band = scenarioBand(scenario, () => clock.now() / 1000, { recordsPerChunk: setup.recordsPerChunk, chunkOncePerLink: setup.oncePerLink === true });
  const link = new ChaosTransport(band, random, clock, {
    beforeWrite: async (frame) => {
      events.onCommand(frame);
      await watch.beforeWrite(frame);
    },
    onSourceFrame: (frame) => {
      sent.add(toHex(frame));
      framesSeen += 1;
      if (abort !== null && framesSeen >= abort.after) abort.controller.abort();
    },
  });
  const note = (attempt: Attempt): void => {
    totals.attempts += 1;
    for (const stop of attempt.linkError === null ? attempt.results.map((r) => r.stoppedBy) : [attempt.linkError.name]) totals.stops[stop] = (totals.stops[stop] ?? 0) + 1;
  };

  for (const [index, plan] of setup.plans.entries()) {
    const { probe, syncs, abortAfterFrames } = setup.attempt(index);
    const controller = new AbortController();
    abort = abortAfterFrames === null ? null : { controller, after: framesSeen + abortAfterFrames };
    link.use(plan);
    const attempt = await clock.run(connectAndSync(link, clock, target, { probe, syncs, signal: controller.signal, onSession: events.attach }));
    note(attempt);
    if (!probe && syncs === 1 && attempt.linkError === null && attempt.results[0]?.stoppedBy === 'complete') {
      const stored = new Set((await storedRows(target, 0, 2 ** 40)).events);
      expect([...events.seen].filter((event) => !stored.has(event))).toEqual([]);
    }
  }

  abort = null;
  link.use(CALM);
  for (let tries = 1; ; tries++) {
    const attempt = await clock.run(connectAndSync(link, clock, target, { onSession: events.attach }));
    note(attempt);
    expect(attempt.linkError).toBeNull();
    if (attempt.results[0]?.stoppedBy === 'complete') break;
    if (tries >= MAX_CALM_ATTEMPTS) throw new Error(`still ${attempt.results[0]?.stoppedBy} after ${tries} undisturbed syncs`);
  }

  const pages = Math.floor((Math.floor(clock.now() / 1000) - scenario.startS + 1) / PAGE_RECORDS);
  const endS = scenario.startS + pages * PAGE_RECORDS;
  expect(watch.provenUntil).toBe(endS);
  await assertStored(scenario, target, scenario.startS, endS);
  if (setup.plans.every((plan) => plan.strange === 0)) {
    expect((await storedRows(target, 0, scenario.startS)).samples).toEqual([]);
    expect((await storedRows(target, endS, 2 ** 40)).samples).toEqual([]);
  }
  await assertArchiveIntact(target, sent);

  const before = await rowCounts(target);
  const again = await clock.run(connectAndSync(link, clock, target));
  expect(again.results[0]?.stoppedBy).toBe('complete');
  expect(await rowCounts(target)).toEqual(before);

  expect(link.listenerErrors).toEqual([]);
  expect(unhandled).toEqual([]);
  expect(band.writesReceived + band.dangerousReceived + band.forbiddenReceived).toBe(0);
  totals.runs += 1;
  for (const key of ['frames', 'damaged', 'duplicated', 'reordered', 'strange', 'garbage', 'empty', 'coalesced', 'notifications', 'lostWrites', 'failedWrites', 'cuts'] as const) totals[key] += link.stats[key];
  await target.store.driver.close();
}

const PLAIN = (): { probe: boolean; syncs: number; abortAfterFrames: number | null } => ({ probe: false, syncs: 1, abortAfterFrames: null });

function single(change: (random: SeededRandom) => Partial<ChaosPlan>): (seed: number) => Promise<void> {
  return (seed) => {
    const random = new SeededRandom(seed);
    return survive(seed, { scenario: shortScenario(random), recordsPerChunk: random.pick([14, 28, 56, 140]), plans: [{ ...CALM, ...change(random) }], attempt: PLAIN });
  };
}

const DISTURBANCES: readonly (readonly [string, (random: SeededRandom) => Partial<ChaosPlan>])[] = [
  ['truncated frames', () => ({ damage: { ...NO_DAMAGE, truncate: 0.02 } })],
  ['bit flips', () => ({ damage: { ...NO_DAMAGE, flipBits: 0.02 } })],
  ['wrong header checksums', () => ({ damage: { ...NO_DAMAGE, headerCrc: 0.02 } })],
  ['wrong body checksums', () => ({ damage: { ...NO_DAMAGE, bodyCrc: 0.02 } })],
  ['wrong lengths', () => ({ damage: { ...NO_DAMAGE, length: 0.02 } })],
  ['duplicate packets', () => ({ duplicate: 0.1, lateDuplicate: 0.1 })],
  ['records out of time order', () => ({ reorder: 0.1, lateDuplicate: 0.05 })],
  ['valid frames with invented contents', () => ({ strange: 0.1 })],
  ['empty notifications', () => ({ emptyNotification: 0.5 })],
  ['noise between frames', () => ({ garbage: 0.02 })],
  ['one-byte notifications', () => ({ splitter: 'oneByte' })],
  ['several frames in one notification', () => ({ coalesce: 0.8, splitter: 'random' })],
  ['events of the band in between', () => ({ spontaneousEvent: 0.1, damage: { ...NO_DAMAGE, bodyCrc: 0.01 } })],
  ['lost and refused writes', () => ({ loseWrite: 0.2, failWrite: 0.1 })],
  ['a lost link', (random) => ({ cutAfterFrames: random.int(1, 300) })],
];

describe('history sync over a bad link', () => {
  it.each(DISTURBANCES)('survives %s', async (name, change) => {
    await forEachSeed(`survives ${name}`, FILE, fuzzSeeds(5), single(change));
  }, fuzzTimeout(120_000));

  it('survives rapid reconnects in the middle of a sync', async () => {
    await forEachSeed('survives rapid reconnects', FILE, fuzzSeeds(6), (seed) => {
      const random = new SeededRandom(seed);
      const plans = Array.from({ length: random.int(5, 12) }, () => ({ ...CALM, splitter: random.pick(SPLITTERS), cutAfterFrames: random.int(1, 60) }));
      return survive(seed, { scenario: shortScenario(random), recordsPerChunk: random.pick([14, 28]), plans, attempt: PLAIN });
    });
  }, fuzzTimeout(120_000));

  it.each([
    { name: 'survives everything at once', seeds: 45, oncePerLink: false },
    { name: 'survives one whole copy per connection', seeds: 25, oncePerLink: true },
  ])('$name', async ({ name, seeds, oncePerLink }) => {
    await forEachSeed(name, FILE, fuzzSeeds(seeds), (seed) => {
      const random = new SeededRandom(seed);
      const plans = Array.from({ length: random.int(1, 4) }, () => randomPlan(random));
      const choices = plans.map(() => ({ probe: random.chance(0.3), syncs: random.int(1, 3), abortAfterFrames: random.chance(0.15) ? random.int(5, 200) : null }));
      return survive(seed, { oncePerLink, scenario: shortScenario(random), recordsPerChunk: random.pick([14, 28, 56, 140]), plans, attempt: (i) => choices[i] ?? PLAIN() });
    });
  }, fuzzTimeout(180_000));
});

describe('the acknowledgement watch itself', () => {
  it('objects when a chunk is acknowledged that is not stored', async () => {
    const scenario = buildScenario('fullNight', 1);
    const target = await storeFor(scenario);
    const watch = new TrimWatch(scenario, target);
    const frame = new Uint8Array(24);
    frame[10] = Command.HISTORICAL_DATA_RESULT;
    frame[12] = 1;
    await expect(watch.beforeWrite(frame)).rejects.toThrow('not stored');
    await target.store.driver.close();
  });
});
