import type { TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';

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
  'loadMaxHr',
  'loadDose',
  'validMinutes',
  'workoutTrigger',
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

export interface TermNameKeys {
  name: TranslationKey;
  shortName: TranslationKey;
}

export const TERM_NAMES: Readonly<Record<TermId, TermNameKeys>> = {
  readiness: { name: 'score.readiness', shortName: 'term.readiness.shortName' },
  hrv: { name: 'metric.hrv', shortName: 'term.hrv.shortName' },
  hrvTrend: { name: 'metric.hrvTrend', shortName: 'term.hrvTrend.shortName' },
  restingHr: { name: 'metric.restingHr', shortName: 'term.restingHr.shortName' },
  respiratoryRate: { name: 'metric.respiratoryRate', shortName: 'term.respiratoryRate.shortName' },
  beatQuality: { name: 'metric.beatQuality', shortName: 'term.beatQuality.shortName' },
  spo2: { name: 'metric.spo2', shortName: 'term.spo2.shortName' },
  skinTemp: { name: 'metric.skinTemp', shortName: 'term.skinTemp.shortName' },
  skinTempChange: { name: 'metric.skinTempDeviation', shortName: 'term.skinTempChange.shortName' },
  offNight: { name: 'metric.offNight', shortName: 'term.offNight.shortName' },
  normalRange: { name: 'term.normalRange.name', shortName: 'term.normalRange.shortName' },
  sleepScore: { name: 'metric.sleepScore', shortName: 'term.sleepScore.shortName' },
  asleep: { name: 'metric.asleep', shortName: 'term.asleep.shortName' },
  inBed: { name: 'metric.inBed', shortName: 'term.inBed.shortName' },
  sleepNeed: { name: 'metric.need', shortName: 'term.sleepNeed.shortName' },
  sleepDebt: { name: 'metric.debt', shortName: 'term.sleepDebt.shortName' },
  sleepBank: { name: 'metric.sleepBank', shortName: 'term.sleepBank.shortName' },
  hoursVsNeed: { name: 'sleepx.hoursVsNeed', shortName: 'term.hoursVsNeed.shortName' },
  consistency: { name: 'metric.consistency', shortName: 'term.consistency.shortName' },
  sleepRegularity: { name: 'metric.sleepRegularity', shortName: 'term.sleepRegularity.shortName' },
  efficiency: { name: 'sleepx.efficiency', shortName: 'term.efficiency.shortName' },
  sleepStress: { name: 'term.sleepStress.name', shortName: 'term.sleepStress.shortName' },
  hrDip: { name: 'metric.hrDip', shortName: 'term.hrDip.shortName' },
  restorative: { name: 'term.restorative.name', shortName: 'term.restorative.shortName' },
  latency: { name: 'term.latency.name', shortName: 'term.latency.shortName' },
  disturbances: { name: 'term.disturbances.name', shortName: 'term.disturbances.shortName' },
  stages: { name: 'term.stages.name', shortName: 'term.stages.shortName' },
  load: { name: 'score.load', shortName: 'term.load.shortName' },
  loadTarget: { name: 'term.loadTarget.name', shortName: 'term.loadTarget.shortName' },
  loadTrend: { name: 'metric.loadTrend', shortName: 'term.loadTrend.shortName' },
  loadMaxHr: { name: 'training.target.counted.maxHr', shortName: 'term.loadMaxHr.shortName' },
  loadDose: { name: 'training.target.counted.dose', shortName: 'term.loadDose.shortName' },
  validMinutes: { name: 'training.target.counted.valid', shortName: 'term.validMinutes.shortName' },
  workoutTrigger: { name: 'workout.trigger.title', shortName: 'term.workoutTrigger.shortName' },
  zones: { name: 'term.zones.name', shortName: 'term.zones.shortName' },
  hrRecovery: { name: 'metric.hrRecovery', shortName: 'term.hrRecovery.shortName' },
  maxHrObserved: { name: 'metric.maxHrObserved', shortName: 'term.maxHrObserved.shortName' },
  stress: { name: 'home.stress', shortName: 'term.stress.shortName' },
  calories: { name: 'daily.tile.calories', shortName: 'term.calories.shortName' },
  steps: { name: 'metric.steps', shortName: 'term.steps.shortName' },
  cadence: { name: 'metric.cadence', shortName: 'term.cadence.shortName' },
  wearTime: { name: 'metric.wearTime', shortName: 'term.wearTime.shortName' },
  bodyAge: { name: 'health.bodyAge.title', shortName: 'term.bodyAge.shortName' },
  vo2max: { name: 'health.vo2max.title', shortName: 'term.vo2max.shortName' },
  sessionLoad: { name: 'metric.sessionLoad', shortName: 'term.sessionLoad.shortName' },
  heartRate: { name: 'metric.heartRate', shortName: 'term.heartRate.shortName' },
  level: { name: 'profile.level.title', shortName: 'term.level.shortName' },
};

export function isTermId(value: string | null | undefined): value is TermId {
  return value !== null && value !== undefined && (TERM_IDS as readonly string[]).includes(value);
}

export function termName(id: TermId, t: TFunction, short = false): string {
  const keys = TERM_NAMES[id];
  return t(short ? keys.shortName : keys.name);
}
