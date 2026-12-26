import { DEFAULT_CALIBRATION } from './calibration';
import type { Calibration } from './calibration';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from './types';
import type { Outcome } from './types';
import { zoneIndex } from './zones';
import type { ZoneFloors } from './zones';

export const LOAD_MAX = 21;
export const LOAD_MIN_VALID_MINUTES = 600;
export const LOAD_HR_HEADROOM_BPM = 3;

export const SIGMOID_LOAD_RESERVE_FLOOR = 0.3;
export const SIGMOID_LOAD_PEAK_RATE = 16;
export const SIGMOID_LOAD_WIDTH = 0.15;
export const SIGMOID_LOAD_DOSE_DIVISOR = 691_200;
export const SIGMOID_LOAD_K = 150;
const MINUTE_S = 60;

export const LOAD_DISPLAY_MAX = 100;

/** Whole-number display scale for a stored day load. */
export function toDisplayLoadOrNull(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value <= 0) return 0;
  if (value >= LOAD_MAX) return LOAD_DISPLAY_MAX;
  return Math.round((value * LOAD_DISPLAY_MAX) / LOAD_MAX);
}

export function referenceHr(h: number, rest: number, max: number, c: Calibration = DEFAULT_CALIBRATION): number {
  const span = c.loadReferenceMaxBpm - c.loadReferenceRestBpm;
  return c.loadReferenceRestBpm + ((h - rest) * span) / (max - rest);
}

export interface LoadSum {
  sum: number;
  valid: number;
}

export function minuteLoadTerm(h: number, rest: number, max: number, c: Calibration = DEFAULT_CALIBRATION): number {
  const ref = referenceHr(Math.min(h, max + LOAD_HR_HEADROOM_BPM), rest, max, c);
  return ref >= c.loadThresholdBpm ? Math.exp(c.loadRate * (ref - c.loadPivotBpm)) : 0;
}

export function loadFromSum(sum: number, c: Calibration = DEFAULT_CALIBRATION): number {
  return Math.min(LOAD_MAX, Math.max(0, c.loadScale * Math.max(0, sum) ** c.loadExponent));
}

export function sumFromLoad(load: number, c: Calibration = DEFAULT_CALIBRATION): number {
  if (!Number.isFinite(load) || load <= 0) return 0;
  return (Math.min(LOAD_MAX, load) / c.loadScale) ** (1 / c.loadExponent);
}

export function sigmoidReserve(h: number, rest: number, max: number): number {
  const span = max + LOAD_HR_HEADROOM_BPM - rest;
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, (h - rest) / span));
}

export function sigmoidLoadRate(h: number, rest: number, max: number): number {
  const reserve = sigmoidReserve(h, rest, max);
  if (reserve <= SIGMOID_LOAD_RESERVE_FLOOR) return 0;
  return SIGMOID_LOAD_PEAK_RATE / (Math.exp((1 - reserve) / SIGMOID_LOAD_WIDTH) + 1);
}

export function sigmoidMinuteDose(h: number, rest: number, max: number): number {
  return (MINUTE_S * sigmoidLoadRate(h, rest, max)) / SIGMOID_LOAD_DOSE_DIVISOR;
}

export function sigmoidLoadFromDose(dose: number): number {
  if (Number.isNaN(dose) || dose <= 0) return 0;
  return Math.min(LOAD_MAX, LOAD_MAX * (1 - Math.exp(-SIGMOID_LOAD_K * dose)));
}

export function doseFromSigmoidLoad(load: number): number {
  if (!Number.isFinite(load) || load <= 0) return 0;
  if (load >= LOAD_MAX) return Number.POSITIVE_INFINITY;
  return -Math.log(1 - load / LOAD_MAX) / SIGMOID_LOAD_K;
}

export interface LoadModel {
  algo: string;
  minuteTerm(h: number, rest: number, max: number, c: Calibration): number;
  loadFromDose(dose: number, c: Calibration): number;
  doseFromLoad(load: number, c: Calibration): number;
}

export const DSE_LOAD_MODEL: LoadModel = {
  algo: ALGO.load,
  minuteTerm: minuteLoadTerm,
  loadFromDose: loadFromSum,
  doseFromLoad: sumFromLoad,
};

export const SIGMOID_LOAD_MODEL: LoadModel = {
  algo: CANDIDATE_ALGO.load,
  minuteTerm: (h, rest, max) => sigmoidMinuteDose(h, rest, max),
  loadFromDose: (dose) => sigmoidLoadFromDose(dose),
  doseFromLoad: (load) => doseFromSigmoidLoad(load),
};

export const LOAD_MODELS: readonly LoadModel[] = [DSE_LOAD_MODEL, SIGMOID_LOAD_MODEL];

export function loadModelFor(algo: string | null | undefined): LoadModel {
  return LOAD_MODELS.find((m) => m.algo === algo) ?? DSE_LOAD_MODEL;
}

export function defaultScaleDose(model: LoadModel, dose: number, c: Calibration = DEFAULT_CALIBRATION): number {
  return model === DSE_LOAD_MODEL ? dose : sumFromLoad(model.loadFromDose(dose, c), c);
}

export function loadSum(
  minuteHr: readonly (number | null)[],
  rest: number,
  max: number,
  c: Calibration = DEFAULT_CALIBRATION,
  model: LoadModel = DSE_LOAD_MODEL,
): LoadSum {
  let valid = 0;
  let sum = 0;
  for (const h of minuteHr) {
    if (h === null || !Number.isFinite(h)) continue;
    valid++;
    sum += model.minuteTerm(h, rest, max, c);
  }
  return { sum, valid };
}

export interface DoseBreakdown {
  outcome: Outcome<number>;
  rest: number;
  max: number;
  /** The dose of the measured minutes, also when they are too few for an outcome. */
  sum: number;
  validMinutes: number;
  totalMinutes: number;
  neededMinutes: number;
}

function doseOutcome(rest: number, max: number, { sum, valid }: LoadSum, minutes: number, algo: string): Outcome<number> {
  if (!Number.isFinite(rest) || !Number.isFinite(max) || max <= rest) return fail('missing-signal', algo);
  if (minutes === 0 || valid === 0) return fail('no-data', algo);
  if (valid < LOAD_MIN_VALID_MINUTES) return fail('low-coverage', algo);
  return succeed(sum, valid / minutes, algo);
}

export function explainDayDose(
  minuteHr: readonly (number | null)[],
  rest: number,
  max: number,
  c: Calibration = DEFAULT_CALIBRATION,
  model: LoadModel = DSE_LOAD_MODEL,
): DoseBreakdown {
  const counted = loadSum(minuteHr, rest, max, c, model);
  return {
    outcome: doseOutcome(rest, max, counted, minuteHr.length, model.algo),
    rest,
    max,
    sum: counted.sum,
    validMinutes: counted.valid,
    totalMinutes: minuteHr.length,
    neededMinutes: LOAD_MIN_VALID_MINUTES,
  };
}

export function dayDose(
  minuteHr: readonly (number | null)[],
  rest: number,
  max: number,
  c: Calibration = DEFAULT_CALIBRATION,
  model: LoadModel = DSE_LOAD_MODEL,
): Outcome<number> {
  return explainDayDose(minuteHr, rest, max, c, model).outcome;
}

export interface ZoneDose {
  zone: number;
  minutes: number;
  dose: number;
}

/** Where a day's dose came from: measured minutes and dose per heart-rate zone, 0 to 5. */
export function doseByZone(
  minuteHr: readonly (number | null)[],
  rest: number,
  max: number,
  floors: ZoneFloors | null = null,
  c: Calibration = DEFAULT_CALIBRATION,
  model: LoadModel = DSE_LOAD_MODEL,
): ZoneDose[] {
  const zones: ZoneDose[] = [0, 1, 2, 3, 4, 5].map((zone) => ({ zone, minutes: 0, dose: 0 }));
  if (!(max > rest)) return zones;
  for (const h of minuteHr) {
    if (h === null || !Number.isFinite(h)) continue;
    const at = zones[zoneIndex(h, rest, max, floors)];
    if (at === undefined) continue;
    at.minutes++;
    at.dose += model.minuteTerm(h, rest, max, c);
  }
  return zones;
}

export function dayLoad(
  minuteHr: readonly (number | null)[],
  rest: number,
  max: number,
  c: Calibration = DEFAULT_CALIBRATION,
  model: LoadModel = DSE_LOAD_MODEL,
): Outcome<number> {
  return loadOutcome(dayDose(minuteHr, rest, max, c, model), c, model);
}

export function loadOutcome(dose: Outcome<number>, c: Calibration = DEFAULT_CALIBRATION, model: LoadModel = DSE_LOAD_MODEL): Outcome<number> {
  return dose.ok ? succeed(model.loadFromDose(dose.value, c), dose.coverage, model.algo) : dose;
}
