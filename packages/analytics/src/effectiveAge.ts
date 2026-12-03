/**
 * Body age as an effective age, OpenHoop's own method (parity C).
 *
 * Spiegelhalter D. "How old are you, really? Communicating chronic risk through 'effective age' of your body and
 * organs." BMC Med Inform Decis Mak 2016;16:104. The yearly risk of dying rises about 10 % with each year of age
 * (fairly constant between 30 and 95, so the conversion is less certain under 30). A hazard ratio r for death from
 * any cause is therefore worth t = ln(r) / ln(1.1) ≈ 10 ln(r) years. Effects of several exposures may be added
 * "provided the exposures are clearly distinct".
 *
 * Each exposure has one published dose-response for all-cause mortality. Between published points the hazard ratio is
 * interpolated on the log scale; outside them it stays flat, so nothing is extrapolated. Years are counted against a
 * reference person who meets the target, so meeting every target gives your own age. The studies are observational:
 * the years say how a value compares, not what changing it will do.
 *
 * Sleep duration: Yin J, et al. "Relationship of sleep duration with all-cause mortality and cardiovascular events."
 * J Am Heart Assoc 2017;6(9):e005947: relative risk 1.06 per hour below 7 hours. No excess above 7 hours is counted:
 * with sleep measured by a wrist device, 8 hours or more carried none (Saint-Maurice PF, et al. Sleep
 * 2024;47(3):zsad312). The curve stops at 4 hours.
 *
 * Sleep regularity: Windred DP, et al. "Sleep regularity is a stronger predictor of mortality risk than sleep
 * duration." Sleep 2024;47(1):zsad253, fully adjusted model, by fifths of the Sleep Regularity Index (Phillips AJK,
 * et al. Sci Rep 2017;7:3216): 1.00, 0.80, 0.75, 0.72, 0.70 for 2.46-71.65, 71.65-78.56, 78.56-83.16, 83.17-87.31 and
 * 87.32-98.53. Each inner fifth is placed at the middle of its range. The outer fifths have no published centre and are
 * placed at 65 and 90, an own choice. Reference: the middle fifth (cohort median 81.0).
 *
 * Steps: Paluch AE, et al. "Daily steps and all-cause mortality: a meta-analysis of 15 international cohorts." Lancet
 * Public Health 2022;7(3):e219-e228: 1.00, 0.60, 0.55, 0.47 at quartile medians of 3553, 5801, 7842 and 10 901 steps a
 * day. The risk levels off at 8000-10 000 steps under 60 and at 6000-8000 from 60, so the reference is 8000 or 6000 and
 * from 60 the curve is flat above 7842.
 *
 * Activity minutes: Arem H, et al. "Leisure time physical activity and mortality: a detailed pooled analysis of the
 * dose-response relationship." JAMA Intern Med 2015;175(6):959-967: 0.80, 0.69, 0.63 and 0.61 for 0.1-<7.5, 7.5-<15,
 * 15-<22.5 and 22.5-<40 MET-hours a week against none; no further change above. Each group is placed at the middle of
 * its range, and 7.5 MET-hours are 150 moderate minutes, with a vigorous minute counted as two (Bull FC, et al. Br J
 * Sports Med 2020;54(24):1451-1462). Moderate is 40-59 % of heart rate reserve and vigorous 60 % or more (Garber CE,
 * et al. Med Sci Sports Exerc 2011;43(7):1334-1359). Reference: 150 minutes.
 *
 * Steps and minutes measure the same thing, so only one is counted: the one that gives the fewer years. A step count
 * misses cycling and swimming, and heart rate minutes miss easy walking, so each undercounts in its own way. The lower
 * of two continuous curves is continuous: the result does not jump when the two cross.
 *
 * Strength: Momma H, et al. "Muscle-strengthening activities are associated with lower risk and mortality in major
 * non-communicable diseases." Br J Sports Med 2022;56(13):755-763: 0.85 for any against none, lowest at 0.83 near 40
 * minutes a week. The published curve rises again at high volumes on few studies; that part is not used, so more than
 * 40 minutes counts like 40. Reference: 0.85.
 *
 * Resting heart rate: Zhang D, Shen X, Qi X. "Resting heart rate and all-cause and cardiovascular mortality in the
 * general population: a meta-analysis." CMAJ 2016;188(3):E53-E63: 1.09 per 10 beats a minute, measured awake. It
 * holds after adjusting for fitness and activity (Jensen MT, et al. Heart 2013;99(12):882-887). Reference: 65, the mean
 * daily resting heart rate of 92 457 wearers of a wrist tracker (Quer G, et al. PLoS One 2020;15(2):e0227709). Counted
 * between 45 and 95.
 *
 * Not counted: the VO2 max estimate, which is made from the resting heart rate and would count it twice.
 */

export const YEARS_PER_LN_HAZARD = 10;
export const EFFECTIVE_MIN_EXPOSURES = 3;

export interface HazardPoint {
  x: number;
  hr: number;
}

export const SLEEP_REFERENCE_H = 7;
export const SLEEP_HOUR_HAZARD = 1.06;
export const SLEEP_CURVE: readonly HazardPoint[] = [
  { x: 4, hr: SLEEP_HOUR_HAZARD ** 3 },
  { x: SLEEP_REFERENCE_H, hr: 1 },
];

export const SRI_REFERENCE = 80.86;
export const SRI_CURVE: readonly HazardPoint[] = [
  { x: 65, hr: 1 },
  { x: 75.105, hr: 0.8 },
  { x: SRI_REFERENCE, hr: 0.75 },
  { x: 85.24, hr: 0.72 },
  { x: 90, hr: 0.7 },
];

export const STEPS_CURVE: readonly HazardPoint[] = [
  { x: 3553, hr: 1 },
  { x: 5801, hr: 0.6 },
  { x: 7842, hr: 0.55 },
  { x: 10_901, hr: 0.47 },
];
export const STEPS_REFERENCE = { younger: 8000, older: 6000, olderFrom: 60, olderCap: 7842 } as const;

export const WEIGHTED_MINUTES_REFERENCE = 150;
export const WEIGHTED_MINUTES_CURVE: readonly HazardPoint[] = [
  { x: 0, hr: 1 },
  { x: 75, hr: 0.8 },
  { x: 225, hr: 0.69 },
  { x: 375, hr: 0.63 },
  { x: 625, hr: 0.61 },
];

export const STRENGTH_REFERENCE_HR = 0.85;
export const STRENGTH_CURVE: readonly HazardPoint[] = [
  { x: 0, hr: 1 },
  { x: 40, hr: 0.83 },
];

export const RESTING_HR_HAZARD = { perTenBpm: 1.09, reference: 65, min: 45, max: 95 } as const;

export function hazardAt(curve: readonly HazardPoint[], x: number): number {
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (first === undefined || last === undefined) return 1;
  if (x <= first.x) return first.hr;
  for (let i = 1; i < curve.length; i++) {
    const lo = curve[i - 1];
    const hi = curve[i];
    if (lo === undefined || hi === undefined || x > hi.x) continue;
    const share = (x - lo.x) / (hi.x - lo.x);
    return Math.exp(Math.log(lo.hr) + share * (Math.log(hi.hr) - Math.log(lo.hr)));
  }
  return last.hr;
}

export function yearsFor(hr: number, referenceHr: number): number {
  return YEARS_PER_LN_HAZARD * Math.log(hr / referenceHr);
}

export function sleepYears(hours: number): number {
  return yearsFor(hazardAt(SLEEP_CURVE, hours), 1);
}

export function sriYears(sri: number): number {
  return yearsFor(hazardAt(SRI_CURVE, sri), hazardAt(SRI_CURVE, SRI_REFERENCE));
}

export function stepsYears(steps: number, ageYears: number): number {
  const older = ageYears >= STEPS_REFERENCE.olderFrom;
  const counted = older ? Math.min(steps, STEPS_REFERENCE.olderCap) : steps;
  const reference = older ? STEPS_REFERENCE.older : STEPS_REFERENCE.younger;
  return yearsFor(hazardAt(STEPS_CURVE, counted), hazardAt(STEPS_CURVE, reference));
}

export function weightedMinutesYears(minutes: number): number {
  return yearsFor(hazardAt(WEIGHTED_MINUTES_CURVE, minutes), hazardAt(WEIGHTED_MINUTES_CURVE, WEIGHTED_MINUTES_REFERENCE));
}

export type ActivityBasis = 'steps' | 'minutes';

export function activityYears(steps: number | null, weightedMinutes: number | null, ageYears: number): { years: number; basis: ActivityBasis } | null {
  const bySteps = steps === null ? null : stepsYears(steps, ageYears);
  const byMinutes = weightedMinutes === null ? null : weightedMinutesYears(weightedMinutes);
  if (bySteps === null && byMinutes === null) return null;
  if (byMinutes === null || (bySteps !== null && bySteps <= byMinutes)) return { years: bySteps ?? 0, basis: 'steps' };
  return { years: byMinutes, basis: 'minutes' };
}

export function strengthYears(minutesPerWeek: number): number {
  return yearsFor(hazardAt(STRENGTH_CURVE, minutesPerWeek), STRENGTH_REFERENCE_HR);
}

export function restingHrYears(bpm: number): number {
  const { perTenBpm, reference, min, max } = RESTING_HR_HAZARD;
  const counted = Math.min(max, Math.max(min, bpm));
  return yearsFor(perTenBpm ** ((counted - reference) / 10), 1);
}

export const EXPOSURE_IDS = ['sleepDuration', 'sleepRegularity', 'activity', 'strength', 'restingHr'] as const;
export type ExposureId = (typeof EXPOSURE_IDS)[number];

export interface ExposureInputs {
  ageYears: number;
  sleepHours: number | null;
  sri: number | null;
  steps: number | null;
  weightedMinutes: number | null;
  strengthMinutes: number | null;
  restingHr: number | null;
}

export interface ExposureYears {
  id: ExposureId;
  years: number;
  basis: ActivityBasis | null;
}

export type EffectiveAgeResult = { ok: true; age: number; years: number; exposures: ExposureYears[] } | { ok: false; reason: 'too-few'; exposures: ExposureYears[] };

function usable(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0;
}

export function exposureYears(inputs: ExposureInputs): ExposureYears[] {
  const out: ExposureYears[] = [];
  if (usable(inputs.sleepHours)) out.push({ id: 'sleepDuration', years: sleepYears(inputs.sleepHours), basis: null });
  if (inputs.sri !== null && Number.isFinite(inputs.sri)) out.push({ id: 'sleepRegularity', years: sriYears(inputs.sri), basis: null });
  const activity = activityYears(usable(inputs.steps) ? inputs.steps : null, usable(inputs.weightedMinutes) ? inputs.weightedMinutes : null, inputs.ageYears);
  if (activity !== null) out.push({ id: 'activity', years: activity.years, basis: activity.basis });
  if (usable(inputs.strengthMinutes)) out.push({ id: 'strength', years: strengthYears(inputs.strengthMinutes), basis: null });
  if (usable(inputs.restingHr)) out.push({ id: 'restingHr', years: restingHrYears(inputs.restingHr), basis: null });
  return out;
}

export function effectiveAge(inputs: ExposureInputs): EffectiveAgeResult {
  const exposures = exposureYears(inputs);
  if (!Number.isFinite(inputs.ageYears) || exposures.length < EFFECTIVE_MIN_EXPOSURES) return { ok: false, reason: 'too-few', exposures };
  const years = exposures.reduce((sum, e) => sum + e.years, 0);
  return { ok: true, age: inputs.ageYears + years, years, exposures };
}
