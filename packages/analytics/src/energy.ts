import { CADENCE_BRISK_SPM } from './cadence';
import { ALGO, fail, succeed } from './types';
import type { Outcome } from './types';

/**
 * Daily energy expenditure estimate, OpenHoop's own method (parity C).
 *
 * Active minutes: Keytel LR, Lambert EV, Lambert MI, et al. "Prediction of energy expenditure from heart rate
 * monitoring during submaximal exercise." J Sports Sci 2005;23(3):289-297. The sex-specific equations without
 * VO2max, in kJ/min:
 *   male:   -55.0969 + 0.6309 HR + 0.1988 W + 0.2017 A
 *   female: -20.4022 + 0.4472 HR - 0.1263 W + 0.0740 A
 *
 * All other minutes: resting energy from Mifflin MD, St Jeor ST, et al. "A new predictive equation for resting
 * energy expenditure in healthy individuals." Am J Clin Nutr 1990;51(2):241-247, in kcal/day:
 *   10 W + 6.25 H - 5 A + 5 (male) or - 161 (female)
 *
 * A minute is active when its mean heart rate reaches 40 % of heart rate reserve, the lower bound of "moderate"
 * intensity in Garber CE, et al. ACSM position stand, Med Sci Sports Exerc 2011;43(7):1334-1359, and the lower
 * edge of OpenHoop's heart rate zone 1. Keytel was fitted on exercise and its intercept overestimates light
 * activity, so below that bound the heart rate adds nothing. An active minute never counts for less than rest, and
 * minutes without heart rate count rest and steps only. For sex 'other' both equations are averaged.
 *
 * Steps in the minutes that are not active add the net cost of level walking from Moore CC, et al. "Development of a
 * Cadence-based Metabolic Equation for Walking." Med Sci Sports Exerc 2021;53(1):165-173 (235 adults, simple equation):
 *   VO2 = 1.811 + 0.02014 cadence + 0.0007427 cadence^2 mL/kg/min
 * minus the 3.5 mL/kg/min of rest, at 5 kcal per litre of oxygen. The equation was fitted at normal walking speeds, so
 * fewer than 100 steps in a minute count as part of a minute at 100 and more than 143 as 143.
 *
 * Movement without steps, such as cooking or cleaning, adds 8 MET per g of mean wrist motion above 0.03 g, at most 1.5 MET,
 * in worn minutes outside sleep. A minute takes the larger of its steps and its motion, never both. The slope, the floor and
 * the cap were fitted on measured oxygen use of 22 people wearing a wrist sensor (docs/evidence.md); the band's motion is not
 * that sensor's, so the size of this part is the least certain. Carrying and the cost of digestion are not counted.
 */

export type EnergySex = 'female' | 'male' | 'other';

export interface BodyProfile {
  weightKg: number;
  heightCm: number;
  sex: EnergySex;
  ageYears: number;
}

export interface ActiveHrBin {
  bpm: number;
  minutes: number;
}

export interface ActiveMinutes {
  totalMinutes: number;
  measuredMinutes: number;
  thresholdBpm: number;
  activeHr: ActiveHrBin[];
  /** Net oxygen of the steps in minutes that are not active, in mL per kg. */
  walkMlPerKg?: number;
  /** Net oxygen of wrist motion in those minutes, beyond what their steps already count, in mL per kg. */
  moveMlPerKg?: number;
}

export interface EnergyEstimate {
  totalKcal: number;
  restingKcal: number;
  activeKcal: number;
  activeMinutes: number;
}

export const KJ_PER_KCAL = 4.184;
export const MINUTES_PER_DAY = 1440;
export const ACTIVE_HRR_FRACTION = 0.4;
export const ENERGY_MIN_MEASURED_MINUTES = 600;
export const WALK_CADENCE_MAX = 143;
export const KCAL_PER_LITRE_O2 = 5;
export const ENERGY_AGE_RANGE = { min: 18, max: 100 } as const;

const KEYTEL = {
  male: { intercept: -55.0969, hr: 0.6309, weight: 0.1988, age: 0.2017 },
  female: { intercept: -20.4022, hr: 0.4472, weight: -0.1263, age: 0.074 },
} as const;

const ML_PER_KG_PER_MET = 3.5;
const MOORE = { intercept: 1.811, cadence: 0.02014, cadenceSquared: 7.427e-4, rest: ML_PER_KG_PER_MET } as const;
const MOTION = { floorG: 0.03, metPerG: 8, maxMet: 1.5 } as const;

const MIFFLIN_SEX_CONSTANT = { male: 5, female: -161 } as const;

function bySex(sex: EnergySex, male: number, female: number): number {
  if (sex === 'male') return male;
  if (sex === 'female') return female;
  return (male + female) / 2;
}

export function restingKcalPerDay(body: BodyProfile): number {
  const base = 10 * body.weightKg + 6.25 * body.heightCm - 5 * body.ageYears;
  return base + bySex(body.sex, MIFFLIN_SEX_CONSTANT.male, MIFFLIN_SEX_CONSTANT.female);
}

function keytelKj(coefficients: (typeof KEYTEL)['male' | 'female'], hr: number, body: BodyProfile): number {
  return coefficients.intercept + coefficients.hr * hr + coefficients.weight * body.weightKg + coefficients.age * body.ageYears;
}

export function keytelKcalPerMinute(hr: number, body: BodyProfile): number {
  return bySex(body.sex, keytelKj(KEYTEL.male, hr, body), keytelKj(KEYTEL.female, hr, body)) / KJ_PER_KCAL;
}

export function activeThresholdBpm(rest: number, max: number): number | null {
  if (!Number.isFinite(rest) || !Number.isFinite(max) || rest <= 0 || max <= rest) return null;
  return rest + ACTIVE_HRR_FRACTION * (max - rest);
}

export function walkingMlPerKg(stepsPerMinute: number): number {
  if (!Number.isFinite(stepsPerMinute) || stepsPerMinute <= 0) return 0;
  const cadence = Math.min(WALK_CADENCE_MAX, Math.max(CADENCE_BRISK_SPM, stepsPerMinute));
  const net = MOORE.intercept + MOORE.cadence * cadence + MOORE.cadenceSquared * cadence * cadence - MOORE.rest;
  return net * Math.min(1, stepsPerMinute / CADENCE_BRISK_SPM);
}

export function motionMlPerKg(meanMotionG: number): number {
  if (!Number.isFinite(meanMotionG) || meanMotionG <= MOTION.floorG) return 0;
  return Math.min(MOTION.maxMet, MOTION.metPerG * (meanMotionG - MOTION.floorG)) * ML_PER_KG_PER_MET;
}

export function activeMinutes(
  minuteHr: readonly (number | null)[],
  rest: number,
  max: number,
  minuteSteps: readonly (number | null)[] = [],
  minuteMotion: readonly (number | null)[] = [],
): ActiveMinutes | null {
  const threshold = activeThresholdBpm(rest, max);
  if (threshold === null) return null;
  const bins = new Map<number, number>();
  let measured = 0;
  let walk = 0;
  let move = 0;
  minuteHr.forEach((h, k) => {
    const valid = h !== null && Number.isFinite(h);
    if (valid) measured++;
    if (!valid || h < threshold) {
      const steps = walkingMlPerKg(minuteSteps[k] ?? 0);
      walk += steps;
      if (valid) move += Math.max(0, motionMlPerKg(minuteMotion[k] ?? 0) - steps);
      return;
    }
    const bpm = Math.round(h);
    bins.set(bpm, (bins.get(bpm) ?? 0) + 1);
  });
  const activeHr = [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([bpm, minutes]) => ({ bpm, minutes }));
  return {
    totalMinutes: minuteHr.length,
    measuredMinutes: measured,
    thresholdBpm: Math.round(threshold * 10) / 10,
    activeHr,
    ...(walk > 0 ? { walkMlPerKg: Math.round(walk * 10) / 10 } : {}),
    ...(move > 0 ? { moveMlPerKg: Math.round(move * 10) / 10 } : {}),
  };
}

export function isValidBody(body: BodyProfile): boolean {
  return (
    Number.isFinite(body.weightKg) &&
    body.weightKg > 0 &&
    Number.isFinite(body.heightCm) &&
    body.heightCm > 0 &&
    Number.isFinite(body.ageYears) &&
    body.ageYears >= ENERGY_AGE_RANGE.min &&
    body.ageYears <= ENERGY_AGE_RANGE.max &&
    restingKcalPerDay(body) > 0
  );
}

export const WINDOW_MIN_COVERAGE = 0.5;

export function dailyEnergy(minutes: ActiveMinutes | null, body: BodyProfile | null): Outcome<EnergyEstimate> {
  if (body === null || !isValidBody(body)) return fail('no-profile', ALGO.energy);
  if (minutes === null) return fail('missing-signal', ALGO.energy);
  if (minutes.measuredMinutes === 0 || minutes.totalMinutes <= 0) return fail('no-data', ALGO.energy);
  if (minutes.measuredMinutes < ENERGY_MIN_MEASURED_MINUTES) return fail('low-coverage', ALGO.energy);
  return estimate(minutes, body);
}

export function windowEnergy(minutes: ActiveMinutes | null, body: BodyProfile | null): Outcome<EnergyEstimate> {
  if (body === null || !isValidBody(body)) return fail('no-profile', ALGO.energy);
  if (minutes === null) return fail('missing-signal', ALGO.energy);
  if (minutes.measuredMinutes === 0 || minutes.totalMinutes <= 0) return fail('no-data', ALGO.energy);
  if (minutes.measuredMinutes / minutes.totalMinutes < WINDOW_MIN_COVERAGE) return fail('low-coverage', ALGO.energy);
  return estimate(minutes, body);
}

function estimate(minutes: ActiveMinutes, body: BodyProfile): Outcome<EnergyEstimate> {
  const restPerMinute = restingKcalPerDay(body) / MINUTES_PER_DAY;
  let activeKcal = 0;
  let active = 0;
  for (const bin of minutes.activeHr) {
    if (!Number.isFinite(bin.bpm) || !Number.isFinite(bin.minutes) || bin.minutes <= 0) continue;
    active += bin.minutes;
    activeKcal += bin.minutes * Math.max(0, keytelKcalPerMinute(bin.bpm, body) - restPerMinute);
  }
  activeKcal += (((minutes.walkMlPerKg ?? 0) + (minutes.moveMlPerKg ?? 0)) * body.weightKg * KCAL_PER_LITRE_O2) / 1000;
  const restingKcal = restPerMinute * minutes.totalMinutes;
  return succeed(
    { totalKcal: restingKcal + activeKcal, restingKcal, activeKcal, activeMinutes: active },
    minutes.measuredMinutes / minutes.totalMinutes,
    ALGO.energy,
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalAmount(value: unknown): value is number | undefined {
  return value === undefined || (isFiniteNumber(value) && value >= 0);
}

function isActiveHrBin(value: unknown): value is ActiveHrBin {
  if (typeof value !== 'object' || value === null) return false;
  const bin = value as { bpm?: unknown; minutes?: unknown };
  return isFiniteNumber(bin.bpm) && bin.bpm > 0 && isFiniteNumber(bin.minutes) && bin.minutes >= 0;
}

export function parseActiveMinutes(value: unknown): ActiveMinutes | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as { totalMinutes?: unknown; measuredMinutes?: unknown; thresholdBpm?: unknown; activeHr?: unknown; walkMlPerKg?: unknown; moveMlPerKg?: unknown };
  const { totalMinutes, measuredMinutes, thresholdBpm, activeHr, walkMlPerKg, moveMlPerKg } = candidate;
  if (!isFiniteNumber(totalMinutes) || totalMinutes < 0) return null;
  if (!isFiniteNumber(measuredMinutes) || measuredMinutes < 0 || measuredMinutes > totalMinutes) return null;
  if (!isFiniteNumber(thresholdBpm) || thresholdBpm <= 0) return null;
  if (!Array.isArray(activeHr) || !activeHr.every(isActiveHrBin)) return null;
  const binned = activeHr.reduce((sum: number, bin: ActiveHrBin) => sum + bin.minutes, 0);
  if (binned > measuredMinutes) return null;
  if (!isOptionalAmount(walkMlPerKg) || !isOptionalAmount(moveMlPerKg)) return null;
  return {
    totalMinutes,
    measuredMinutes,
    thresholdBpm,
    activeHr: activeHr.map((bin: ActiveHrBin) => ({ bpm: bin.bpm, minutes: bin.minutes })),
    ...(walkMlPerKg === undefined ? {} : { walkMlPerKg }),
    ...(moveMlPerKg === undefined ? {} : { moveMlPerKg }),
  };
}
