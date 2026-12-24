import { sha256 } from '@noble/hashes/sha2.js';
import { describe, expect, it } from 'vitest';
import { recomputeDays } from '@openhoop/core';
import type { DayRecord } from '@openhoop/core';
import { GATT, decodeFrame, toHex, validateFrame } from '@openhoop/protocol';
import { CALM, ChaosTransport, SCENARIO_NAMES, SeededRandom, SimClock, TapeTransport, buildScenario, recordTape, scenarioBand, scenarioFrames, tapeFromText, tapeToText } from '../src/testing/index';
import type { Scenario, ScenarioName, TapeEntry } from '../src/testing/index';
import { TrimWatch, assertArchiveIntact, assertStored, connectAndSync, rowCounts, storeFor, storedRows } from './replayHarness';
import type { StoreUnderTest } from './replayHarness';

const SEED = 21;
const PROFILE = { maxHr: 190, birthYear: null, restingHr: null };
const PAGE_RECORDS = 14;

function digest(name: ScenarioName, seed: number): string {
  const hash = sha256.create();
  for (const frame of scenarioFrames(buildScenario(name, seed))) hash.update(frame);
  return toHex(hash.digest());
}

function historyEnd(scenario: Scenario): number {
  return scenario.startS + Math.floor((scenario.nowS - scenario.startS + 1) / PAGE_RECORDS) * PAGE_RECORDS;
}

async function days(scenario: Scenario, { store, deviceId }: StoreUnderTest): Promise<DayRecord[]> {
  return recomputeDays(store, { deviceId, from: scenario.startS, to: scenario.nowS + 1, profile: PROFILE, tzOffsetS: 3_600 });
}

async function replay(name: ScenarioName): Promise<{ scenario: Scenario; target: StoreUnderTest; clock: SimClock }> {
  const scenario = buildScenario(name, SEED);
  const target = await storeFor(scenario);
  const clock = new SimClock(scenario.nowS * 1000);
  const watch = new TrimWatch(scenario, target);
  const band = new ChaosTransport(scenarioBand(scenario, () => clock.now() / 1000), new SeededRandom(SEED), clock, { beforeWrite: watch.beforeWrite });
  band.use({ ...CALM, splitter: 'mtu' });
  const { results, linkError } = await clock.run(connectAndSync(band, clock, target));
  expect(linkError).toBeNull();
  expect(results.map((r) => r.stoppedBy)).toEqual(['complete']);
  expect(band.listenerErrors).toEqual([]);
  expect(clock.now()).toBe(scenario.nowS * 1000);
  expect(watch.provenUntil).toBe(historyEnd(scenario));
  const mainStore = await storedRows(target, 0, 2 ** 40);
  expect(mainStore.samples.length).toBe(results[0]?.samples);
  return { scenario, target, clock };
}

describe('scenario packets', () => {
  it.each(SCENARIO_NAMES.filter((name) => name !== 'bulkCatchUp'))('%s: the same seed gives byte-identical packets, another seed does not', (name) => {
    expect(digest(name, SEED)).toBe(digest(name, SEED));
    expect(digest(name, SEED)).not.toBe(digest(name, SEED + 1));
  });

  it('every packet is a valid frame that decodes to something known', () => {
    for (const name of SCENARIO_NAMES) {
      let checked = 0;
      for (const frame of scenarioFrames(buildScenario(name, SEED), 5)) {
        validateFrame(frame);
        const packet = decodeFrame(frame);
        expect(packet.kind).not.toBe('unknown');
        if (packet.kind === 'record') expect(packet.record.type).toBe('biometric');
        checked += 1;
        if (checked >= 2_000) break;
      }
    }
  });
});

describe('scenario replay through reassembly, decoder, sync and store', () => {
  it('a full night arrives whole and is scored as one main sleep', async () => {
    const { scenario, target } = await replay('fullNight');
    await assertArchiveIntact(target, null);
    const main = (await days(scenario, target)).flatMap((d) => d.sleep.periods).filter((p) => !p.nap);
    expect(main).toHaveLength(1);
    expect(main[0]?.asleepS ?? 0).toBeGreaterThan(6 * 3_600);
    await target.store.driver.close();
  });

  it('a night with wake windows keeps them awake in the store and scores less sleep than the same night without', async () => {
    const { scenario, target } = await replay('fragmentedNight');
    for (const span of scenario.wakeWindows) {
      const rows = await target.store.samplesBetween(target.deviceId, span.from, span.to);
      expect(rows.length).toBe(span.to - span.from);
      expect(rows.every((r) => r.state === 'WAKE')).toBe(true);
    }
    const night = (await days(scenario, target)).flatMap((d) => d.sleep.periods).filter((p) => !p.nap);
    const asleep = night.reduce((sum, p) => sum + (p.asleepS ?? 0), 0);
    const awake = scenario.wakeWindows.reduce((sum, w) => sum + w.to - w.from, 0);
    expect(asleep).toBeGreaterThan(3 * 3_600);
    expect(asleep).toBeLessThan(10 * 3_600 - awake);
    await target.store.driver.close();
  });

  it('a hard training session is found and carries load', async () => {
    const { scenario, target } = await replay('strainSession');
    const [day] = await days(scenario, target);
    const span = scenario.workout;
    if (span === null || day === undefined) throw new Error('expected a workout and a day');
    expect(day.load.value ?? 0).toBeGreaterThan(0);
    expect(day.workouts.some((w) => w.start < span.to && w.end > span.from && (w.maxHr ?? 0) > 165)).toBe(true);
    await target.store.driver.close();
  });

  it('a band-off gap leaves a hole and the wrist events around it', async () => {
    const { scenario, target } = await replay('bandOffGap');
    const span = scenario.bandOff;
    if (span === null) throw new Error('expected a gap');
    expect(await target.store.samplesBetween(target.deviceId, span.from, span.to)).toEqual([]);
    expect(await target.store.samplesBetween(target.deviceId, span.from - 60, span.to + 60)).toHaveLength(120);
    expect((await target.store.eventsOf(target.deviceId, [9, 10])).map((e) => [e.t, e.event])).toEqual([[span.from, 10], [span.to, 9]]);
    await target.store.driver.close();
  });

  it('several days at once arrive whole, and a second sync adds nothing', async () => {
    const { scenario, target, clock } = await replay('bulkCatchUp');
    expect(scenario.nowS - scenario.startS).toBeGreaterThan(2 * 86_400);
    const before = await rowCounts(target);
    const band = new ChaosTransport(scenarioBand(scenario, () => clock.now() / 1000), new SeededRandom(SEED), clock);
    const { results } = await clock.run(connectAndSync(band, clock, target));
    expect(results[0]?.stoppedBy).toBe('complete');
    expect(results[0]?.samples).toBe(before['samples_1hz']);
    expect(await rowCounts(target)).toEqual(before);
    await target.store.driver.close();
  });
});

describe('tapes', () => {
  it('a recording of a disturbed link, kept as text, plays back to the same store', async () => {
    const whole = buildScenario('strainSession', SEED);
    const scenario = { ...whole, startS: whole.nowS - 1_200 };
    const tape: TapeEntry[] = [];
    const live = await storeFor(scenario);
    const clock = new SimClock(scenario.nowS * 1000);
    const chaos = new ChaosTransport(scenarioBand(scenario, () => clock.now() / 1000, { recordsPerChunk: 140 }), new SeededRandom(5), clock);
    const recorded = recordTape(chaos, tape);
    chaos.use({ ...CALM, splitter: 'random', coalesce: 0.3, garbage: 0.01, cutAfterFrames: 400 });
    const first = await clock.run(connectAndSync(recorded, clock, live));
    chaos.use({ ...CALM, splitter: 'smallMtu' });
    const second = await clock.run(connectAndSync(recorded, clock, live));
    expect([...first.results, ...second.results].map((r) => r.stoppedBy)).toEqual(['disconnect', 'complete']);

    const again = await storeFor(scenario);
    const replayClock = new SimClock(scenario.nowS * 1000);
    const player = new TapeTransport(tapeFromText(tapeToText(tape)), () => replayClock.touch());
    await replayClock.run(connectAndSync(player, replayClock, again));
    await replayClock.run(connectAndSync(player, replayClock, again));
    expect(player.finished).toBe(true);
    const rows = await storedRows(again, 0, 2 ** 40);
    expect(rows).toEqual(await storedRows(live, 0, 2 ** 40));
    await assertStored(scenario, again, scenario.startS, scenario.startS + 1_190);
    await live.store.driver.close();
    await again.store.driver.close();
  });

  it('plays a command back as failed when it failed in the recording', async () => {
    const tape: TapeEntry[] = [];
    const scenario = buildScenario('strainSession', SEED);
    const clock = new SimClock(scenario.nowS * 1000);
    const chaos = new ChaosTransport(scenarioBand(scenario, () => clock.now() / 1000), new SeededRandom(SEED), clock);
    const recorded = recordTape(chaos, tape);
    const [found] = await recorded.scan(1_000);
    if (found === undefined) throw new Error('simulated band not found');
    await recorded.connect(found.id);
    chaos.use({ ...CALM, failWrite: 1 });
    await expect(recorded.write('service', GATT.cmdToStrap, Uint8Array.of(1, 2))).rejects.toThrow();
    await recorded.disconnect();
    chaos.use(CALM);
    await expect(recorded.write('service', GATT.cmdToStrap, Uint8Array.of(3))).rejects.toThrow();

    const player = new TapeTransport(tapeFromText(tapeToText(tape)));
    await player.connect('tape');
    await expect(player.write('service', GATT.cmdToStrap, Uint8Array.of(1, 2))).rejects.toThrow('failed in the recording');
    await player.disconnect();
    await expect(player.write('service', GATT.cmdToStrap, Uint8Array.of(3))).rejects.toThrow('failed in the recording');
    expect(player.finished).toBe(true);
  });

  it('refuses text that is not a tape', () => {
    expect(() => tapeFromText('rx data zz')).toThrow('line 1');
    expect(() => tapeFromText('tx 00\nrx other 00')).toThrow('line 2');
  });
});
