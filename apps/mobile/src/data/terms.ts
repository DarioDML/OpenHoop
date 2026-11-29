import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { isTranslationKey, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { PARITY } from '@/ui/parity';

import type { ParityLevel } from './types';

export const TERM_IDS = [
  'readiness',
  'hrv',
  'hrvTrend',
  'restingHr',
  'respiratoryRate',
  'beatQuality',
  'spo2',
  'skinTemp',
  'skinTempChange',
  'offNight',
  'normalRange',
  'sleepScore',
  'asleep',
  'inBed',
  'sleepNeed',
  'sleepDebt',
  'sleepBank',
  'hoursVsNeed',
  'consistency',
  'sleepRegularity',
  'efficiency',
  'sleepStress',
  'hrDip',
  'restorative',
  'latency',
  'disturbances',
  'stages',
  'load',
  'loadTarget',
  'loadTrend',
  'zones',
  'hrRecovery',
  'maxHrObserved',
  'stress',
  'calories',
  'steps',
  'cadence',
  'wearTime',
  'level',
  'bodyAge',
  'vo2max',
  'sessionLoad',
  'heartRate',
] as const;
export type TermId = (typeof TERM_IDS)[number];
export type TermCategory = 'recovery' | 'sleep' | 'effort';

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

export const TERMS: Readonly<Record<TermId, TermSpec>> = {
  readiness: { id: 'readiness', category: 'recovery', window: 'night', name: 'score.readiness', shortName: 'term.readiness.shortName', hint: null, body: 'term.readiness.body', method: 'explain.method.calibrated', level: PARITY.readiness, lists: null, algo: (d) => d?.readiness.algo ?? ALGO.readiness },
  hrv: { id: 'hrv', category: 'recovery', window: 'night', name: 'metric.hrv', shortName: 'term.hrv.shortName', hint: 'term.hrv.short', body: 'metricDetail.meaning.hrv', method: 'metricDetail.method.hrv', level: PARITY.hrv, lists: HRV_LISTS, algo: (d) => d?.hrv.algo ?? ALGO.hrv },
  hrvTrend: { id: 'hrvTrend', category: 'recovery', window: 'night', name: 'metric.hrvTrend', shortName: 'term.hrvTrend.shortName', hint: null, body: 'term.hrvTrend.body', method: 'explain.method.own', level: PARITY.hrvTrend, lists: null, algo: (d) => d?.hrvTrend?.algo ?? ALGO.hrvTrend, points: HRV_TREND_POINTS },
  restingHr: { id: 'restingHr', category: 'recovery', window: 'night', name: 'metric.restingHr', shortName: 'term.restingHr.shortName', hint: 'term.restingHr.short', body: 'metricDetail.meaning.rhr', method: 'metricDetail.method.rhr', level: PARITY.restingHr, lists: RHR_LISTS, algo: (d) => d?.restingHr.algo ?? ALGO.restingHr },
  respiratoryRate: { id: 'respiratoryRate', category: 'recovery', window: 'night', name: 'metric.respiratoryRate', shortName: 'term.respiratoryRate.shortName', hint: 'term.respiratoryRate.short', body: 'metricDetail.meaning.resp', method: 'metricDetail.method.resp', level: PARITY.respiratoryRate, lists: RESP_LISTS, algo: (d) => d?.respiratoryRate.algo ?? ALGO.respiratory },
  beatQuality: { id: 'beatQuality', category: 'recovery', window: 'night', name: 'metric.beatQuality', shortName: 'term.beatQuality.shortName', hint: null, body: 'term.beatQuality.body', method: 'explain.method.own', level: PARITY.beatQuality, lists: null, algo: (d) => d?.hrvBeatsRejected?.algo ?? ALGO.hrv },
  spo2: { id: 'spo2', category: 'recovery', window: 'night', name: 'metric.spo2', shortName: 'term.spo2.shortName', hint: 'term.spo2.short', body: 'metricDetail.meaning.spo2', method: 'metricDetail.method.spo2', level: PARITY.spo2, lists: SPO2_LISTS, algo: (d) => d?.spo2.algo ?? ALGO.spo2 },
  skinTemp: { id: 'skinTemp', category: 'recovery', window: 'night', name: 'metric.skinTemp', shortName: 'term.skinTemp.shortName', hint: 'term.skinTemp.short', body: 'metricDetail.meaning.temp', method: 'metricDetail.method.temp', level: PARITY.skinTemp, lists: TEMP_LISTS, algo: (d) => d?.skinTempC.algo ?? ALGO.skinTemp },
  skinTempChange: { id: 'skinTempChange', category: 'recovery', window: 'night', name: 'metric.skinTempDeviation', shortName: 'term.skinTempChange.shortName', hint: null, body: 'term.skinTempChange.body', method: 'metricDetail.method.temp', level: PARITY.skinTemp, lists: TEMP_LISTS, algo: (d) => d?.skinTempDeviationC.algo ?? ALGO.skinTemp },
  offNight: { id: 'offNight', category: 'recovery', window: 'night', name: 'metric.offNight', shortName: 'term.offNight.shortName', hint: null, body: 'term.offNight.body', method: 'explain.method.own', level: PARITY.offNight, lists: null, algo: (d) => d?.offNight?.algo ?? ALGO.offNight, points: OFF_NIGHT_POINTS, note: 'term.offNight.note' },
  normalRange: { id: 'normalRange', category: 'recovery', window: 'night', name: 'term.normalRange.name', shortName: 'term.normalRange.shortName', hint: null, body: 'term.normalRange.body', method: 'explain.method.range', level: null, lists: null, algo: () => null },
  sleepScore: { id: 'sleepScore', category: 'sleep', window: 'night', name: 'metric.sleepScore', shortName: 'term.sleepScore.shortName', hint: null, body: 'term.sleepScore.body', method: 'explain.method.calibrated', level: PARITY.sleepScore, lists: null, algo: (d) => d?.sleep.score.algo ?? ALGO.sleepScore },
  asleep: { id: 'asleep', category: 'sleep', window: 'night', name: 'metric.asleep', shortName: 'term.asleep.shortName', hint: null, body: 'term.asleep.body', method: 'term.asleep.method', level: PARITY.sleep, lists: null, algo: () => ALGO.sleep },
  inBed: { id: 'inBed', category: 'sleep', window: 'night', name: 'metric.inBed', shortName: 'term.inBed.shortName', hint: null, body: 'term.inBed.body', method: 'term.asleep.method', level: PARITY.sleep, lists: null, algo: () => ALGO.sleep },
  sleepNeed: { id: 'sleepNeed', category: 'sleep', window: 'night', name: 'metric.need', shortName: 'term.sleepNeed.shortName', hint: null, body: 'term.sleepNeed.body', method: 'explain.method.calibrated', level: PARITY.sleepNeed, lists: null, algo: (d) => d?.sleep.need.algo ?? ALGO.sleepNeed },
  sleepDebt: { id: 'sleepDebt', category: 'sleep', window: 'night', name: 'metric.debt', shortName: 'term.sleepDebt.shortName', hint: null, body: 'term.sleepDebt.body', method: 'explain.method.calibrated', level: PARITY.sleepNeed, lists: null, algo: (d) => d?.sleep.need.algo ?? ALGO.sleepNeed },
  sleepBank: { id: 'sleepBank', category: 'sleep', window: 'night', name: 'metric.sleepBank', shortName: 'term.sleepBank.shortName', hint: null, body: 'term.sleepBank.body', method: 'explain.method.own', level: PARITY.sleepBank, lists: null, algo: (d) => d?.sleep.bank?.algo ?? ALGO.sleepBank },
  hoursVsNeed: { id: 'hoursVsNeed', category: 'sleep', window: 'night', name: 'sleepx.hoursVsNeed', shortName: 'term.hoursVsNeed.shortName', hint: null, body: 'term.hoursVsNeed.body', method: 'explain.method.calibrated', level: PARITY.sleepNeed, lists: null, algo: (d) => d?.sleep.need.algo ?? ALGO.sleepNeed },
  consistency: { id: 'consistency', category: 'sleep', window: 'night', name: 'metric.consistency', shortName: 'term.consistency.shortName', hint: null, body: 'term.consistency.body', method: 'explain.method.own', level: PARITY.consistency, lists: null, algo: (d) => d?.sleep.consistency.algo ?? ALGO.sleepConsistency },
  sleepRegularity: { id: 'sleepRegularity', category: 'sleep', window: 'night', name: 'metric.sleepRegularity', shortName: 'term.sleepRegularity.shortName', hint: null, body: 'term.sleepRegularity.body', method: 'explain.method.own', level: PARITY.sleepRegularity, lists: null, algo: (d) => d?.sleep.regularity?.algo ?? ALGO.sleepRegularity },
  efficiency: { id: 'efficiency', category: 'sleep', window: 'night', name: 'sleepx.efficiency', shortName: 'term.efficiency.shortName', hint: null, body: 'term.efficiency.body', method: 'term.asleep.method', level: PARITY.sleep, lists: null, algo: () => ALGO.sleep },
  sleepStress: { id: 'sleepStress', category: 'sleep', window: 'night', name: 'term.sleepStress.name', shortName: 'term.sleepStress.shortName', hint: null, body: 'term.sleepStress.body', method: 'explain.method.own', level: PARITY.stress, lists: null, algo: () => ALGO.stress },
  hrDip: { id: 'hrDip', category: 'sleep', window: 'night', name: 'metric.hrDip', shortName: 'term.hrDip.shortName', hint: null, body: 'term.hrDip.body', method: 'explain.method.own', level: PARITY.hrDip, lists: null, algo: (d) => d?.sleep.hrDip?.algo ?? ALGO.hrDip },
  restorative: { id: 'restorative', category: 'sleep', window: 'night', name: 'term.restorative.name', shortName: 'term.restorative.shortName', hint: null, body: 'term.restorative.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: () => ALGO.stages },
  latency: { id: 'latency', category: 'sleep', window: 'night', name: 'term.latency.name', shortName: 'term.latency.shortName', hint: null, body: 'term.latency.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: () => ALGO.stages },
  disturbances: { id: 'disturbances', category: 'sleep', window: 'night', name: 'term.disturbances.name', shortName: 'term.disturbances.shortName', hint: null, body: 'term.disturbances.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: () => ALGO.stages },
  stages: { id: 'stages', category: 'sleep', window: 'night', name: 'term.stages.name', shortName: 'term.stages.shortName', hint: null, body: 'term.stages.body', method: 'explain.method.own', level: PARITY.stages, lists: null, algo: () => ALGO.stages },
  load: { id: 'load', category: 'effort', window: 'day', name: 'score.load', shortName: 'term.load.shortName', hint: null, body: 'term.load.body', method: 'explain.method.calibrated', level: PARITY.load, lists: null, algo: (d) => d?.load.algo ?? ALGO.load },
  loadTarget: { id: 'loadTarget', category: 'effort', window: 'day', name: 'term.loadTarget.name', shortName: 'term.loadTarget.shortName', hint: null, body: 'term.loadTarget.body', method: 'explain.method.own', level: PARITY.load, lists: null, algo: (d) => d?.load.algo ?? ALGO.load },
  loadTrend: { id: 'loadTrend', category: 'effort', window: 'day', name: 'metric.loadTrend', shortName: 'term.loadTrend.shortName', hint: null, body: 'term.loadTrend.body', method: 'explain.method.own', level: PARITY.loadTrend, lists: null, algo: (d) => d?.loadTrend?.algo ?? ALGO.loadTrend },
  zones: { id: 'zones', category: 'effort', window: 'day', name: 'term.zones.name', shortName: 'term.zones.shortName', hint: null, body: 'term.zones.body', method: 'explain.method.calibrated', level: PARITY.zones, lists: null, algo: () => ALGO.zones },
  hrRecovery: { id: 'hrRecovery', category: 'effort', window: 'day', name: 'metric.hrRecovery', shortName: 'term.hrRecovery.shortName', hint: null, body: 'term.hrRecovery.body', method: 'explain.method.own', level: PARITY.hrRecovery, lists: null, algo: (d) => d?.hrRecovery?.algo ?? ALGO.hrRecovery },
  maxHrObserved: { id: 'maxHrObserved', category: 'effort', window: 'day', name: 'metric.maxHrObserved', shortName: 'term.maxHrObserved.shortName', hint: null, body: 'term.maxHrObserved.body', method: 'explain.method.own', level: PARITY.maxHrObserved, lists: null, algo: () => CANDIDATE_ALGO.maxHr },
  stress: { id: 'stress', category: 'effort', window: 'day', name: 'home.stress', shortName: 'term.stress.shortName', hint: null, body: 'term.stress.body', method: 'explain.method.own', level: PARITY.stress, lists: null, algo: () => ALGO.stress },
  calories: { id: 'calories', category: 'effort', window: 'day', name: 'daily.tile.calories', shortName: 'term.calories.shortName', hint: null, body: 'term.calories.body', method: 'explain.method.own', level: PARITY.calories, lists: null, algo: () => ALGO.energy },
  steps: { id: 'steps', category: 'effort', window: 'day', name: 'metric.steps', shortName: 'term.steps.shortName', hint: null, body: 'term.steps.body', method: 'explain.method.band', level: PARITY.steps, lists: null, algo: () => null },
  cadence: { id: 'cadence', category: 'effort', window: 'day', name: 'metric.cadence', shortName: 'term.cadence.shortName', hint: null, body: 'term.cadence.body', method: 'explain.method.own', level: PARITY.cadence, lists: null, algo: (d) => d?.cadence?.algo ?? ALGO.cadence },
  wearTime: { id: 'wearTime', category: 'effort', window: 'day', name: 'metric.wearTime', shortName: 'term.wearTime.shortName', hint: null, body: 'term.wearTime.body', method: 'explain.method.band', level: PARITY.wearTime, lists: null, algo: () => null },
  bodyAge: { id: 'bodyAge', category: 'effort', window: 'day', name: 'health.bodyAge.title', shortName: 'term.bodyAge.shortName', hint: null, body: 'term.bodyAge.body', method: 'term.bodyAge.method', level: PARITY.bodyAge, lists: null, algo: () => null },
  vo2max: { id: 'vo2max', category: 'effort', window: 'day', name: 'health.vo2max.title', shortName: 'term.vo2max.shortName', hint: null, body: 'term.vo2max.body', method: 'term.vo2max.method', level: PARITY.vo2max, lists: null, algo: () => ALGO.vo2max },
  sessionLoad: { id: 'sessionLoad', category: 'effort', window: 'day', name: 'metric.sessionLoad', shortName: 'term.sessionLoad.shortName', hint: null, body: 'term.sessionLoad.body', method: 'explain.method.own', level: PARITY.sessionLoad, lists: null, algo: () => ALGO.sessionLoad },
  heartRate: { id: 'heartRate', category: 'effort', window: 'day', name: 'metric.heartRate', shortName: 'term.heartRate.shortName', hint: null, body: 'term.heartRate.body', method: 'explain.method.band', level: PARITY.heartRate, lists: null, algo: () => null },
  level: { id: 'level', category: 'effort', window: 'day', name: 'profile.level.title', shortName: 'term.level.shortName', hint: null, body: 'term.level.body', method: 'explain.method.own', level: null, lists: null, algo: () => null },
};

export function isTermId(value: string | null | undefined): value is TermId {
  return value !== null && value !== undefined && (TERM_IDS as readonly string[]).includes(value);
}

export function termName(id: TermId, t: TFunction, short = false): string {
  const spec = TERMS[id];
  return t(short ? spec.shortName : spec.name);
}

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
