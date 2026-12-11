import type { ActivityRow, DayRecord, MuscleGroup, StrengthSession, VendorData } from '@openhoop/core';

import type { HcStepsDay } from '@/lib/healthConnectMapping';

import type { ActivityType } from '../activityDerived';

export type StorySource = 'band' | 'imported';
export type SourceMix = 'band' | 'imported' | 'both';

export interface LookBackSources {
  days: readonly DayRecord[];
  activities: readonly ActivityRow[];
  strength: readonly StrengthSession[];
  vendor: VendorData;
  hcSteps: readonly HcStepsDay[];
}

export interface StoryDay {
  day: string;
  source: StorySource;
  measured: boolean;
  asleepS: number | null;
  bedFromNoonMin: number | null;
  hrvMs: number | null;
  restingHr: number | null;
  load: number | null;
  steps: number | null;
}

export interface StorySession {
  key: string;
  day: string;
  start: number;
  end: number;
  kind: ActivityType;
  countedS: number;
  source: 'training' | 'imported';
  distanceM: number | null;
}

export interface LookBackInput {
  days: readonly StoryDay[];
  sessions: readonly StorySession[];
  strength: readonly StrengthSession[];
}

export interface MonthDial {
  month: number;
  days: number;
  counted: number;
  from: number;
  measured: number;
  gaps: readonly number[];
  run: readonly number[];
}

export interface MonthValue {
  month: number;
  value: number;
  count: number;
  source: StorySource;
}

export interface KindTime {
  kind: ActivityType;
  seconds: number;
}

export interface WeekValues {
  start: string;
  index: number;
  sleepS: number | null;
  restingHr: number | null;
  steps: number | null;
}

export type OtherWayValue = 'restingHr' | 'sleep' | 'steps' | 'training';
export type CompareValue = 'trainingWeek' | 'sleep' | 'restingHr' | 'strengthSets' | 'steps';

export type StoryRecord =
  | { type: 'session'; kind: ActivityType; measure: 'distance' | 'time'; value: number; day: string }
  | { type: 'steps' | 'sleep'; value: number; day: string }
  | { type: 'set'; exerciseName: string; weightKg: number; reps: number; day: string };

export type Slide =
  | { kind: 'opening'; measured: number; periodDays: number; source: SourceMix }
  | { kind: 'shortOpening'; spanDays: number; since: string; until: string; measured: number; slides: number }
  | { kind: 'sleep'; totalS: number; nights: number; meanS: number; months: readonly (number | null)[]; longestMonth: number }
  | { kind: 'bedtime'; medianMin: number; points: readonly { day: string; fromNoonMin: number }[]; shift: { first: number; last: number; minutes: number } | null }
  | { kind: 'training'; totalS: number; sessions: number; kinds: readonly KindTime[]; imported: boolean; source: SourceMix }
  | { kind: 'strength'; sets: number; months: readonly number[]; topMuscle: MuscleGroup; heaviest: { exerciseName: string; weightKg: number; reps: number; day: string } }
  | { kind: 'load'; weekStart: string; weekMean: number; yearMean: number; weeks: readonly { start: string; mean: number }[] }
  | { kind: 'hrv'; first: MonthValue; last: MonthValue; months: readonly (number | null)[] }
  | { kind: 'otherWay'; items: readonly { value: OtherWayValue; first: MonthValue; last: MonthValue }[]; months: readonly (number | null)[] }
  | { kind: 'run'; days: number; first: string; last: string; source: SourceMix }
  | { kind: 'records'; beats: number; rows: readonly StoryRecord[]; earlierYear: number | null }
  | { kind: 'compare'; earlier: number; earlierSource: SourceMix; rows: readonly { value: 'trainingWeek' | 'sleep' | 'restingHr'; earlier: number; current: number }[]; left: readonly CompareValue[] }
  | { kind: 'nights'; meanS: number; nights: readonly { day: string; asleepS: number | null }[]; longest: { day: string; asleepS: number }; shortest: { day: string; asleepS: number }; missing: readonly string[] }
  | { kind: 'weeks'; first: WeekValues; latest: WeekValues }
  | { kind: 'sessions'; count: number; kinds: readonly KindTime[]; imported: boolean; strengthSets: number; strengthSessions: number }
  | { kind: 'close'; measured: number; slides: number; short: boolean };

export type ShareFact =
  | { kind: 'trainingTime'; seconds: number }
  | { kind: 'strengthSets'; sets: number }
  | { kind: 'longestRun'; days: number; first: string; last: string }
  | { kind: 'sleepPerNight'; seconds: number }
  | { kind: 'hrvChange'; deltaMs: number };

export interface Story {
  year: number;
  short: boolean;
  slides: readonly Slide[];
  dials: readonly MonthDial[];
  facts: readonly ShareFact[];
  measured: number;
  firstDay: string;
  lastDay: string;
  source: SourceMix;
}

export const LOOK_BACK = {
  minStoryDays: 14,
  minFullMonths: 3,
  minMonthNights: 14,
  minWeekDays: 5,
  minStrengthSessions: 10,
  minRunDays: 7,
  minRecordHistory: 60,
  minCompareDays: 60,
  ready: { month: 12, day: 27 },
  until: { month: 1, day: 31 },
} as const;

export const CYCLE_DAY_SHIFT_S = 12 * 3600;
