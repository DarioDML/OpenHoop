import { ALGO, CANDIDATE_ALGO, LOAD_MIN_VALID_MINUTES, PLAUSIBLE_HR_MAX_BPM, PLAUSIBLE_HR_MIN_BPM, PLAUSIBLE_SLEEP_MAX_S, PLAUSIBLE_SPAN_MAX_S } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { isTranslationKey, type TranslationKey } from '@/i18n';
import { PARITY } from '@/ui/parity';

import { TERM_NAMES, type TermId } from './termNames';
import type { ParityLevel } from './types';

export { TERM_IDS, isTermId, termName, type TermId } from './termNames';

export type TermCategory = 'recovery' | 'sleep' | 'effort' | 'coach';

export interface TermList {
  title: TranslationKey;
  items: TranslationKey;
}

export interface TermPoint {
  title: TranslationKey;
  body: TranslationKey;
}

export interface TermSpec {
  id: TermId;
  category: TermCategory;
  window: 'night' | 'day';
  name: TranslationKey;
  shortName: TranslationKey;
  hint: TranslationKey | null;
  body: TranslationKey;
  bodyParams?: Readonly<Record<string, number>>;
  method: TranslationKey;
  level: ParityLevel | null;
  lists: readonly [TermList, TermList] | null;
  algo?: (day: DayRecord | undefined) => string | null;
  points?: readonly TermPoint[];
  note?: TranslationKey;
}

const HRV_LISTS: readonly [TermList, TermList] = [
  { title: 'explain.list.higherAfter', items: 'term.hrv.higher' },
  { title: 'explain.list.lowerAfter', items: 'term.hrv.lower' },
];
const RHR_LISTS: readonly [TermList, TermList] = [
  { title: 'explain.list.higherAfter', items: 'term.restingHr.higher' },
  { title: 'explain.list.lowerAfter', items: 'term.restingHr.lower' },
];
const RESP_LISTS: readonly [TermList, TermList] = [
  { title: 'explain.list.higherWith', items: 'term.respiratoryRate.higher' },
  { title: 'explain.list.lowerWith', items: 'term.respiratoryRate.lower' },
];
const SPO2_LISTS: readonly [TermList, TermList] = [
  { title: 'explain.list.readsLowerWith', items: 'term.spo2.lower' },
  { title: 'explain.list.readsBestWith', items: 'term.spo2.best' },
];
const HRV_TREND_POINTS: readonly TermPoint[] = [
  { title: 'term.hrvTrend.point1.title', body: 'term.hrvTrend.point1.body' },
  { title: 'term.hrvTrend.point2.title', body: 'term.hrvTrend.point2.body' },
  { title: 'term.hrvTrend.point3.title', body: 'term.hrvTrend.point3.body' },
];
const OFF_NIGHT_POINTS: readonly TermPoint[] = [
  { title: 'term.offNight.point1.title', body: 'term.offNight.point1.body' },
  { title: 'term.offNight.point2.title', body: 'term.offNight.point2.body' },
  { title: 'term.offNight.point3.title', body: 'term.offNight.point3.body' },
];
const TEMP_LISTS: readonly [TermList, TermList] = [
  { title: 'explain.list.warmerWith', items: 'term.skinTemp.warmer' },
  { title: 'explain.list.coolerWith', items: 'term.skinTemp.cooler' },
];

const COACH_PROFILE_POINTS: readonly TermPoint[] = [
  { title: 'term.coachProfile.point1.title', body: 'term.coachProfile.point1.body' },
  { title: 'term.coachProfile.point2.title', body: 'term.coachProfile.point2.body' },
];
const COACH_CORRECTION_POINTS: readonly TermPoint[] = [
  { title: 'term.coachCorrection.point1.title', body: 'term.coachCorrection.point1.body' },
  { title: 'term.coachCorrection.point2.title', body: 'term.coachCorrection.point2.body' },
];

export const TERMS: Readonly<Record<TermId, TermSpec>> = {
  readiness: { id: 'readiness', category: 'recovery', window: 'night', ...TERM_NAMES.readiness, hint: null, body: 'term.readiness.body', method: 'explain.method.own', level: PARITY.readiness, lists: null, algo: (d) => d?.readiness.algo ?? ALGO.readiness },
  hrv: { id: 'hrv', category: 'recovery', window: 'night', ...TERM_NAMES.hrv, hint: 'term.hrv.short', body: 'metricDetail.meaning.hrv', method: 'metricDetail.method.hrv', level: PARITY.hrv, lists: HRV_LISTS, algo: (d) => d?.hrv.algo ?? ALGO.hrv },
  hrvTrend: { id: 'hrvTrend', category: 'recovery', window: 'night', ...TERM_NAMES.hrvTrend, hint: null, body: 'term.hrvTrend.body', method: 'explain.method.own', level: PARITY.hrvTrend, lists: null, algo: (d) => d?.hrvTrend?.algo ?? ALGO.hrvTrend, points: HRV_TREND_POINTS },
  restingHr: { id: 'restingHr', category: 'recovery', window: 'night', ...TERM_NAMES.restingHr, hint: 'term.restingHr.short', body: 'metricDetail.meaning.rhr', method: 'metricDetail.method.rhr', level: PARITY.restingHr, lists: RHR_LISTS, algo: (d) => d?.restingHr.algo ?? ALGO.restingHr },
  respiratoryRate: { id: 'respiratoryRate', category: 'recovery', window: 'night', ...TERM_NAMES.respiratoryRate, hint: 'term.respiratoryRate.short', body: 'metricDetail.meaning.resp', method: 'metricDetail.method.resp', level: PARITY.respiratoryRate, lists: RESP_LISTS, algo: (d) => d?.respiratoryRate.algo ?? ALGO.respiratory },
  beatQuality: { id: 'beatQuality', category: 'recovery', window: 'night', ...TERM_NAMES.beatQuality, hint: null, body: 'term.beatQuality.body', method: 'explain.method.own', level: PARITY.beatQuality, lists: null, algo: (d) => d?.hrvBeatsRejected?.algo ?? ALGO.hrv },
  spo2: { id: 'spo2', category: 'recovery', window: 'night', ...TERM_NAMES.spo2, hint: 'term.spo2.short', body: 'metricDetail.meaning.spo2', method: 'metricDetail.method.spo2', level: PARITY.spo2, lists: SPO2_LISTS, algo: (d) => d?.spo2.algo ?? ALGO.spo2 },
  skinTemp: { id: 'skinTemp', category: 'recovery', window: 'night', ...TERM_NAMES.skinTemp, hint: 'term.skinTemp.short', body: 'metricDetail.meaning.temp', method: 'metricDetail.method.temp', level: PARITY.skinTemp, lists: TEMP_LISTS, algo: (d) => d?.skinTempC.algo ?? ALGO.skinTemp },
  skinTempChange: { id: 'skinTempChange', category: 'recovery', window: 'night', ...TERM_NAMES.skinTempChange, hint: null, body: 'term.skinTempChange.body', method: 'metricDetail.method.temp', level: PARITY.skinTemp, lists: TEMP_LISTS, algo: (d) => d?.skinTempDeviationC.algo ?? ALGO.skinTemp },
  offNight: { id: 'offNight', category: 'recovery', window: 'night', ...TERM_NAMES.offNight, hint: null, body: 'term.offNight.body', method: 'explain.method.own', level: PARITY.offNight, lists: null, algo: (d) => d?.offNight?.algo ?? ALGO.offNight, points: OFF_NIGHT_POINTS, note: 'term.offNight.note' },
  normalRange: { id: 'normalRange', category: 'recovery', window: 'night', ...TERM_NAMES.normalRange, hint: null, body: 'term.normalRange.body', method: 'explain.method.range', level: null, lists: null, algo: () => null },
  sleepScore: { id: 'sleepScore', category: 'sleep', window: 'night', ...TERM_NAMES.sleepScore, hint: null, body: 'term.sleepScore.body', method: 'explain.method.calibrated', level: PARITY.sleepScore, lists: null, algo: (d) => d?.sleep.score.algo ?? ALGO.sleepScore },
  asleep: { id: 'asleep', category: 'sleep', window: 'night', ...TERM_NAMES.asleep, hint: null, body: 'term.asleep.body', method: 'term.asleep.method', level: PARITY.sleep, lists: null, algo: () => ALGO.sleep },
  inBed: { id: 'inBed', category: 'sleep', window: 'night', ...TERM_NAMES.inBed, hint: null, body: 'term.inBed.body', method: 'term.asleep.method', level: PARITY.sleep, lists: null, algo: () => ALGO.sleep },
  sleepNeed: { id: 'sleepNeed', category: 'sleep', window: 'night', ...TERM_NAMES.sleepNeed, hint: null, body: 'term.sleepNeed.body', method: 'explain.method.calibrated', level: PARITY.sleepNeed, lists: null, algo: (d) => d?.sleep.need.algo ?? ALGO.sleepNeed },
  sleepDebt: { id: 'sleepDebt', category: 'sleep', window: 'night', ...TERM_NAMES.sleepDebt, hint: null, body: 'term.sleepDebt.body', method: 'explain.method.calibrated', level: PARITY.sleepNeed, lists: null, algo: (d) => d?.sleep.need.algo ?? ALGO.sleepNeed },
  sleepBank: { id: 'sleepBank', category: 'sleep', window: 'night', ...TERM_NAMES.sleepBank, hint: null, body: 'term.sleepBank.body', method: 'explain.method.own', level: PARITY.sleepBank, lists: null, algo: (d) => d?.sleep.bank?.algo ?? ALGO.sleepBank },
  hoursVsNeed: { id: 'hoursVsNeed', category: 'sleep', window: 'night', ...TERM_NAMES.hoursVsNeed, hint: null, body: 'term.hoursVsNeed.body', method: 'explain.method.calibrated', level: PARITY.sleepNeed, lists: null, algo: (d) => d?.sleep.need.algo ?? ALGO.sleepNeed },
  consistency: { id: 'consistency', category: 'sleep', window: 'night', ...TERM_NAMES.consistency, hint: null, body: 'term.consistency.body', method: 'explain.method.own', level: PARITY.consistency, lists: null, algo: (d) => d?.sleep.consistency.algo ?? ALGO.sleepConsistency },
  sleepRegularity: { id: 'sleepRegularity', category: 'sleep', window: 'night', ...TERM_NAMES.sleepRegularity, hint: null, body: 'term.sleepRegularity.body', method: 'explain.method.own', level: PARITY.sleepRegularity, lists: null, algo: (d) => d?.sleep.regularity?.algo ?? ALGO.sleepRegularity },
  efficiency: { id: 'efficiency', category: 'sleep', window: 'night', ...TERM_NAMES.efficiency, hint: null, body: 'term.efficiency.body', method: 'term.asleep.method', level: PARITY.sleep, lists: null, algo: () => ALGO.sleep },
  sleepStress: { id: 'sleepStress', category: 'sleep', window: 'night', ...TERM_NAMES.sleepStress, hint: null, body: 'term.sleepStress.body', method: 'explain.method.own', level: PARITY.stress, lists: null, algo: () => ALGO.stress },
  hrDip: { id: 'hrDip', category: 'sleep', window: 'night', ...TERM_NAMES.hrDip, hint: null, body: 'term.hrDip.body', method: 'explain.method.own', level: PARITY.hrDip, lists: null, algo: (d) => d?.sleep.hrDip?.algo ?? ALGO.hrDip },
  eveningHr: { id: 'eveningHr', category: 'sleep', window: 'night', ...TERM_NAMES.eveningHr, hint: null, body: 'term.eveningHr.body', method: 'explain.method.own', level: PARITY.heartRate, lists: null, algo: (d) => d?.sleep.hrDip?.algo ?? ALGO.hrDip },
  sleepingHr: { id: 'sleepingHr', category: 'sleep', window: 'night', ...TERM_NAMES.sleepingHr, hint: null, body: 'term.sleepingHr.body', method: 'explain.method.own', level: PARITY.heartRate, lists: null, algo: (d) => d?.sleep.hrDip?.algo ?? ALGO.hrDip },
  restorative: { id: 'restorative', category: 'sleep', window: 'night', ...TERM_NAMES.restorative, hint: null, body: 'term.restorative.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: (d) => d?.sleep.stages?.algo ?? ALGO.stages },
  latency: { id: 'latency', category: 'sleep', window: 'night', ...TERM_NAMES.latency, hint: null, body: 'term.latency.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: (d) => d?.sleep.stages?.algo ?? ALGO.stages },
  disturbances: { id: 'disturbances', category: 'sleep', window: 'night', ...TERM_NAMES.disturbances, hint: null, body: 'term.disturbances.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: (d) => d?.sleep.stages?.algo ?? ALGO.stages },
  stages: { id: 'stages', category: 'sleep', window: 'night', ...TERM_NAMES.stages, hint: null, body: 'term.stages.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: (d) => d?.sleep.stages?.algo ?? ALGO.stages },
  load: { id: 'load', category: 'effort', window: 'day', ...TERM_NAMES.load, hint: null, body: 'term.load.body', method: 'explain.method.calibrated', level: PARITY.load, lists: null, algo: (d) => d?.load.algo ?? ALGO.load },
  loadTarget: { id: 'loadTarget', category: 'effort', window: 'day', ...TERM_NAMES.loadTarget, hint: null, body: 'term.loadTarget.body', method: 'explain.method.own', level: PARITY.load, lists: null, algo: (d) => d?.load.algo ?? ALGO.load },
  easyDay: { id: 'easyDay', category: 'effort', window: 'day', ...TERM_NAMES.easyDay, hint: null, body: 'term.easyDay.body', method: 'explain.method.own', level: null, lists: null, algo: () => null },
  loadTrend: { id: 'loadTrend', category: 'effort', window: 'day', ...TERM_NAMES.loadTrend, hint: null, body: 'term.loadTrend.body', method: 'explain.method.own', level: PARITY.loadTrend, lists: null, algo: (d) => d?.loadTrend?.algo ?? ALGO.loadTrend },
  loadMaxHr: { id: 'loadMaxHr', category: 'effort', window: 'day', ...TERM_NAMES.loadMaxHr, hint: null, body: 'term.loadMaxHr.body', method: 'explain.method.own', level: PARITY.load, lists: null, algo: (d) => d?.loadMaxHr?.algo ?? null },
  loadDose: { id: 'loadDose', category: 'effort', window: 'day', ...TERM_NAMES.loadDose, hint: null, body: 'term.loadDose.body', method: 'explain.method.own', level: PARITY.load, lists: null, algo: (d) => d?.loadDose?.algo ?? d?.load.algo ?? ALGO.load },
  validMinutes: { id: 'validMinutes', category: 'effort', window: 'day', ...TERM_NAMES.validMinutes, hint: null, body: 'term.validMinutes.body', bodyParams: { min: LOAD_MIN_VALID_MINUTES }, method: 'explain.method.own', level: PARITY.load, lists: null, algo: (d) => d?.load.algo ?? ALGO.load },
  workoutTrigger: { id: 'workoutTrigger', category: 'effort', window: 'day', ...TERM_NAMES.workoutTrigger, hint: null, body: 'term.workoutTrigger.body', method: 'explain.method.own', level: PARITY.workouts, lists: null, algo: () => null },
  zones: { id: 'zones', category: 'effort', window: 'day', ...TERM_NAMES.zones, hint: null, body: 'term.zones.body', method: 'explain.method.calibrated', level: PARITY.zones, lists: null, algo: () => ALGO.zones },
  hrRecovery: { id: 'hrRecovery', category: 'effort', window: 'day', ...TERM_NAMES.hrRecovery, hint: null, body: 'term.hrRecovery.body', method: 'explain.method.own', level: PARITY.hrRecovery, lists: null, algo: (d) => d?.hrRecovery?.algo ?? ALGO.hrRecovery },
  maxHrObserved: { id: 'maxHrObserved', category: 'effort', window: 'day', ...TERM_NAMES.maxHrObserved, hint: null, body: 'term.maxHrObserved.body', method: 'explain.method.own', level: PARITY.maxHrObserved, lists: null, algo: () => CANDIDATE_ALGO.maxHr },
  stress: { id: 'stress', category: 'effort', window: 'day', ...TERM_NAMES.stress, hint: null, body: 'term.stress.body', method: 'explain.method.own', level: PARITY.stress, lists: null, algo: () => ALGO.stress },
  calories: { id: 'calories', category: 'effort', window: 'day', ...TERM_NAMES.calories, hint: null, body: 'term.calories.body', method: 'explain.method.own', level: PARITY.calories, lists: null, algo: () => ALGO.energy },
  steps: { id: 'steps', category: 'effort', window: 'day', ...TERM_NAMES.steps, hint: null, body: 'term.steps.body', method: 'explain.method.band', level: PARITY.steps, lists: null, algo: () => null },
  cadence: { id: 'cadence', category: 'effort', window: 'day', ...TERM_NAMES.cadence, hint: null, body: 'term.cadence.body', method: 'explain.method.own', level: PARITY.cadence, lists: null, algo: (d) => d?.cadence?.algo ?? ALGO.cadence },
  movingMinutes: { id: 'movingMinutes', category: 'effort', window: 'day', ...TERM_NAMES.movingMinutes, hint: null, body: 'term.movingMinutes.body', method: 'term.movingMinutes.method', level: PARITY.movingMinutes, lists: null, algo: (d) => d?.moving?.algo ?? ALGO.moving },
  wearTime: { id: 'wearTime', category: 'effort', window: 'day', ...TERM_NAMES.wearTime, hint: null, body: 'term.wearTime.body', method: 'explain.method.band', level: PARITY.wearTime, lists: null, algo: () => null },
  bodyAge: { id: 'bodyAge', category: 'effort', window: 'day', ...TERM_NAMES.bodyAge, hint: null, body: 'term.bodyAge.body', method: 'term.bodyAge.method', level: PARITY.bodyAge, lists: null, algo: () => null },
  vo2max: { id: 'vo2max', category: 'effort', window: 'day', ...TERM_NAMES.vo2max, hint: null, body: 'term.vo2max.body', method: 'term.vo2max.method', level: PARITY.vo2max, lists: null, algo: () => ALGO.vo2max },
  sessionLoad: { id: 'sessionLoad', category: 'effort', window: 'day', ...TERM_NAMES.sessionLoad, hint: null, body: 'term.sessionLoad.body', method: 'explain.method.own', level: PARITY.sessionLoad, lists: null, algo: () => ALGO.sessionLoad },
  heartRate: { id: 'heartRate', category: 'effort', window: 'day', ...TERM_NAMES.heartRate, hint: null, body: 'term.heartRate.body', method: 'explain.method.band', level: PARITY.heartRate, lists: null, algo: () => null },
  awakeHr: { id: 'awakeHr', category: 'effort', window: 'day', ...TERM_NAMES.awakeHr, hint: null, body: 'term.awakeHr.body', method: 'explain.method.own', level: PARITY.heartRate, lists: null, algo: () => ALGO.hrDip },
  level: { id: 'level', category: 'effort', window: 'day', ...TERM_NAMES.level, hint: null, body: 'term.level.body', method: 'explain.method.own', level: null, lists: null, algo: () => null },
  setAside: { id: 'setAside', category: 'effort', window: 'day', ...TERM_NAMES.setAside, hint: null, body: 'term.setAside.body', bodyParams: { hours: PLAUSIBLE_SPAN_MAX_S / 3_600, sleepHours: PLAUSIBLE_SLEEP_MAX_S / 3_600, min: PLAUSIBLE_HR_MIN_BPM, max: PLAUSIBLE_HR_MAX_BPM }, method: 'explain.method.own', level: null, lists: null, algo: () => null },
  coachProfile: { id: 'coachProfile', category: 'coach', window: 'day', ...TERM_NAMES.coachProfile, hint: null, body: 'term.coachProfile.body', method: 'term.coach.method', level: null, lists: null, algo: () => null, points: COACH_PROFILE_POINTS },
  coachCorrection: { id: 'coachCorrection', category: 'coach', window: 'day', ...TERM_NAMES.coachCorrection, hint: null, body: 'term.coachCorrection.body', method: 'term.coach.method', level: null, lists: null, algo: () => null, points: COACH_CORRECTION_POINTS },
};

export function termFull(id: TermId): TranslationKey {
  return `term.${id}.full`;
}

export function termLine(id: TermId): TranslationKey {
  return `term.${id}.line`;
}

export function basisKey(spec: TermSpec, day: DayRecord | undefined): TranslationKey | null {
  const algo = spec.algo?.(day) ?? null;
  if (algo === null) return null;
  const key = `basis.${algo}`;
  return isTranslationKey(key) ? key : null;
}
