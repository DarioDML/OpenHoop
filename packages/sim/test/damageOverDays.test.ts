import { describe, expect, it } from 'vitest';
import { DAMAGED_DAYS_BEFORE_SKIP, DAMAGED_SYNCS_BEFORE_SKIP, clockTrusted, loadSkippedHistory, rememberClockRestart, syncBandClock } from '@openhoop/core';
import type { Session, SyncStop } from '@openhoop/core';
import type { HistoryCopy, SimBand } from '../src/index';
import { CALM, ChaosTransport, SPLITTERS, SeededRandom, SimClock, buildScenario, scenarioBand } from '../src/testing/index';
import type { ChaosPlan, Scenario } from '../src/testing/index';
import { forEachSeed, fuzzSeeds, fuzzTimeout } from './fuzz';
import { TrimWatch, assertStored, connectAndSync, storeFor } from './replayHarness';
import type { Attempt, StoreUnderTest } from './replayHarness';

const FILE = 'packages/sim/test/damageOverDays.test.ts';
const HOUR_MS = 3_600_000;
const DAY_S = 86_400;
const PAGE_RECORDS = 14;
const CHUNK = 280;
const RESTARTED_BAND_S = 5_000;
const LONGEST_RESTART_S = 10 * DAY_S;

/** A few minutes of wear, after which the band is off for as long as the test goes on. */
function minutesOfWear(seed: number, lengthS: number): Scenario {
  const whole = buildScenario('fullNight', seed);
  const startS = whole.startS + 7_200;
  const nowS = startS + lengthS;
  const worn = (t: number): boolean => t < LONGEST_RESTART_S || (t >= startS && t <= nowS);
  return {
    ...whole,
    startS,
    nowS,
    timeline: { second: (s, t) => (worn(t) ? whole.timeline.second(s, t) : null), frames: (t) => (worn(t) ? whole.timeline.frames(t) : []) },
  };
}

type Fate = 'whole' | 'damaged' | 'missing';

class Days {
  readonly stops: SyncStop[] = [];
  private failed = { syncs: 0, days: new Set<number>() };

  private constructor(
    readonly target: StoreUnderTest,
    readonly clock: SimClock,
    readonly watch: TrimWatch,
    readonly band: SimBand,
    readonly link: ChaosTransport,
  ) {}

  static async open(scenario: Scenario, opts: { fate: (record: number, sent: HistoryCopy) => Fate; unreadable?: readonly number[]; oncePerLink?: boolean; recordsPerChunk?: number; seed?: number; knownUntilS?: number }): Promise<Days> {
    const target = await storeFor(scenario);
    const clock = new SimClock(scenario.nowS * 1000);
    const unreadable = new Set((opts.unreadable ?? []).map((record) => scenario.startS + record));
    const watch = new TrimWatch(scenario, target, unreadable, () => days.assertGivenUpInTime(), opts.knownUntilS);
    const band = scenarioBand(scenario, () => clock.now() / 1000, {
      recordsPerChunk: opts.recordsPerChunk ?? CHUNK,
      chunkOncePerLink: opts.oncePerLink === true,
      faults: { historyRecord: opts.fate },
    });
    const link = new ChaosTransport(band, new SeededRandom(opts.seed ?? 1), clock, { beforeWrite: watch.beforeWrite });
    const days = new Days(target, clock, watch, band, link);
    return days;
  }

  private today(): number {
    return Math.floor(this.clock.now() / 1000 / DAY_S);
  }

  private assertGivenUpInTime(): void {
    expect(this.failed.syncs + 1).toBeGreaterThanOrEqual(DAMAGED_SYNCS_BEFORE_SKIP);
    expect(new Set([...this.failed.days, this.today()]).size).toBeGreaterThanOrEqual(DAMAGED_DAYS_BEFORE_SKIP);
    this.failed = { syncs: 0, days: new Set() };
  }

  async sync(waitHours = 0): Promise<Attempt> {
    this.clock.advance(waitHours * HOUR_MS);
    const attempt = await this.clock.run(connectAndSync(this.link, this.clock, this.target, { beforeSync: (session) => this.setClock(session) }));
    const stop = attempt.results[0]?.stoppedBy;
    if (stop !== undefined) this.stops.push(stop);
    if (stop === 'corrupt') {
      this.failed.syncs += 1;
      this.failed.days.add(this.today());
    }
    expect(this.link.listenerErrors).toEqual([]);
    return attempt;
  }

  /** What the app does before a sync when the band clock is off. */
  private async setClock(session: Session): Promise<void> {
    if (clockTrusted(session.clockOffsetS())) return;
    const nowMs = this.clock.now();
    await syncBandClock(session, nowMs, { beforeSet: (offsetS) => rememberClockRestart(this.target.store, this.target.deviceId, offsetS, Math.floor(nowMs / 1000)) });
  }

  async skippedParts(): Promise<number> {
    return (await loadSkippedHistory(this.target.store, this.target.deviceId))?.parts ?? 0;
  }

  close(): Promise<void> {
    return this.target.store.driver.close();
  }
}

describe.each([
  { band: 'a band that sends a chunk again on request', oncePerLink: false },
  { band: 'a band that then repeats only the end of the chunk', oncePerLink: true },
])('damage over several days, with $band', ({ oncePerLink }) => {
  const scenario = minutesOfWear(5, 900);

  it('stores everything when the next connection brings the chunk whole', async () => {
    const days = await Days.open(scenario, { oncePerLink, fate: (record, { link }) => (record === 60 && link === 1 ? 'damaged' : 'whole') });
    await days.sync();
    expect(days.stops).toEqual(['corrupt']);
    expect(days.watch.provenUntil).toBe(scenario.startS);
    await days.sync(5);
    expect(days.stops).toEqual(['corrupt', 'complete']);
    await assertStored(scenario, days.target, scenario.startS, scenario.nowS - PAGE_RECORDS);
    expect(await days.skippedParts()).toBe(0);
    await days.close();
  });

  it('gives a part up in the fourth sync on the third day and keeps its good records', async () => {
    const unreadable = [60, 61, 200];
    const days = await Days.open(scenario, { oncePerLink, unreadable, fate: (record) => (unreadable.includes(record) ? 'damaged' : 'whole') });
    for (const wait of [0, 1, 24, 24]) await days.sync(wait);
    expect(days.stops).toEqual(['corrupt', 'corrupt', 'corrupt', 'complete']);
    await assertStored(scenario, days.target, scenario.startS, scenario.nowS - PAGE_RECORDS, new Set(unreadable.map((record) => scenario.startS + record)));
    expect(await days.skippedParts()).toBe(1);
    await days.close();
  });

  it('does not take a part of a chunk for the whole when the rest stays away on that connection', async () => {
    const fate = (record: number, { link, copy }: HistoryCopy): Fate => (link > 1 || record >= CHUNK ? 'whole' : copy === 1 ? (record === 30 ? 'damaged' : 'whole') : record > 100 ? 'missing' : 'whole');
    const days = await Days.open(scenario, { oncePerLink, fate });
    await days.sync();
    expect(days.stops).toEqual(['corrupt']);
    expect(days.watch.provenUntil).toBe(scenario.startS);
    await days.sync(2);
    expect(days.stops).toEqual(['corrupt', 'complete']);
    await assertStored(scenario, days.target, scenario.startS, scenario.nowS - PAGE_RECORDS);
    await days.close();
  });

  it('counts from the start for a later part once the first part came through', async () => {
    const later = CHUNK + 40;
    const fate = (record: number, { link }: HistoryCopy): Fate => (record === later || (record === 60 && link <= 3) ? 'damaged' : 'whole');
    const days = await Days.open(scenario, { oncePerLink, unreadable: [later], fate });
    for (const wait of [0, 24, 24, 24, 24, 24]) await days.sync(wait);
    expect(days.stops).toEqual(['corrupt', 'corrupt', 'corrupt', 'corrupt', 'corrupt', 'corrupt']);
    expect(days.watch.provenUntil).toBe(scenario.startS + CHUNK);
    await days.sync(24);
    expect(days.stops.at(-1)).toBe('complete');
    expect(await days.skippedParts()).toBe(1);
    await days.close();
  });

  it('keeps the count and the real times when the band restarts in the middle', async () => {
    const wornUntil = scenario.startS + 1_500;
    const longer = { ...minutesOfWear(5, 1_500), nowS: scenario.nowS };
    const days = await Days.open(longer, { oncePerLink, unreadable: [1_000], knownUntilS: wornUntil + 1, fate: (record) => (record === 1_000 ? 'damaged' : 'whole') });
    const { store, deviceId } = days.target;
    await days.sync();
    await days.sync(1 / 6);
    days.clock.advance(60_000);
    const restartedAt = Math.floor(days.clock.now() / 1000);
    days.band.restartClock(RESTARTED_BAND_S);
    await days.sync(1 / 9);
    await days.sync(24);
    expect(days.stops).toEqual(['complete', 'corrupt', 'corrupt', 'corrupt']);
    const storedBefore = (await store.samplesBetween(deviceId, 0, scenario.nowS + 10 * DAY_S)).length;
    expect(storedBefore).toBeLessThan(1_000);
    await days.sync(24);
    expect(days.stops.at(-1)).toBe('complete');
    const times = (await store.samplesBetween(deviceId, 0, scenario.nowS + 10 * DAY_S)).map((row) => row.t);
    const worn = Array.from({ length: wornUntil - scenario.startS + 1 }, (_, i) => scenario.startS + i).filter((t) => t !== scenario.startS + 1_000);
    expect(times.filter((t) => t <= wornUntil)).toEqual(worn);
    expect(times.filter((t) => t > wornUntil)).toEqual(Array.from({ length: 400 }, (_, i) => restartedAt + 1 + i));
    expect(await days.skippedParts()).toBe(1);
    await days.close();
  });
});

function roughLink(random: SeededRandom): ChaosPlan {
  const some = (max: number): number => (random.chance(0.4) ? random.unit() * max : 0);
  return {
    ...CALM,
    splitter: random.pick(SPLITTERS),
    duplicate: some(0.05),
    emptyNotification: some(0.1),
    coalesce: some(0.6),
    spontaneousEvent: some(0.02),
    loseWrite: some(0.05),
    cutAfterFrames: random.chance(0.2) ? random.int(1, 900) : null,
  };
}

const MAX_SYNCS = 60;

describe('damage over several days, at random', () => {
  it('gives up no more than what cannot be read, and not too soon', async () => {
    await forEachSeed('gives up no more than', FILE, fuzzSeeds(6), async (seed) => {
      const random = new SeededRandom(seed);
      const lengthS = random.int(400, 1_200);
      const scenario = minutesOfWear(random.int(1, 1_000), lengthS);
      const readable = Math.floor((lengthS + 1) / PAGE_RECORDS) * PAGE_RECORDS;
      const unreadable = Array.from({ length: random.int(1, 4) }, () => random.int(0, readable - 1));
      const passing = random.int(0, readable - 1);
      const passingLinks = random.int(0, 3);
      const fate = (record: number, { link }: HistoryCopy): Fate => (unreadable.includes(record) || (record === passing && link <= passingLinks) ? 'damaged' : 'whole');
      const days = await Days.open(scenario, { unreadable, fate, seed, oncePerLink: random.chance(0.5), recordsPerChunk: random.pick([140, 280, 560]) });
      let done = false;
      for (let i = 0; !done; i++) {
        if (i >= MAX_SYNCS) throw new Error(`not complete after ${MAX_SYNCS} syncs: ${days.stops.join(' ')}`);
        days.link.use(i < MAX_SYNCS / 2 ? roughLink(random) : CALM);
        const attempt = await days.sync(random.int(1, 30));
        done = attempt.linkError === null && attempt.results[0]?.stoppedBy === 'complete';
      }
      await assertStored(scenario, days.target, scenario.startS, scenario.startS + readable, new Set(unreadable.map((record) => scenario.startS + record)));
      expect(await days.skippedParts()).toBeGreaterThan(0);
      await days.close();
    });
  }, fuzzTimeout(120_000));
});
