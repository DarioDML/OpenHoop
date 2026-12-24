import type {
  DoseBreakdown,
  HrvBreakdown,
  HrvTrendBreakdown,
  Interval,
  LoadTrendBreakdown,
  ReadinessBreakdown,
  SleepBankBreakdown,
  SleepConsistencyBreakdown,
  SleepNeedBreakdown,
  SleepScoreBreakdown,
  ZoneDose,
} from '@openhoop/analytics';
import type { Derived } from '../store/types';

export interface SleepDayBreakdown {
  /** The Sleep score as stored, with the reason when there is none. */
  value: Derived;
  /** The main night; null without one, and then only the bank can still have a value. */
  night: { onset: number; offset: number; asleepS: number; inBedS: number; efficiencyPct: number | null } | null;
  need: SleepNeedBreakdown | null;
  /** The earlier day whose debt, Load and naps went into the need; null on the first day. */
  needFrom: string | null;
  debt: Derived;
  consistency: SleepConsistencyBreakdown | null;
  /** Null without a main night, or when the chosen version gives no breakdown. */
  score: SleepScoreBreakdown | null;
  bank: SleepBankBreakdown;
}

export interface HrvDayBreakdown {
  value: Derived;
  /** Every five-minute window of the night with its RMSSD or why it was left out; null without a measured night. */
  night: HrvBreakdown | null;
  trend: HrvTrendBreakdown;
}

export interface ReadinessDayBreakdown {
  value: Derived;
  calibrating: boolean;
  /** Earlier days with HRV, Sleep score and resting heart rate, against the number needed for a score. */
  completeNights: number;
  neededNights: number;
  /** Null when one of tonight's inputs is missing: `value.reason` says which reason it had. */
  score: ReadinessBreakdown | null;
}

export type RestingHrSource = 'profile' | 'nights' | 'default';

export interface LoadDayBreakdown {
  value: Derived;
  rest: { bpm: number; source: RestingHrSource; nights: number };
  max: { bpm: number; algo: string };
  dose: DoseBreakdown;
  zones: readonly ZoneDose[];
  /** The Load of a day with too few minutes for a value yet. */
  soFar: number | null;
  trend: LoadTrendBreakdown;
}

export interface DayBreakdown {
  /** Five minutes and longer without readings: the band was empty or the data is lost. They do not count as worn. */
  gaps: readonly Interval[];
  sleep: SleepDayBreakdown;
  hrv: HrvDayBreakdown;
  readiness: ReadinessDayBreakdown;
  load: LoadDayBreakdown;
}
