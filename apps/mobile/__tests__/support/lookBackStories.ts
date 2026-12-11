import { addDays } from '@/data/derived';
import { buildYearStory } from '@/data/lookBack/buildYearStory';
import type { MonthValue, Slide, Story } from '@/data/lookBack/types';

import { FULL_GAPS, bandDays, daysBetween, inputOf } from './lookBackData';

const HOUR = 3_600;

function month(monthNumber: number, value: number, source: MonthValue['source'] = 'band'): MonthValue {
  return { month: monthNumber, value, count: 28, source };
}

function ramp(from: number, to: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => from + ((to - from) * index) / (count - 1));
}

export const FULL_SLIDES: readonly Slide[] = [
  { kind: 'opening', measured: 341, periodDays: 365, source: 'band' },
  { kind: 'sleep', totalS: 2_390 * HOUR + 1_800, nights: 334, meanS: 25_800, months: [25_800, 25_800, 25_800, 27_240, 25_800, 25_800, 25_800, 25_800, 25_800, 25_800, 25_800, 25_800], longestMonth: 4 },
  {
    kind: 'bedtime',
    medianMin: 1_410,
    points: Array.from({ length: 60 }, (_, index) => ({ day: addDays('2026-01-01', index * 5), fromNoonMin: 690 + ((index * 7) % 30) - index / 4 })),
    shift: { first: 1, last: 12, minutes: -25 },
  },
  {
    kind: 'training',
    totalS: 212 * HOUR + 1_200,
    sessions: 140,
    kinds: [
      { kind: 'strength', seconds: 71 * HOUR },
      { kind: 'running', seconds: 58 * HOUR },
      { kind: 'padel', seconds: 39 * HOUR },
      { kind: 'other', seconds: 44 * HOUR },
    ],
    imported: false,
    source: 'band',
  },
  {
    kind: 'strength',
    sets: 1_860,
    months: [140, 150, 160, 165, 170, 150, 140, 160, 170, 180, 175, 160],
    topMuscle: 'quads',
    heaviest: { exerciseName: 'squat', weightKg: 110, reps: 5, day: '2026-10-09' },
  },
  { kind: 'load', weekStart: '2026-09-14', weekMean: 17, yearMean: 9.66, weeks: ramp(4, 14, 52).map((mean, index) => ({ start: addDays('2026-01-05', index * 7), mean: index === 36 ? 17 : mean })) },
  { kind: 'hrv', first: month(1, 54), last: month(12, 61), months: ramp(54, 61, 12) },
  {
    kind: 'otherWay',
    items: [
      { value: 'restingHr', first: month(1, 55), last: month(12, 58) },
      { value: 'steps', first: month(1, 8_000), last: month(12, 6_800) },
    ],
    months: [55, 55, 56, 56, 57, 57, 57, 58, 58, 58, 58, 58],
  },
  { kind: 'run', days: 96, first: '2026-06-02', last: '2026-09-05', source: 'band' },
  {
    kind: 'records',
    beats: 6,
    rows: [
      { type: 'session', kind: 'cycling', measure: 'distance', value: 74_000, day: '2026-08-14' },
      { type: 'steps', value: 28_410, day: '2026-05-03' },
      { type: 'sleep', value: 9 * HOUR + 52 * 60, day: '2026-04-06' },
    ],
    earlierYear: 2025,
  },
  {
    kind: 'compare',
    earlier: 2025,
    earlierSource: 'imported',
    rows: [
      { value: 'trainingWeek', earlier: 2 * HOUR + 57 * 60, current: 4 * HOUR + 4 * 60 },
      { value: 'sleep', earlier: 7 * HOUR + 6 * 60, current: 7 * HOUR + 10 * 60 },
      { value: 'restingHr', earlier: 57, current: 57 },
    ],
    left: ['strengthSets', 'steps'],
  },
  { kind: 'close', measured: 341, slides: 12, short: false },
];

export const SHORT_SLIDES: readonly Slide[] = [
  { kind: 'shortOpening', spanDays: 26, since: '2026-12-06', until: '2026-12-31', measured: 25, slides: 5 },
  {
    kind: 'nights',
    meanS: 7 * HOUR + 2 * 60,
    nights: daysBetween('2026-12-06', '2026-12-31').map((day, index) => ({ day, asleepS: day === '2026-12-18' ? null : day === '2026-12-19' ? 8 * HOUR + 40 * 60 : 6 * HOUR + 40 * 60 + (index % 5) * 600 })),
    longest: { day: '2026-12-19', asleepS: 8 * HOUR + 40 * 60 },
    shortest: { day: '2026-12-10', asleepS: 5 * HOUR + 15 * 60 },
    missing: ['2026-12-18'],
  },
  {
    kind: 'weeks',
    first: { start: '2026-12-07', index: 1, sleepS: 6 * HOUR + 48 * 60, restingHr: 61, steps: 7_900 },
    latest: { start: '2026-12-28', index: 4, sleepS: 7 * HOUR + 15 * 60, restingHr: 59, steps: 6_400 },
  },
  {
    kind: 'sessions',
    count: 9,
    kinds: [
      { kind: 'running', seconds: 4 * HOUR },
      { kind: 'strength', seconds: 3 * HOUR },
      { kind: 'walking', seconds: 2 * HOUR },
    ],
    imported: false,
    strengthSets: 96,
    strengthSessions: 3,
  },
  { kind: 'close', measured: 25, slides: 5, short: true },
];

function storyWith(slides: readonly Slide[], story: Story | null): Story {
  if (story === null) throw new Error('no fixture story');
  return { ...story, slides };
}

export function fullStory(): Story {
  return storyWith(FULL_SLIDES, buildYearStory(inputOf({ days: bandDays('2026-01-01', '2026-12-31', { gaps: FULL_GAPS }) }), 2026, '2027-01-02'));
}

export function shortStory(): Story {
  return storyWith(SHORT_SLIDES, buildYearStory(inputOf({ days: bandDays('2026-12-06', '2026-12-31', { gaps: ['2026-12-18'] }) }), 2026, '2026-12-31'));
}
