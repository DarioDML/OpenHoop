import {
  ALGO,
  LOAD_MIN_VALID_MINUTES,
  activeMinutes,
  activeThresholdBpm,
  dayLoad,
  dayStress,
  detectWorkouts,
  isZoneFloors,
  loadFromSum,
  loadSum,
  minuteMeans,
  parseStressDay,
  zoneSeconds,
} from '@openhoop/analytics';
import type { StressWindow } from '@openhoop/analytics';
import { STRESS_HISTORY_DAYS } from '../thresholds';
import type { DayRecord, Derived, WorkoutRecord } from '../store/types';
import { derive, lastValues, mean } from './derive';
import type { DayInputs } from './inputs';
import { runSlot } from './shadow';

const BASELINE_DAYS = 14;
const RESTING_HR_FALLBACK = 60;

export type EffortPart = Pick<DayRecord, 'load' | 'loadSoFar' | 'loadValidMinutes' | 'zoneSeconds' | 'workouts' | 'activeMinutes' | 'stress'>;

function restingHrFor(d: DayInputs, restingHrTonight: number | null): number {
  const profileRest = d.profile.restingHr;
  if (profileRest !== null && Number.isFinite(profileRest) && profileRest > 0) return profileRest;
  const recent = lastValues([...d.history.map((h) => h.restingHr.value), restingHrTonight], BASELINE_DAYS);
  return recent.length > 0 ? mean(recent) : RESTING_HR_FALLBACK;
}

export function effortValues(d: DayInputs, restingHrTonight: number | null): EffortPart {
  const { samples, start, end, calibration } = d;
  const rest = restingHrFor(d, restingHrTonight);
  const minuteHr = minuteMeans(samples, start, end);
  const loadWith = (max: number): Derived => derive(dayLoad(minuteHr, rest, max, calibration));
  const maxHr = runSlot(d.slots.maxHr, d.versions.maxHr, { profile: d.profile, year: d.year }, 'maxHr', d.shadow, (max) => {
    const { value, reason } = loadWith(max);
    return { value, reason, features: { maxHr: max } };
  });
  const load = loadWith(maxHr);
  const counted = loadSum(minuteHr, rest, maxHr, calibration);
  const loadSoFar =
    load.value === null && counted.valid > 0 && counted.valid < LOAD_MIN_VALID_MINUTES && maxHr > rest
      ? loadFromSum(counted.sum, calibration)
      : null;

  const floors = isZoneFloors(d.profile.zoneFloors) ? d.profile.zoneFloors : null;
  const zones: number[] =
    floors !== null || maxHr > rest ? [...zoneSeconds(samples.map((s) => s.hr), rest, maxHr, floors)] : [0, 0, 0, 0, 0, 0];
  const auto: WorkoutRecord[] = detectWorkouts(samples, rest, maxHr, floors).map((w) => ({
    start: w.start,
    end: w.end,
    zoneSeconds: [...w.zoneSeconds],
    avgHr: w.avgHr,
    maxHr: w.maxHr,
    source: 'auto',
    label: null,
  }));
  const manual = (d.existing?.workouts ?? []).filter((w) => w.source === 'manual' && w.start >= start && w.start < end);
  const workouts = [...auto, ...manual].sort((a, b) => a.start - b.start);
  const stressHistory: StressWindow[][] = d.history.slice(-STRESS_HISTORY_DAYS).map((h) => {
    const stored = parseStressDay(h.stress);
    return stored !== null && stored.algo === ALGO.stress ? stored.windows : [];
  });
  const sleepSpans = d.periods.map((p) => ({ start: p.onset, end: p.offset }));
  const stress = dayStress(samples, { start, end, workouts, sleep: sleepSpans, activeThresholdBpm: activeThresholdBpm(rest, maxHr) }, stressHistory);

  return {
    load,
    loadSoFar,
    loadValidMinutes: counted.valid,
    zoneSeconds: zones,
    workouts,
    activeMinutes: activeMinutes(minuteHr, rest, maxHr),
    stress,
  };
}
