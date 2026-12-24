import { describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, DEFAULT_CALIBRATION, LOAD_MIN_VALID_MINUTES, READINESS_CALIBRATING_NIGHTS, READINESS_NIGHTS } from '@openhoop/analytics';
import type { DayRecord, DeviceRow, TzTimeline } from '../src/index';
import { explainDays, openStore, recomputeDays, serializeTzTimeline, tzTimelineKey } from '../src/index';
import { computeDays } from '../src/engine/index';
import type { ComputeDaysInput, ComputedDay } from '../src/engine/index';
import { samplesFromRows } from '../src/engine/samples';
import { RECOMPUTE_BACK_S, SCENARIO_PROFILE, dayScenarios, syntheticHistory } from './dayScenarios';
import type { ScenarioData, Stretch } from './dayScenarios';
import { openStrictDriver } from './strictDriver';

const DEVICE_ID = 1;
const SCENARIOS = new Map(dayScenarios(DEVICE_ID).map((s) => [s.name, s]));
const DEVICE: Omit<DeviceRow, 'id'> = { bleId: 'AA:BB:CC', name: 'Band', model: '5.0', firmware: null, serial: 'SN1', ownerSince: null, configSnapshot: null };

function scenario(name: string): ScenarioData {
  const found = SCENARIOS.get(name);
  if (found === undefined) throw new Error(`no scenario ${name}`);
  return found.build();
}

function zonesOf({ zones, tzOffsetS }: Stretch): TzTimeline {
  return zones ?? [{ from: 0, offsetS: tzOffsetS }];
}

function inputOf(name: string, extra: Partial<ComputeDaysInput> = {}): ComputeDaysInput {
  const { stretches, history, wear } = scenario(name);
  const last = stretches[stretches.length - 1];
  if (last === undefined) throw new Error('no stretch');
  return {
    deviceId: DEVICE_ID,
    samples: samplesFromRows(stretches.flatMap((s) => s.rows)),
    profile: SCENARIO_PROFILE,
    zones: zonesOf(last),
    ...(history === undefined ? {} : { history }),
    ...(wear === undefined ? {} : { wear }),
    ...extra,
  };
}

function at(days: readonly ComputedDay[], index: number): ComputedDay {
  const day = days.at(index);
  if (day === undefined) throw new Error(`no day ${index}`);
  return day;
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

describe('computeDays', () => {
  it.each(['nine days from nothing', 'forty earlier days', 'noisy beats', 'two naps', 'days without readings', 'band off for an afternoon', 'seconds lost here and there', 'clocks go forward', 'clocks go back', 'flight west over six hours', 'flight east over six hours'])(
    '%s: gives the days the store pipeline stores',
    async (name) => {
      const input = inputOf(name);
      const { stretches, history = [], wear = [] } = scenario(name);
      const rows = stretches.flatMap((s) => s.rows);
      const store = await openStore(openStrictDriver());
      try {
        const { id } = await store.upsertDevice(DEVICE);
        for (const day of history) await store.replaceDay(day);
        await store.insertSamples(rows);
        const events = wear.map(({ t, phase }) => ({ deviceId: id, t, event: phase === 'on' ? 9 : 10, name: 'WRIST', payloadHex: '' }));
        const syncState = { deviceId: id, lastEndToken: null, lastSyncAt: null, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
        await store.commitHistory([], { events, console: [], syncState });
        await store.setSetting(tzTimelineKey(id), serializeTzTimeline(input.zones));
        const opts = { deviceId: id, from: rows[0]?.t ?? 0, to: (rows.at(-1)?.t ?? 0) + 1, profile: SCENARIO_PROFILE, tzOffsetS: 0 };
        const recomputed = await recomputeDays(store, opts);
        const days = computeDays(input);
        expect(days.map((d) => d.record)).toEqual(recomputed);
        expect(days.flatMap((d) => d.stages)).toEqual(await store.sleepStagesBetween(id, opts.from, opts.to));
        expect(await explainDays(store, opts)).toEqual(days.map(({ record, breakdown }) => ({ record, breakdown })));
      } finally {
        await store.driver.close();
      }
    },
  );

  it('leaves out readings dated after the phone time, like the pipeline', async () => {
    const input = inputOf('nine days from nothing');
    const first = input.samples[0]?.t ?? 0;
    const nowS = first + 4 * 86_400 + 43_200;
    const cut = computeDays({ ...input, samples: input.samples.filter((s) => s.t <= nowS + 120) });
    const days = computeDays({ ...input, nowS });
    expect(days).toEqual(cut);
    expect(days.length).toBeLessThan(computeDays(input).length);
    expect(computeDays({ ...input, nowS: first - 1_000 })).toEqual([]);
    const store = await openStore(openStrictDriver());
    try {
      const { id } = await store.upsertDevice(DEVICE);
      await store.insertSamples(scenario('nine days from nothing').stretches.flatMap((s) => s.rows));
      const opts = { deviceId: id, from: 0, to: Number.MAX_SAFE_INTEGER, profile: SCENARIO_PROFILE, tzOffsetS: 7_200 };
      expect(await recomputeDays(store, { ...opts, nowS })).toEqual(days.map((d) => d.record));
      expect(await recomputeDays(store, { ...opts, nowS: first - 1_000 })).toEqual([]);
    } finally {
      await store.driver.close();
    }
  });

  it('gives nothing without readings', () => {
    expect(computeDays({ ...inputOf('two naps'), samples: [] })).toEqual([]);
  });

  it('does not change what it is given, and gives the same again', () => {
    const input = inputOf('forty earlier days');
    const before = JSON.stringify(input);
    const once = computeDays(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(computeDays(input)).toEqual(once);
  });

  it('gives a day the same values alone as among the others', () => {
    const input = inputOf('nine days from nothing');
    const all = computeDays(input);
    for (const index of [8, 3, 5]) {
      const day = at(all, index);
      const alone = computeDays({ ...input, from: day.record.end - 1, history: all.slice(0, index).map((d) => d.record) });
      expect(alone[0]).toEqual(day);
    }
  });

  it('uses only the days before the first computed one from the history', () => {
    const input = inputOf('nine days from nothing');
    const all = computeDays(input);
    const day = at(all, 4);
    const [again] = computeDays({ ...input, from: day.record.end - 1, history: all.map((d) => d.record) });
    expect(again).toEqual(day);
  });

  it('reads the wall clock of its argument: the same readings on another offset end up on other dates', () => {
    const input = inputOf('day 1, no history');
    expect(computeDays(input).map((d) => d.record.day)).toEqual(['2026-05-04']);
    expect(computeDays({ ...input, zones: [{ from: 0, offsetS: -10 * 3_600 }] }).map((d) => d.record.day)).toContain('2026-05-03');
  });
});

describe('breakdown of a day', () => {
  const week = computeDays(inputOf('nine days from nothing'));

  it('day 1: says what is there and what each missing value waits for', () => {
    const { record, breakdown } = at(week, 0);
    expect(breakdown.sleep.need).toEqual({ totalMs: record.sleep.need.value === null ? null : record.sleep.need.value * 1000, baselineMs: DEFAULT_CALIBRATION.sleepBaselineMs, debtMs: 0, strainMs: 0, napMs: 0, load: 0 });
    expect(breakdown.sleep.needFrom).toBeNull();
    expect(breakdown.sleep.consistency).toMatchObject({ outcome: { ok: false, reason: 'needs-history' }, neededNights: 2, onsetDeviationMin: null });
    expect(breakdown.sleep.consistency?.nights).toHaveLength(1);
    expect(breakdown.sleep.bank).toMatchObject({ outcome: { ok: false, reason: 'needs-history' }, neededNights: 7 });
    expect(breakdown.hrv.value.value).not.toBeNull();
    expect(breakdown.hrv.trend).toMatchObject({ outcome: { ok: false, reason: 'needs-history' }, weekNights: 1, referenceNights: 0, reference: null });
    expect(breakdown.readiness).toMatchObject({ value: { value: null, reason: 'needs-history' }, calibrating: true, completeNights: 0, neededNights: READINESS_CALIBRATING_NIGHTS });
    expect(breakdown.readiness.score).toMatchObject({ nights: { given: 0, used: 0, needed: READINESS_CALIBRATING_NIGHTS }, components: null, spread: null });
    expect(breakdown.load.rest).toEqual({ bpm: record.restingHr.value, source: 'nights', nights: 1 });
    expect(breakdown.load.max).toEqual({ bpm: 190, algo: ALGO.maxHr });
    expect(breakdown.load.trend).toMatchObject({ outcome: { ok: false, reason: 'needs-history' }, days: 1, neededDays: 28 });
  });

  it('scores Readiness from the eighth day, when seven nights lie behind it', () => {
    expect(week.map((d) => d.breakdown.readiness.score?.nights.used)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(week.map((d) => d.record.readiness.value !== null)).toEqual([false, false, false, false, false, false, false, true, true]);
  });

  it('the parts of every value add up to the value', () => {
    for (const { record, breakdown } of week) {
      const { sleep, hrv, readiness, load } = breakdown;
      const { need, score } = sleep;
      if (need === null || score?.parts === null || score?.parts === undefined) throw new Error('no night');
      expect(need.baselineMs + need.debtMs + need.strainMs - need.napMs).toBeCloseTo((record.sleep.need.value ?? 0) * 1000, 6);
      const { intercept, ratioPenalty, consistencyPoints, raw } = score.parts;
      expect(intercept - ratioPenalty + consistencyPoints).toBe(raw);
      expect(record.sleep.score.value).toBe(Math.min(100, Math.max(0, raw)));
      if (sleep.bank.outcome.ok) expect(sum(sleep.bank.nights.map((n) => n.contributionS))).toBeCloseTo(record.sleep.bank?.value ?? Number.NaN, 6);

      const accepted = (hrv.night?.windows ?? []).filter((w) => w.rejected === null);
      expect(accepted).toHaveLength(hrv.night?.acceptedWindows ?? -1);
      const sorted = accepted.map((w) => w.rmssd ?? Number.NaN).sort((a, b) => a - b);
      const middle = ((sorted[Math.floor((sorted.length - 1) / 2)] ?? Number.NaN) + (sorted[Math.ceil((sorted.length - 1) / 2)] ?? Number.NaN)) / 2;
      expect(record.hrv.value).toBe(middle);

      expect(sum(load.zones.map((z) => z.minutes))).toBe(load.dose.validMinutes);
      expect(sum(load.zones.map((z) => z.dose))).toBeCloseTo(load.dose.sum, 6);
      expect(load.dose.validMinutes).toBe(record.loadValidMinutes);
      if (load.dose.outcome.ok) expect(load.dose.sum).toBe(record.loadDose?.value);

      const { components, outcome, spread } = readiness.score ?? {};
      if (outcome?.ok !== true || components === null || components === undefined || spread === null || spread === undefined) continue;
      const parts = [components.hrv, components.sleep, components.rhr];
      expect(sum(parts.map((p) => p.weighted)) / spread).toBeCloseTo(outcome.value.z, 12);
      expect(50 + sum(parts.map((p) => p.contribution))).toBeCloseTo(record.readiness.value ?? Number.NaN, 9);
      for (const p of parts) expect(p.weighted).toBeCloseTo(p.weight * (p.z ?? Number.NaN), 12);
    }
  });

  it('carries the need of the next night from the day before', () => {
    for (let i = 1; i < week.length; i++) {
      const before = at(week, i - 1).record;
      const { need, needFrom } = at(week, i).breakdown.sleep;
      expect(needFrom).toBe(before.day);
      expect(need?.load).toBe(before.load.value);
      expect(need?.debtMs).toBe(Math.round((before.sleep.debt.value ?? 0) * 1000));
    }
  });

  it.each([
    ['seven earlier days', 7],
    ['thirty earlier days', 30],
    ['forty earlier days', 40],
  ])('%s: counts which nights the baseline used and which it left out', (name, count) => {
    const history = syntheticHistory(DEVICE_ID, 40, count, 1);
    const [day] = computeDays(inputOf(name));
    const readiness = day?.breakdown.readiness;
    const withNight = history.filter((_, i) => i % 11 !== 5).length;
    const flagged = history.filter((_, i) => i % 11 !== 5 && i % 9 === 4).length;
    expect(readiness?.completeNights).toBe(withNight);
    expect(readiness?.score?.nights).toEqual({ given: withNight, unusable: 0, flagged, tooOld: Math.max(0, withNight - flagged - READINESS_NIGHTS), used: Math.min(READINESS_NIGHTS, withNight - flagged), needed: READINESS_CALIBRATING_NIGHTS });
    expect(day?.record.readiness.value === null).toBe(withNight - flagged < READINESS_CALIBRATING_NIGHTS);
  });

  it('gives the HRV trend and Load trend their baselines after forty days', () => {
    const day = at(computeDays(inputOf('forty earlier days')), -1);
    const { trend } = day.breakdown.hrv;
    expect(trend).toMatchObject({ meanLn: day.record.hrvTrend?.meanLn, weekNights: day.record.hrvTrend?.nights, referenceNights: day.record.hrvTrend?.referenceNights });
    expect(trend.flaggedNights).toBeGreaterThan(0);
    expect(trend.emptyNights).toBeGreaterThan(0);
    const load = at(computeDays(inputOf('thirty earlier days')), -1).breakdown.load.trend;
    expect(load).toMatchObject({ outcome: { ok: true }, neededDays: 28 });
    expect(load.measuredDays).toBeGreaterThanOrEqual(load.neededMeasuredDays);
  });

  it('noisy beats: names the reason of every window left out', () => {
    const input = inputOf('noisy beats');
    const reasons = (days: readonly ComputedDay[]): Set<string | null> => new Set(at(days, 0).breakdown.hrv.night?.windows.map((w) => w.rejected));
    const current = computeDays(input);
    expect(reasons(current)).toEqual(new Set([null, 'restless', 'too-few-beats']));
    const night = at(current, 0).breakdown.hrv.night;
    expect(night?.beats.kept).toBeLessThan(night?.beats.total ?? 0);
    expect(1 - (night?.beats.kept ?? 0) / (night?.beats.total ?? 1)).toBe(at(current, 0).record.hrvBeatsRejected?.value);
    const first = computeDays({ ...input, choices: { hrv: CANDIDATE_ALGO.hrvV1 } });
    expect(at(first, 0).breakdown.hrv.value.algo).toBe(CANDIDATE_ALGO.hrvV1);
    expect(reasons(first)).not.toContain('restless');
  });

  it('eight minutes missing within a night: shows the gap, the windows it cost and the time that does not count as worn', () => {
    const input = inputOf('day 1, no history');
    const first = input.samples[0]?.t ?? 0;
    const samples = input.samples.filter((s) => s.t < first + 10_800 || s.t >= first + 11_280);
    const { record, breakdown } = at(computeDays({ ...input, samples, wear: [{ t: first, phase: 'on' }] }), 0);
    const night = breakdown.sleep.night;
    const gap = { start: first + 10_800, end: first + 11_280 };
    expect(breakdown.gaps).toEqual([gap]);
    expect(night?.offset).toBeGreaterThan(gap.end);
    const lost = breakdown.hrv.night?.windows.filter((w) => w.rejected === 'missing-seconds') ?? [];
    expect(lost.length).toBeGreaterThan(0);
    for (const w of lost) expect(w.end > gap.start && w.start < gap.end).toBe(true);
    expect(record.worn?.value).toBe(record.end - record.start - 480);
  });

  it('a day without a night explains itself', () => {
    const day = computeDays(inputOf('band off for an afternoon', { samples: samplesFromRows(scenario('two naps').stretches[0]?.rows.filter((r) => r.state === 'WAKE') ?? []) }))[0];
    expect(day?.breakdown.sleep).toMatchObject({ value: { value: null, reason: 'no-sleep' }, night: null, need: null, consistency: null, score: null });
    expect(day?.breakdown.hrv).toMatchObject({ value: { reason: 'no-sleep' }, night: null });
    expect(day?.breakdown.readiness).toMatchObject({ value: { reason: 'no-sleep' }, score: null });
  });

  it('a night moved away from all measured sleep gives the same reason in the value and its breakdown', () => {
    const input = inputOf('day 1, no history');
    const night = at(computeDays(input), 0).breakdown.sleep.night;
    if (night === null) throw new Error('no night');
    const onset = night.offset + 2 * 3_600;
    const edit = { id: 1, targetOnset: night.onset, targetOffset: night.offset, onset, offset: onset + 6 * 3_600, removed: false };
    const { hrv } = at(computeDays({ ...input, edits: [edit] }), -1).breakdown;
    expect(hrv.value).toMatchObject({ value: null, reason: 'missing-signal' });
    expect(hrv.night).toMatchObject({ outcome: { ok: false, reason: 'missing-signal' }, acceptedWindows: 0 });
  });

  it('a short day says how many minutes its Load still needs', () => {
    const input = inputOf('day 1, no history');
    const until = (input.samples[0]?.t ?? 0) + 9 * 3_600;
    const { load } = at(computeDays({ ...input, samples: input.samples.filter((s) => s.t < until) }), -1).breakdown;
    expect(load.value).toMatchObject({ value: null, reason: 'low-coverage' });
    expect(load.dose).toMatchObject({ validMinutes: 540, neededMinutes: LOAD_MIN_VALID_MINUTES, outcome: { ok: false } });
    expect(load.soFar).not.toBeNull();
  });

  it('explains the version that is in use', () => {
    const input = inputOf('forty earlier days');
    const choices = { readiness: CANDIDATE_ALGO.readiness, load: CANDIDATE_ALGO.load };
    const { breakdown } = at(computeDays({ ...input, choices }), -1);
    expect(breakdown.readiness.score?.outcome.algo).toBe(CANDIDATE_ALGO.readiness);
    expect(breakdown.readiness.score?.components?.hrv).toMatchObject({ sd: null, z: null });
    expect(breakdown.load.dose.outcome.algo).toBe(CANDIDATE_ALGO.load);
  });
});

function daysAsSynced(name: string): DayRecord[] {
  const { stretches } = scenario(name);
  const days: DayRecord[] = [];
  for (const stretch of stretches) {
    const { rows } = stretch;
    const samples = samplesFromRows(stretches.flatMap((s) => s.rows).filter((r) => r.t <= (rows.at(-1)?.t ?? 0)));
    const computed = computeDays({ deviceId: DEVICE_ID, samples, from: (rows[0]?.t ?? 0) - RECOMPUTE_BACK_S, history: days, profile: SCENARIO_PROFILE, zones: zonesOf(stretch) }).map((d) => d.record);
    const first = computed[0]?.day ?? '';
    days.splice(days.filter((d) => d.day < first).length, days.length, ...computed);
  }
  return days;
}

describe('days across time zones and breaks', () => {
  it.each(['clocks go forward', 'clocks go back', 'flight west over six hours', 'flight east over six hours'])('%s: unchanged local bedtimes keep their Sleep consistency', (name) => {
    for (const day of daysAsSynced(name).slice(-3)) expect(day.sleep.consistency.value).toBeGreaterThan(90);
  });

  it('days before the clocks went back keep the offset they were lived in when the app recomputes after the change', () => {
    const days = daysAsSynced('clocks go back');
    expect(days.map((d) => d.tzOffsetS)).toEqual([7_200, 7_200, 7_200, 3_600, 3_600, 3_600]);
  });

  it('shows the clock each bed time and wake time was judged by', () => {
    const night = at(computeDays(inputOf('clocks go back')), 3).breakdown.sleep.consistency?.nights.at(-1);
    expect(night).toMatchObject({ onsetTzS: 7_200, offsetTzS: 3_600 });
  });

  it('the first night after four days without readings carries no debt or Load from before them', () => {
    const days = computeDays(inputOf('days without readings'));
    const { need, needFrom } = at(days, days.findIndex((d) => d.record.day === '2026-05-10')).breakdown.sleep;
    expect(needFrom).toBeNull();
    expect(need).toMatchObject({ debtMs: 0, load: 0, strainMs: 0, totalMs: DEFAULT_CALIBRATION.sleepBaselineMs });
  });
});
