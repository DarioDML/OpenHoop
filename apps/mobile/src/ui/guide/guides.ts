import type { ActivityRow, DayRecord, SleepEditRow } from '@openhoop/core';
import type { Href } from 'expo-router';

import { DELETE_UNDO_MS, dayEntries } from '@/data/activities';
import { indexOfDay } from '@/data/dailyDerived';
import { editableSleeps } from '@/data/sleepEditForm';
import type { RangeKey } from '@/data/viewRange';
import type { TranslationKey } from '@/i18n';
import type { Copy } from '@/i18n/copy';

export const GUIDE_IDS = ['fixSleep', 'setAlarm', 'addActivity', 'removeWorkout', 'removeNap'] as const;
export type GuideId = (typeof GUIDE_IDS)[number];

export const GUIDE_TARGETS = [
  'sleep.editRow',
  'sleepEdit.times',
  'sleepEdit.save',
  'sleepEdit.list',
  'sleepEdit.delete',
  'sleepEdit.deleteConfirm',
  'alarm.enabled',
  'alarm.time',
  'alarm.save',
  'tabBar.add',
  'actions.addActivity',
  'activityAdd.type',
  'activityAdd.time',
  'activityAdd.save',
  'training.workouts',
  'activity.edit',
  'activityEdit.delete',
] as const;
export type GuideTargetId = (typeof GUIDE_TARGETS)[number];

/** Things the real controls report while a guide runs. They carry no values. */
export const GUIDE_SIGNALS = [
  'sleepEdit.changed',
  'sleepEdit.saved',
  'sleepEdit.napPicked',
  'sleepEdit.deleteAsked',
  'sleepEdit.deleted',
  'alarm.enabled',
  'alarm.changed',
  'alarm.saved',
  'activityAdd.typeChosen',
  'activityAdd.timeChanged',
  'activityAdd.saved',
  'activity.deleted',
] as const;
export type GuideSignal = (typeof GUIDE_SIGNALS)[number];

export type GuidePath = '/' | '/sleep' | '/sleep/edit' | '/sleep/tonight' | '/training' | '/action-center' | '/activity/add' | '/activity/details' | '/activity/edit';

export interface GuideStep {
  path: GuidePath;
  target: GuideTargetId;
  text: Copy;
  /** What finishes the step: the next step's screen opening, or a signal from the control. */
  done: 'arrive' | GuideSignal;
}

export interface GuideContext {
  day: string | null;
  range: RangeKey;
  recorded: boolean;
  night: 'recorded' | 'removed' | 'none';
  naps: number;
  workouts: number;
  alarmOn: boolean;
}

interface GuideSpec {
  title: TranslationKey;
  open: (context: GuideContext) => Href;
  steps: readonly GuideStep[];
}

function dayParams(day: string | null): { day?: string } {
  return day === null ? {} : { day };
}

const tap = (control: TranslationKey): Copy => ({ key: 'guide.tap', terms: { control } });

export const GUIDES: Readonly<Record<GuideId, GuideSpec>> = {
  fixSleep: {
    title: 'help.q.fixSleep',
    open: ({ day }) => ({ pathname: '/sleep', params: { ...dayParams(day), range: 'day' } }),
    steps: [
      { path: '/sleep', target: 'sleep.editRow', text: { key: 'guide.fixSleep.open', terms: { control: 'lastNight.edit' } }, done: 'arrive' },
      { path: '/sleep/edit', target: 'sleepEdit.times', text: { key: 'guide.fixSleep.times' }, done: 'sleepEdit.changed' },
      { path: '/sleep/edit', target: 'sleepEdit.save', text: { key: 'guide.fixSleep.save', terms: { control: 'common.save' } }, done: 'sleepEdit.saved' },
    ],
  },
  setAlarm: {
    title: 'help.q.setAlarm',
    open: () => ({ pathname: '/sleep/tonight', params: { section: 'alarm' } }),
    steps: [
      { path: '/sleep/tonight', target: 'alarm.enabled', text: { key: 'guide.setAlarm.enabled' }, done: 'alarm.enabled' },
      { path: '/sleep/tonight', target: 'alarm.time', text: { key: 'guide.setAlarm.time' }, done: 'alarm.changed' },
      { path: '/sleep/tonight', target: 'alarm.save', text: { key: 'guide.setAlarm.save', terms: { control: 'common.save' } }, done: 'alarm.saved' },
    ],
  },
  addActivity: {
    title: 'help.q.addActivity',
    open: () => '/',
    steps: [
      { path: '/', target: 'tabBar.add', text: { key: 'guide.addActivity.plus' }, done: 'arrive' },
      { path: '/action-center', target: 'actions.addActivity', text: tap('home.addActivity'), done: 'arrive' },
      { path: '/activity/add', target: 'activityAdd.type', text: { key: 'guide.addActivity.type' }, done: 'activityAdd.typeChosen' },
      { path: '/activity/add', target: 'activityAdd.time', text: { key: 'guide.addActivity.time' }, done: 'activityAdd.timeChanged' },
      { path: '/activity/add', target: 'activityAdd.save', text: tap('activity.form.save'), done: 'activityAdd.saved' },
    ],
  },
  removeWorkout: {
    title: 'help.q.removeWorkout',
    open: ({ day }) => ({ pathname: '/training', params: { ...dayParams(day), range: 'day' } }),
    steps: [
      { path: '/training', target: 'training.workouts', text: { key: 'guide.removeWorkout.pick' }, done: 'arrive' },
      { path: '/activity/details', target: 'activity.edit', text: tap('activity.details.editShort'), done: 'arrive' },
      { path: '/activity/edit', target: 'activityEdit.delete', text: { key: 'guide.removeWorkout.delete', params: { seconds: DELETE_UNDO_MS / 1000 }, terms: { control: 'activity.delete' } }, done: 'activity.deleted' },
    ],
  },
  removeNap: {
    title: 'help.q.removeNap',
    open: ({ day }) => ({ pathname: '/sleep/edit', params: dayParams(day) }),
    steps: [
      { path: '/sleep/edit', target: 'sleepEdit.list', text: { key: 'guide.removeNap.pick' }, done: 'sleepEdit.napPicked' },
      { path: '/sleep/edit', target: 'sleepEdit.delete', text: tap('editSleep.delete'), done: 'sleepEdit.deleteAsked' },
      { path: '/sleep/edit', target: 'sleepEdit.deleteConfirm', text: { key: 'guide.removeNap.confirm', terms: { control: 'editSleep.delete' } }, done: 'sleepEdit.deleted' },
    ],
  },
};

/** The steps that still have to be done: an alarm that is on does not have to be turned on. */
export function stepsFor(guide: GuideId, context: GuideContext): readonly GuideStep[] {
  return GUIDES[guide].steps.filter((step) => step.target !== 'alarm.enabled' || !context.alarmOn);
}

export interface GuideSource {
  days: readonly DayRecord[];
  day: string | null;
  range: RangeKey;
  sleepEdits: readonly SleepEditRow[];
  activities: readonly ActivityRow[];
  alarmOn: boolean;
}

export function guideContext({ days, day, range, sleepEdits, activities, alarmOn }: GuideSource): GuideContext {
  const record = day === null ? undefined : days[indexOfDay(days, day)];
  if (record === undefined) return { day, range, recorded: false, night: 'none', naps: 0, workouts: 0, alarmOn };
  const sleeps = editableSleeps(record, sleepEdits);
  const nights = sleeps.filter((sleep) => sleep.kind === 'night');
  return {
    day,
    range,
    recorded: true,
    night: nights.some((sleep) => !sleep.removed) ? 'recorded' : nights.length > 0 ? 'removed' : 'none',
    naps: sleeps.filter((sleep) => sleep.kind === 'nap' && !sleep.removed).length,
    workouts: dayEntries(days, record, activities).length,
    alarmOn,
  };
}

const NO_DAY: Copy = { key: 'guide.why.noDay' };
const DAY_RANGE: Copy = { key: 'guide.why.dayRange', terms: { control: 'viewRange.day' } };

/** Why a step's control cannot be there at all; null when it exists and only has to be found. */
export function blockedReason(target: GuideTargetId, context: GuideContext): Copy | null {
  switch (target) {
    case 'sleepEdit.times':
    case 'sleepEdit.save':
      if (!context.recorded) return NO_DAY;
      if (context.night === 'removed') return { key: 'guide.why.nightRemoved' };
      return context.night === 'none' ? { key: 'guide.why.noNight' } : null;
    case 'sleepEdit.list':
    case 'sleepEdit.delete':
    case 'sleepEdit.deleteConfirm':
      if (!context.recorded) return NO_DAY;
      return context.naps === 0 ? { key: 'guide.why.noNap' } : null;
    case 'training.workouts':
      if (!context.recorded) return NO_DAY;
      if (context.range !== 'day') return DAY_RANGE;
      return context.workouts === 0 ? { key: 'guide.why.noWorkout' } : null;
    case 'sleep.editRow':
      return context.range === 'day' ? null : DAY_RANGE;
    default:
      return null;
  }
}

const SCROLL: Copy = { key: 'guide.why.scroll' };
const TYPE_FIRST: Copy = { key: 'guide.why.typeFirst' };

const LOOK_HINT: Readonly<Partial<Record<GuideTargetId, Copy>>> = {
  'alarm.save': { key: 'guide.why.saveOff', terms: { control: 'common.save' } },
  'tabBar.add': { key: 'guide.why.tabBar', terms: { today: 'tabs.today', sleep: 'tabs.sleep', training: 'tabs.training', health: 'tabs.health' } },
  'sleepEdit.delete': { key: 'guide.why.editedNap', terms: { control: 'sleepx.editRestore' } },
  'sleepEdit.deleteConfirm': { key: 'guide.why.deleteFirst', terms: { control: 'editSleep.delete' } },
  'activityAdd.time': TYPE_FIRST,
  'activityAdd.save': TYPE_FIRST,
};

/** The honest answer behind "Don't see it?". */
export function whyMissing(target: GuideTargetId, context: GuideContext): Copy {
  return blockedReason(target, context) ?? LOOK_HINT[target] ?? SCROLL;
}

/** Why a guide cannot be followed on this day, before it starts; null when it can. */
export function guideBlocked(guide: GuideId, context: GuideContext): Copy | null {
  const opened: GuideContext = { ...context, range: 'day' };
  for (const step of stepsFor(guide, opened)) {
    const reason = blockedReason(step.target, opened);
    if (reason !== null) return reason;
  }
  return null;
}
