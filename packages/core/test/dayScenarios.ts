import type { Profile } from '@openhoop/analytics';
import { ALGO } from '@openhoop/analytics';
import type { DayRecord, Derived, SampleRow, TzTimeline, WearChange } from '../src/index';
import { blankDay, dayKeyAt } from './dayFactory';
import { awakeSamples, lcg, nightSamples } from './sampleFactory';

const HOUR_S = 3_600;
const DAY_S = 86_400;
const CET_S = HOUR_S;
const CEST_S = 2 * HOUR_S;
const NEW_YORK_S = -5 * HOUR_S;

export interface Stretch {
  /** The offset the wearer's phone had, and with it the one the app recomputed with. */
  tzOffsetS: number;
  /** What the app had noted about the wearer's zones by then; without it, `tzOffsetS` counts for every day. */
  zones?: TzTimeline;
  rows: SampleRow[];
}

export interface ScenarioData {
  /** Synced one after another, each recomputed with its own offset from two days before its first reading, like the app does. */
  stretches: Stretch[];
  history?: DayRecord[];
  wear?: WearChange[];
}

export interface DayScenario {
  name: string;
  /** Makes the readings; a day is 86,400 rows, so they are made when needed. */
  build(): ScenarioData;
}

export const RECOMPUTE_BACK_S = 2 * DAY_S;

export const SCENARIO_PROFILE: Profile = { maxHr: 190, birthYear: 1990, restingHr: null };

interface Night {
  bed: number;
  wake: number;
  seed: number;
  /** Heart rate of a 40-minute workout ten hours after waking. */
  workoutHr?: number;
}

function utc(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day) / 1000;
}

function timeline(deviceId: number, nights: readonly Night[], until: number, naps: readonly { at: number; seconds: number }[] = []): SampleRow[] {
  const out: SampleRow[] = [];
  nights.forEach((night, i) => {
    for (const row of nightSamples(deviceId, night.bed, night.wake - night.bed, { seed: night.seed, tempC: 33.4 + 0.05 * (i % 3) })) out.push(row);
    const next = nights[i + 1]?.bed ?? until;
    const nap = naps.find((n) => n.at > night.wake && n.at < next);
    const counter = out.findLast((r) => r.steps !== null)?.steps ?? 65_000;
    const opts = {
      ...(nap === undefined ? {} : { nap: { offsetS: nap.at - night.wake, durationS: nap.seconds } }),
      ...(night.workoutHr === undefined ? {} : { workout: { offsetS: 10 * HOUR_S, durationS: 2_400, hr: night.workoutHr } }),
    };
    for (const row of awakeSamples(deviceId, night.wake, next - night.wake, opts, counter)) out.push(row);
  });
  return out;
}

/** Nights at the same local clock times, up to half an hour apart, on a wrist in one zone. */
function localNights(firstUtcMidnight: number, count: number, tzOffsetS: number, seed: number, bedH = 23, sleepH = 7.5): Night[] {
  const rand = lcg(seed);
  return Array.from({ length: count }, (_, i) => {
    const bed = firstUtcMidnight + i * DAY_S + (bedH - 24) * HOUR_S - tzOffsetS + Math.round((rand() - 0.5) * 30) * 60;
    return { bed, wake: bed + sleepH * HOUR_S + Math.round((rand() - 0.5) * 30) * 60, seed: seed + i };
  });
}

function measured(value: number, algo: string): Derived {
  return { value, reason: null, coverage: 1, algo };
}

/** Invented earlier days ending the day before index `today`: some flagged, some without a night. */
export function syntheticHistory(deviceId: number, today: number, count: number, seed: number): DayRecord[] {
  const rand = lcg(seed);
  return Array.from({ length: count }, (_, i) => {
    const blank = blankDay(today - count + i, { deviceId });
    const dose = 400 + 2_600 * rand();
    const loaded: Partial<DayRecord> = { load: measured(4 + 10 * rand(), ALGO.load), loadDose: measured(dose, ALGO.load) };
    if (i % 11 === 5) return { ...blank, ...loaded };
    const onset = blank.start - HOUR_S + Math.round(1_800 * rand());
    const asleepS = 25_000 + Math.round(3_000 * rand());
    return {
      ...blank,
      ...loaded,
      sleep: {
        ...blank.sleep,
        periods: [{ onset, offset: onset + 28_000, asleepS, inBedS: 28_001, nap: false, source: 'detected', editId: null }],
        asleepS,
        inBedS: 28_001,
        need: measured(28_000 + 1_500 * rand(), ALGO.sleepNeed),
        debt: measured(Math.round(3_000 * rand()), ALGO.sleepNeed),
        score: measured(65 + 30 * rand(), ALGO.sleepScore),
      },
      hrv: measured(45 + 20 * rand(), ALGO.hrv),
      restingHr: measured(50 + 5 * rand(), ALGO.restingHr),
      respiratoryRate: measured(14 + rand(), ALGO.respiratory),
      skinTempC: measured(33 + 0.5 * rand(), ALGO.skinTemp),
      offNight: { algo: ALGO.offNight, reason: null, flagged: i % 9 === 4, level: 'none', run: 0, signals: [], checks: [] },
    };
  });
}

function utcMidnightAt(index: number): number {
  return Date.parse(`${dayKeyAt(index)}T00:00:00Z`) / 1000;
}

/** Halved beats, dropped seconds and restless minutes, all from one seed. */
function noisy(rows: SampleRow[], seed: number): SampleRow[] {
  const rand = lcg(seed);
  const start = rows[0]?.t ?? 0;
  return rows.map((row) => {
    if (row.state !== 'SLEEP') return row;
    const hour = Math.floor((row.t - start) / HOUR_S);
    const ectopic = hour === 2 && rand() < 0.2;
    const lost = hour === 4 && rand() < 0.5;
    const restless = hour === 5 && row.t % 60 < 12;
    return { ...row, rr: lost ? [] : ectopic ? row.rr.map((ms) => Math.round(ms * 0.55)) : row.rr, motionG: restless ? 0.4 : row.motionG };
  });
}

function offWrist(rows: SampleRow[], from: number, to: number): SampleRow[] {
  return rows.map((row) => (row.t < from || row.t >= to ? row : { ...row, hr: null, rr: [], steps: null, skinTempC: null, spo2Raw: null, state: null, motionG: null }));
}

/** Local bedtimes stay the same; only the offset of the wearer's clock changes, during night `before` or between two nights. */
function clockChange(deviceId: number, firstUtcMidnight: number, from: number, to: number, seed: number, during: boolean): ScenarioData {
  const before = 3;
  const nights = localNights(firstUtcMidnight, 2 * before, 0, seed).map((n, i) => ({
    ...n,
    bed: n.bed - (i < before || (during && i === before) ? from : to),
    wake: n.wake - (i < before ? from : to),
  }));
  const changed = nights[before]?.bed ?? 0;
  const start = { from: nights[0]?.bed ?? 0, offsetS: from };
  const change = { from: during ? firstUtcMidnight + before * DAY_S + HOUR_S : (nights[before - 1]?.wake ?? 0) + 8 * HOUR_S, offsetS: to };
  const rows = timeline(deviceId, nights, (nights[nights.length - 1]?.wake ?? 0) + 10 * HOUR_S);
  return {
    stretches: [
      { tzOffsetS: from, zones: [start], rows: rows.filter((r) => r.t < changed) },
      { tzOffsetS: to, zones: [start, change], rows: rows.filter((r) => r.t >= changed) },
    ],
  };
}

const MAY = utc(2026, 5, 4);
const LATE = 40;

function summer(rows: SampleRow[], extra: Omit<ScenarioData, 'stretches'> = {}): ScenarioData {
  return { stretches: [{ tzOffsetS: CEST_S, rows }], ...extra };
}

function noonOf(day: number): number {
  return MAY + day * DAY_S + 12 * HOUR_S - CEST_S;
}

function wakeOf(nights: readonly Night[]): number {
  return nights[nights.length - 1]?.wake ?? 0;
}

function week(count: number): Night[] {
  return localNights(MAY, 9, CEST_S, 11).slice(0, count).map((n, i) => (i % 3 === 1 ? { ...n, workoutHr: 140 + 4 * i } : n));
}

function threeDays(deviceId: number, naps: readonly { at: number; seconds: number }[] = []): SampleRow[] {
  const nights = localNights(MAY, 3, CEST_S, 21);
  return timeline(deviceId, nights, wakeOf(nights) + 12 * HOUR_S, naps);
}

function afterHistory(deviceId: number, days: number, seed: number): ScenarioData {
  const nights = localNights(utcMidnightAt(LATE), 1, CET_S, 51).map((n) => ({ ...n, workoutHr: 152 }));
  const history = syntheticHistory(deviceId, LATE, days, seed);
  const bed = nights[0]?.bed ?? 0;
  return { stretches: [{ tzOffsetS: CET_S, rows: timeline(deviceId, nights, wakeOf(nights) + 15 * HOUR_S) }], history: history.map((d) => ({ ...d, end: Math.min(d.end, bed) })) };
}

function withGap(deviceId: number): SampleRow[] {
  const before = localNights(MAY, 2, CEST_S, 31);
  const after = localNights(MAY + 6 * DAY_S, 2, CEST_S, 41);
  return [...timeline(deviceId, before, noonOf(1) + 6 * HOUR_S), ...timeline(deviceId, after, noonOf(7) + 6 * HOUR_S)];
}

function bandOff(deviceId: number): ScenarioData {
  const from = noonOf(1);
  const to = from + 5 * HOUR_S;
  const rows = threeDays(deviceId);
  return summer(offWrist(rows, from, to), {
    wear: [
      { t: rows[0]?.t ?? 0, phase: 'on' },
      { t: from, phase: 'off' },
      { t: to, phase: 'on' },
    ],
  });
}

/** One second in ten is gone, and twenty minutes of the first afternoon. */
function secondsLost(deviceId: number): ScenarioData {
  const rand = lcg(121);
  const rows = threeDays(deviceId).filter((r) => rand() >= 0.1 && (r.t < noonOf(0) || r.t >= noonOf(0) + 1_200));
  return summer(rows, { wear: [{ t: rows[0]?.t ?? 0, phase: 'on' }] });
}

export function dayScenarios(deviceId: number): DayScenario[] {
  const days = (count: number, hours: number): SampleRow[] => timeline(deviceId, week(count), wakeOf(week(count)) + hours * HOUR_S);
  const secondBed = localNights(MAY, 3, CEST_S, 21)[1]?.bed ?? 0;
  return [
    { name: 'day 1, no history', build: () => summer(days(1, 14)) },
    { name: 'nine days from nothing', build: () => summer(days(9, 14)) },
    { name: 'seven earlier days', build: () => afterHistory(deviceId, 7, 5) },
    { name: 'thirty earlier days', build: () => afterHistory(deviceId, 30, 6) },
    { name: 'forty earlier days', build: () => afterHistory(deviceId, 40, 7) },
    { name: 'noisy beats', build: () => summer(noisy(days(2, 8), 61)) },
    {
      name: 'asleep before midnight and after it',
      build: () => summer(timeline(deviceId, [...localNights(MAY, 1, CEST_S, 71, 21), ...localNights(MAY + DAY_S, 1, CEST_S, 72, 25.5)], noonOf(1) + 8 * HOUR_S)),
    },
    { name: 'clocks go forward', build: () => clockChange(deviceId, utc(2026, 3, 26), CET_S, CEST_S, 81, true) },
    { name: 'clocks go back', build: () => clockChange(deviceId, utc(2026, 10, 22), CEST_S, CET_S, 91, true) },
    { name: 'flight west over six hours', build: () => clockChange(deviceId, utc(2026, 2, 10), CET_S, NEW_YORK_S, 101, false) },
    { name: 'flight east over six hours', build: () => clockChange(deviceId, utc(2026, 2, 10), NEW_YORK_S, CET_S, 111, false) },
    { name: 'two naps', build: () => summer(threeDays(deviceId, [{ at: noonOf(0) + HOUR_S, seconds: 2_700 }, { at: noonOf(1) + 2 * HOUR_S, seconds: 5_400 }])) },
    { name: 'days without readings', build: () => summer(withGap(deviceId)) },
    { name: 'band off for an afternoon', build: () => bandOff(deviceId) },
    { name: 'readings missing within a night', build: () => summer(threeDays(deviceId).filter((r) => Math.floor((r.t - secondBed) / 1_800) !== 5)) },
    { name: 'seconds lost here and there', build: () => secondsLost(deviceId) },
  ];
}
