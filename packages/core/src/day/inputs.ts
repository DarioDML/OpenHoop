import type { Calibration, Interval, Night, Profile, Sample } from '@openhoop/analytics';
import type { ActiveVersions, CandidateMetric, Features, Slots } from '../candidates/index';
import type { MergedSleepPeriod } from '../sleepEdits';
import type { DayRecord, SleepPeriodRecord, StageEpochRow } from '../store/types';
import type { WearChange } from '../engine/wear';
import type { TzTimeline } from '../tzTimeline';

export interface ShadowValue {
  algo: string;
  probe: string | null;
  value: number | null;
  reason: string | null;
  features: Features | null;
}

export interface ShadowSink {
  wants(metric: CandidateMetric): boolean;
  add(metric: CandidateMetric, value: ShadowValue): void;
}

export interface DayInputs {
  key: string;
  start: number;
  end: number;
  tz: number;
  zones: TzTimeline;
  year: number;
  running: boolean;
  samples: Sample[];
  main: Night<MergedSleepPeriod> | null;
  measured: Night | null;
  periods: readonly SleepPeriodRecord[];
  stageEpochs: readonly StageEpochRow[];
  wear: readonly WearChange[];
  activities: readonly Interval[];
  history: readonly DayRecord[];
  existing: DayRecord | null;
  profile: Profile;
  calibration: Calibration;
  slots: Slots;
  versions: ActiveVersions;
  shadow: ShadowSink | null;
}
