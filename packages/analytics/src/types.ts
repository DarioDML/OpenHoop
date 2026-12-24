export type BandStateName = 'WAKE' | 'STILL' | 'SLEEP' | 'UP';

export interface Sample {
  t: number;
  hr: number | null;
  rr: number[];
  steps: number | null;
  skinTempC: number | null;
  spo2Raw: number | null;
  state: BandStateName | null;
  motionG: number | null;
  auxTempC?: number | null;
}

export type Reason = 'no-data' | 'low-coverage' | 'no-sleep' | 'missing-signal' | 'needs-history' | 'no-profile';

export type Outcome<T> =
  | { ok: true; value: T; coverage: number; algo: string }
  | { ok: false; reason: Reason; algo: string };

export interface SleepPeriod {
  onset: number;
  offset: number;
  asleepS: number;
  inBedS: number;
  hrMin: number | null;
  hrMean: number | null;
  bedOnset?: number;
  bedOffset?: number;
  sleepOnset?: number;
}

export interface Night<P extends SleepPeriod = SleepPeriod> {
  periods: P[];
  onset: number;
  offset: number;
  asleepS: number;
  inBedS: number;
}

export const ALGO = {
  hrv: 'hrv.rmssd5m@2',
  restingHr: 'rhr.min5m@1',
  respiratory: 'resp.rsa@1',
  spo2: 'spo2.window-median@2',
  skinTemp: 'temp.night-mean@1',
  sleep: 'sleep.band-state@1',
  sleepNeed: 'sleep.need@2',
  sleepConsistency: 'sleep.consistency@1',
  sleepScore: 'sleep.score@1',
  readiness: 'readiness.own-range@1',
  load: 'load.dse-hrr@1',
  zones: 'zones.hrr@1',
  workouts: 'workouts.bouts@4',
  energy: 'energy.keytel-mifflin@3',
  stress: 'stress.hr-hrv-z5m@2',
  stages: 'stages.nn-ctx-hmm30s@3',
  strengthMotion: 'strength.motion@5',
  ecgMovement: 'ecg.movement-p75@1',
  hrvTrend: 'hrv.trend7d@1',
  offNight: 'flags.off-night@1',
  sleepRegularity: 'sleep.regularity-sri@1',
  sleepBank: 'sleep.bank@1',
  hrDip: 'sleep.hr-dip@1',
  loadTrend: 'load.trend-ewma@2',
  hrRecovery: 'hrr.post-effort@1',
  cadence: 'cadence.minute@1',
  moving: 'moving.motion3m@1',
  maxHr: 'hrmax.profile@1',
  vo2max: 'vo2max.uth@3',
  sessionLoad: 'strength.session-rpe@1',
} as const;

export const CANDIDATE_ALGO = {
  hrvV1: 'hrv.rmssd5m@1',
  restingHr: 'rhr.low3x5m@1',
  respiratory: 'resp.rsa@2',
  skinTemp: 'temp.night-mean@2',
  skinTempCorrected: 'temp.night-mean@3',
  readinessV1: 'readiness.rec-rhr@1',
  readiness: 'readiness.rec-rhr@2',
  readinessMapped: 'readiness.rec-rhr@3',
  sleepScore: 'sleep.score@2',
  maxHr: 'hrmax.observed60s@1',
  load: 'load.sigmoid@1',
  stagesV2: 'stages.nn-hmm30s@2',
} as const;

export type AlgoId = (typeof ALGO)[keyof typeof ALGO];

export function fail<T>(reason: Reason, algo: string): Outcome<T> {
  return { ok: false, reason, algo };
}

export function succeed<T>(value: T, coverage: number, algo: string): Outcome<T> {
  return { ok: true, value, coverage: Math.min(1, Math.max(0, coverage)), algo };
}
