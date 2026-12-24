import {
  ALGO,
  LOAD_MIN_VALID_MINUTES,
  activeMinutes,
  activeThresholdBpm,
  cadenceMinutes,
  dayDose,
  dayStress,
  defaultScaleDose,
  detectWorkoutsV2,
  fail,
  isZoneFloors,
  loadModelFor,
  loadSum,
  loadTrend,
  minuteCadence,
  minuteMeans,
  minuteMotion,
  movingMinutes,
  parseStressDay,
  recoveryEvents,
  sleepProblem,
  spanProblem,
  succeed,
} from '@openhoop/analytics';
import type { Outcome, Sample, StressWindow, ZoneFloors } from '@openhoop/analytics';
import { itemAt } from '@openhoop/protocol/guards';
import { dayNumber } from '../previewSummary';
import { STRESS_HISTORY_DAYS } from '../thresholds';
import type { CadenceRecord, DayRecord, Derived, LoadTrendRecord, MovingRecord, WorkoutRecord } from '../store/types';
import { derive, mean } from './derive';
import type { DayInputs } from './inputs';
import { runSlot } from './shadow';

const BASELINE_DAYS = 14;
const RESTING_HR_FALLBACK = 60;

export type EffortPart = Pick<
  DayRecord,
  | 'load'
  | 'loadSoFar'
  | 'loadValidMinutes'
  | 'zoneSeconds'
  | 'workouts'
  | 'activeMinutes'
  | 'stress'
  | 'loadDose'
  | 'loadMaxHr'
  | 'loadTrend'
  | 'hrRecovery'
  | 'cadence'
  | 'moving'
>;

function restingHrFor(d: DayInputs, restingHrTonight: number | null): number {
  const profileRest = d.profile.restingHr;
  if (profileRest !== null && Number.isFinite(profileRest) && profileRest > 0) return profileRest;
  const recent: number[] = [];
  if (restingHrTonight !== null && Number.isFinite(restingHrTonight)) recent.push(restingHrTonight);
  for (let i = d.history.length - 1; i >= 0 && recent.length < BASELINE_DAYS; i--) {
    const v = itemAt(d.history, i).restingHr.value;
    if (v !== null && Number.isFinite(v)) recent.push(v);
  }
  if (recent.length === 0) return RESTING_HR_FALLBACK;
  recent.reverse();
  return mean(recent);
}

function dailyDoses(history: readonly DayRecord[], key: string, today: number | null): (number | null)[] {
  const last = dayNumber(key);
  const len = history.length;
  if (len === 0) return [today];
  let first = last;
  const dayNums = new Int32Array(len);
  for (let i = 0; i < len; i++) {
    const n = dayNumber(itemAt(history, i).day);
    dayNums[i] = n;
    if (n < first) first = n;
  }
  const span = last - first;
  const out = new Array<number | null>(span + 1);
  for (let i = 0; i < span; i++) out[i] = null;
  for (let i = 0; i < len; i++) {
    const idx = itemAt(dayNums, i) - first;
    if (idx >= 0 && idx < span) out[idx] = itemAt(history, i).loadDose?.value ?? null;
  }
  out[span] = today;
  return out;
}

function sampleZoneSeconds(samples: readonly Sample[], rest: number, max: number, floors: ZoneFloors | null): number[] {
  const z = [0, 0, 0, 0, 0, 0];
  const n = samples.length;
  if (floors !== null) {
    const f0 = floors[0];
    const f1 = floors[1];
    const f2 = floors[2];
    const f3 = floors[3];
    const f4 = floors[4];
    for (let i = 0; i < n; i++) {
      const h = samples[i]?.hr;
      if (h === undefined || h === null || !Number.isFinite(h)) continue;
      let idx = 0;
      if (h >= f0) {
        idx = 1;
        if (h >= f1) {
          idx = 2;
          if (h >= f2) {
            idx = 3;
            if (h >= f3) {
              idx = 4;
              if (h >= f4) idx = 5;
            }
          }
        }
      }
      const seconds = z[idx];
      if (seconds === undefined) throw new RangeError(`no zone ${idx}`);
      z[idx] = seconds + 1;
    }
    return z;
  }
  const reserve = max - rest;
  for (let i = 0; i < n; i++) {
    const h = samples[i]?.hr;
    if (h === undefined || h === null || !Number.isFinite(h)) continue;
    const x = ((h - rest) / reserve) * 100;
    let idx = 0;
    if (x >= 40) {
      idx = 1;
      if (x >= 60) {
        idx = 2;
        if (x >= 70) {
          idx = 3;
          if (x >= 80) {
            idx = 4;
            if (x >= 90) idx = 5;
          }
        }
      }
    }
    const seconds = z[idx];
    if (seconds === undefined) throw new RangeError(`no zone ${idx}`);
    z[idx] = seconds + 1;
  }
  return z;
}

function trendRecord(outcome: ReturnType<typeof loadTrend>): LoadTrendRecord {
  if (!outcome.ok) return { algo: outcome.algo, reason: outcome.reason, fatigue: null, fitness: null, state: null };
  return { algo: outcome.algo, reason: null, fatigue: outcome.value.fatigue, fitness: outcome.value.fitness, state: outcome.value.state };
}

function cadenceRecord(cadence: readonly (number | null)[]): CadenceRecord | null {
  const counted = cadenceMinutes(cadence);
  if (counted.measured === 0) return null;
  return { algo: ALGO.cadence, briskMin: counted.brisk, vigorousMin: counted.vigorous, measuredMin: counted.measured };
}

function movingRecord(motion: readonly (number | null)[], cadence: readonly (number | null)[]): MovingRecord | null {
  const { moving, measured } = movingMinutes(motion, cadence);
  return measured === 0 ? null : { algo: ALGO.moving, minutes: moving, measuredMin: measured };
}

export function effortValues(d: DayInputs, restingHrTonight: number | null): EffortPart {
  const { samples, start, end, calibration } = d;
  const rest = restingHrFor(d, restingHrTonight);
  const minuteHr = minuteMeans(samples, start, end);
  const cadence = minuteCadence(samples, start, end);
  const sleepSpans = d.periods.filter((p) => sleepProblem(p.onset, p.offset) === null).map((p) => ({ start: p.onset, end: p.offset }));
  const motion = minuteMotion(samples, start, end, sleepSpans);
  const model = loadModelFor(d.versions.load.algo);
  const doseWith = (max: number): Outcome<number> => dayDose(minuteHr, rest, max, calibration, model);
  const loadOf = (dose: Outcome<number>): Derived => derive(dose.ok ? succeed(model.loadFromDose(dose.value, calibration), dose.coverage, dose.algo) : dose);
  const maxHr = runSlot(d.slots.maxHr, d.versions.maxHr, { profile: d.profile, year: d.year }, 'maxHr', d.shadow, (max) => {
    const { value, reason } = loadOf(doseWith(max));
    return { value, reason, features: { maxHr: max } };
  });
  const load = derive(runSlot(d.slots.load, d.versions.load, { minuteHr, rest, max: maxHr, calibration }, 'load', d.shadow));
  const counted = loadSum(minuteHr, rest, maxHr, calibration, model);
  const dose: Outcome<number> =
    !Number.isFinite(rest) || !Number.isFinite(maxHr) || maxHr <= rest
      ? fail('missing-signal', model.algo)
      : minuteHr.length === 0 || counted.valid === 0
        ? fail('no-data', model.algo)
        : counted.valid < LOAD_MIN_VALID_MINUTES
          ? fail('low-coverage', model.algo)
          : succeed(counted.sum, counted.valid / minuteHr.length, model.algo);
  const loadDose = derive(dose.ok ? succeed(defaultScaleDose(model, dose.value, calibration), dose.coverage, dose.algo) : dose);
  const loadSoFar =
    load.value === null && counted.valid > 0 && counted.valid < LOAD_MIN_VALID_MINUTES && maxHr > rest
      ? model.loadFromDose(counted.sum, calibration)
      : null;

  const floors = isZoneFloors(d.profile.zoneFloors) ? d.profile.zoneFloors : null;
  const zones: number[] =
    floors !== null || maxHr > rest ? sampleZoneSeconds(samples, rest, maxHr, floors) : [0, 0, 0, 0, 0, 0];
  const auto: WorkoutRecord[] = detectWorkoutsV2(samples, rest, maxHr, floors, sleepSpans).map((w) => ({
    start: w.start,
    end: w.end,
    zoneSeconds: [...w.zoneSeconds],
    avgHr: w.avgHr,
    maxHr: w.maxHr,
    source: 'auto',
    label: null,
    trigger: w.trigger,
    possible: w.possible,
    ...(w.kind === null ? {} : { kind: w.kind }),
  }));
  const manual = (d.existing?.workouts ?? []).filter((w) => w.source === 'manual' && w.start >= start && w.start < end);
  const workouts = [...auto, ...manual].sort((a, b) => a.start - b.start);
  const stressHistory: StressWindow[][] = d.history.slice(-STRESS_HISTORY_DAYS).map((h) => {
    const stored = parseStressDay(h.stress);
    return stored !== null && stored.algo === ALGO.stress ? stored.windows : [];
  });
  const plausible = workouts.filter((w) => spanProblem(w.start, w.end) === null);
  const exercise = [...plausible, ...d.activities];
  const stress = dayStress(samples, { start, end, workouts: exercise, sleep: sleepSpans, activeThresholdBpm: activeThresholdBpm(rest, maxHr) }, stressHistory);

  return {
    load,
    loadSoFar,
    loadValidMinutes: counted.valid,
    zoneSeconds: zones,
    workouts,
    activeMinutes: activeMinutes(minuteHr, rest, maxHr, cadence, motion),
    stress,
    loadDose,
    loadMaxHr: { value: maxHr, reason: null, coverage: null, algo: d.versions.maxHr.algo },
    loadTrend: trendRecord(loadTrend(dailyDoses(d.history, d.key, loadDose.value), d.running)),
    hrRecovery: { algo: ALGO.hrRecovery, events: recoveryEvents(samples, rest, maxHr, floors) },
    cadence: cadenceRecord(cadence),
    moving: movingRecord(motion, cadence),
  };
}
