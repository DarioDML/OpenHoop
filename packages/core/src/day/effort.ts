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
  isZoneFloors,
  loadModelFor,
  loadSum,
  loadTrend,
  minuteCadence,
  minuteMeans,
  parseStressDay,
  recoveryEvents,
  sleepProblem,
  spanProblem,
  succeed,
  zoneSeconds,
} from '@openhoop/analytics';
import type { Outcome, StressWindow } from '@openhoop/analytics';
import { dayNumber } from '../previewSummary';
import { STRESS_HISTORY_DAYS } from '../thresholds';
import type { CadenceRecord, DayRecord, Derived, LoadTrendRecord, WorkoutRecord } from '../store/types';
import { derive, lastValues, mean } from './derive';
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
>;

function restingHrFor(d: DayInputs, restingHrTonight: number | null): number {
  const profileRest = d.profile.restingHr;
  if (profileRest !== null && Number.isFinite(profileRest) && profileRest > 0) return profileRest;
  const recent = lastValues([...d.history.map((h) => h.restingHr.value), restingHrTonight], BASELINE_DAYS);
  return recent.length > 0 ? mean(recent) : RESTING_HR_FALLBACK;
}

function dailyDoses(history: readonly DayRecord[], key: string, today: number | null): (number | null)[] {
  const last = dayNumber(key);
  const byDay = new Map<number, number | null>();
  for (const h of history) byDay.set(dayNumber(h.day), h.loadDose?.value ?? null);
  let first = last;
  for (const n of byDay.keys()) if (n < first) first = n;
  const out: (number | null)[] = [];
  for (let n = first; n < last; n++) out.push(byDay.get(n) ?? null);
  out.push(today);
  return out;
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

export function effortValues(d: DayInputs, restingHrTonight: number | null): EffortPart {
  const { samples, start, end, calibration } = d;
  const rest = restingHrFor(d, restingHrTonight);
  const minuteHr = minuteMeans(samples, start, end);
  const cadence = minuteCadence(samples, start, end);
  const model = loadModelFor(d.versions.load.algo);
  const doseWith = (max: number): Outcome<number> => dayDose(minuteHr, rest, max, calibration, model);
  const loadOf = (dose: Outcome<number>): Derived => derive(dose.ok ? succeed(model.loadFromDose(dose.value, calibration), dose.coverage, dose.algo) : dose);
  const maxHr = runSlot(d.slots.maxHr, d.versions.maxHr, { profile: d.profile, year: d.year }, 'maxHr', d.shadow, (max) => {
    const { value, reason } = loadOf(doseWith(max));
    return { value, reason, features: { maxHr: max } };
  });
  const load = derive(runSlot(d.slots.load, d.versions.load, { minuteHr, rest, max: maxHr, calibration }, 'load', d.shadow));
  const dose = doseWith(maxHr);
  const loadDose = derive(dose.ok ? succeed(defaultScaleDose(model, dose.value, calibration), dose.coverage, dose.algo) : dose);
  const counted = loadSum(minuteHr, rest, maxHr, calibration, model);
  const loadSoFar =
    load.value === null && counted.valid > 0 && counted.valid < LOAD_MIN_VALID_MINUTES && maxHr > rest
      ? model.loadFromDose(counted.sum, calibration)
      : null;

  const floors = isZoneFloors(d.profile.zoneFloors) ? d.profile.zoneFloors : null;
  const zones: number[] =
    floors !== null || maxHr > rest ? [...zoneSeconds(samples.map((s) => s.hr), rest, maxHr, floors)] : [0, 0, 0, 0, 0, 0];
  const sleepSpans = d.periods.filter((p) => sleepProblem(p.onset, p.offset) === null).map((p) => ({ start: p.onset, end: p.offset }));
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
    activeMinutes: activeMinutes(minuteHr, rest, maxHr, cadence),
    stress,
    loadDose,
    loadMaxHr: { value: maxHr, reason: null, coverage: null, algo: d.versions.maxHr.algo },
    loadTrend: trendRecord(loadTrend(dailyDoses(d.history, d.key, loadDose.value), d.running)),
    hrRecovery: { algo: ALGO.hrRecovery, events: recoveryEvents(samples, rest, maxHr, floors) },
    cadence: cadenceRecord(cadence),
  };
}
