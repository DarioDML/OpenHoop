import type { ActivityRow, DayRecord, SleepEditRow } from '@openhoop/core';
import type { Href } from 'expo-router';

import { DELETE_UNDO_MS, dayEntries } from '@/data/activities';
import { indexOfDay } from '@/data/dailyDerived';
import { editableSleeps, type EditableSleep } from '@/data/sleepEditForm';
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
  'sleepEdit.restored',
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

export interface GuideDayFacts {
  day: string | null;
  recorded: boolean;
  night: 'recorded' | 'removed' | 'none';
  naps: number;
  workouts: number;
}

export interface GuideContext {
  view: GuideDayFacts;
  /** The day of the open edit screen; null while it is closed. */
  edit: GuideDayFacts | null;
  range: RangeKey;
  alarmOn: boolean;
}

interface GuideSpec {
  title: TranslationKey;
  open: (context: GuideContext) => Href;
  steps: readonly GuideStep[];
  /** A screen that only opens when the last control has done its work. */
  finish?: { from: GuidePath; to: GuidePath };
  /** A control that undid something instead of finishing, so the guide starts over. */
  again?: GuideSignal;
}

function dayParams(day: string | null): { day?: string } {
  return day === null ? {} : { day };
}

const tap = (control: TranslationKey): Copy => ({ key: 'guide.tap', terms: { control } });

export const GUIDES: Readonly<Record<GuideId, GuideSpec>> = {
  fixSleep: {
    title: 'help.q.fixSleep',
    open: ({ view }) => ({ pathname: '/sleep', params: { ...dayParams(view.day), range: 'day' } }),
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
    finish: { from: '/activity/add', to: '/activity/details' },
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
    open: ({ view }) => ({ pathname: '/training', params: { ...dayParams(view.day), range: 'day' } }),
    steps: [
      { path: '/training', target: 'training.workouts', text: { key: 'guide.removeWorkout.pick' }, done: 'arrive' },
      { path: '/activity/details', target: 'activity.edit', text: tap('activity.details.editShort'), done: 'arrive' },
      { path: '/activity/edit', target: 'activityEdit.delete', text: { key: 'guide.removeWorkout.delete', params: { seconds: DELETE_UNDO_MS / 1000 }, terms: { control: 'activity.delete' } }, done: 'activity.deleted' },
    ],
  },
  removeNap: {
    title: 'help.q.removeNap',
    open: ({ view }) => ({ pathname: '/sleep/edit', params: dayParams(view.day) }),
    again: 'sleepEdit.restored',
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

/** What taking away a sleep on the edit screen did: only a nap that is really gone finishes a guide. */
export function sleepRemovalSignal({ kind, source, removed }: Pick<EditableSleep, 'kind' | 'source' | 'removed'>): GuideSignal | null {
  if (removed || source === 'edited') return 'sleepEdit.restored';
  return kind === 'nap' ? 'sleepEdit.deleted' : null;
}

export interface GuideSource {
  days: readonly DayRecord[];
  day: string | null;
  /** The day the edit screen is on, which has its own arrows; null while that screen is closed. */
  editDay: string | null;
  range: RangeKey;
  sleepEdits: readonly SleepEditRow[];
  activities: readonly ActivityRow[];
  alarmOn: boolean;
  /** The longest a nap can be; a deleted sleep no longer says which of the two it was. */
  napMaxS: number;
}

function dayFacts(source: GuideSource, day: string | null): GuideDayFacts {
  const { days, sleepEdits, activities, napMaxS } = source;
  const record = day === null ? undefined : days[indexOfDay(days, day)];
  if (record === undefined) return { day, recorded: false, night: 'none', naps: 0, workouts: 0 };
  const sleeps = editableSleeps(record, sleepEdits);
  const recordedNight = sleeps.some((sleep) => sleep.kind === 'night' && !sleep.removed);
  const deletedNight = sleeps.some((sleep) => sleep.removed && sleep.offset - sleep.onset > napMaxS);
  return {
    day,
    recorded: true,
    night: recordedNight ? 'recorded' : deletedNight ? 'removed' : 'none',
    naps: sleeps.filter((sleep) => sleep.kind === 'nap' && !sleep.removed).length,
    workouts: dayEntries(days, record, activities).length,
  };
}

export function guideContext(source: GuideSource): GuideContext {
  const { day, editDay, range, alarmOn } = source;
  return { view: dayFacts(source, day), edit: editDay === null ? null : dayFacts(source, editDay), range, alarmOn };
}

interface MissingReason {
  fact: Copy;
  /** Where another day is picked on the screen of this control, when another day would help. */
  otherDay: 'top' | 'arrows' | null;
}

const reason = (key: TranslationKey, otherDay: MissingReason['otherDay'] = null): MissingReason => ({ fact: { key }, otherDay });
const DAY_RANGE: MissingReason = { fact: { key: 'guide.why.dayRange', terms: { control: 'viewRange.day' } }, otherDay: null };

/** Why a step's control cannot be there at all; null when it exists and only has to be found. */
export function blockedReason(target: GuideTargetId, { view, edit, range }: GuideContext): MissingReason | null {
  const edited = edit ?? view;
  switch (target) {
    case 'sleepEdit.times':
    case 'sleepEdit.save':
      if (!edited.recorded) return reason('guide.why.noDay', 'arrows');
      if (edited.night === 'removed') return reason('guide.why.nightRemoved');
      return edited.night === 'none' ? reason('guide.why.noNight', 'arrows') : null;
    case 'sleepEdit.list':
    case 'sleepEdit.delete':
    case 'sleepEdit.deleteConfirm':
      if (!edited.recorded) return reason('guide.why.noDay', 'arrows');
      return edited.naps === 0 ? reason('guide.why.noNap', 'arrows') : null;
    case 'training.workouts':
      if (!view.recorded) return reason('guide.why.noDay', 'top');
      if (range !== 'day') return DAY_RANGE;
      return view.workouts === 0 ? reason('guide.why.noWorkout', 'top') : null;
    case 'sleep.editRow':
      return range === 'day' ? null : DAY_RANGE;
    default:
      return null;
  }
}

const SCROLL: Copy = { key: 'guide.why.scroll' };
const TYPE_FIRST: Copy = { key: 'guide.why.typeFirst' };
const ALARM_SECTION: Copy = { key: 'guide.why.alarmSection', terms: { control: 'tonight.section.alarm' } };

const LOOK_HINT: Readonly<Partial<Record<GuideTargetId, Copy>>> = {
  'alarm.enabled': ALARM_SECTION,
  'alarm.time': ALARM_SECTION,
  'alarm.save': { key: 'guide.why.saveOff', terms: { control: 'common.save' } },
  'tabBar.add': { key: 'guide.why.tabBar', terms: { today: 'tabs.today', sleep: 'tabs.sleep', training: 'tabs.training', health: 'tabs.health' } },
  'sleepEdit.delete': { key: 'guide.why.editedNap', terms: { control: 'sleepx.editRestore' } },
  'sleepEdit.deleteConfirm': { key: 'guide.why.deleteFirst', terms: { control: 'editSleep.delete' } },
  'activityAdd.time': TYPE_FIRST,
  'activityAdd.save': TYPE_FIRST,
};

const OTHER_DAY: Readonly<Record<'top' | 'arrows', Copy>> = { top: { key: 'guide.otherDay.top' }, arrows: { key: 'guide.otherDay.arrows' } };

/** The honest answer behind "Don't see it?", for the screen that is open. */
export function whyMissing(target: GuideTargetId, context: GuideContext): readonly Copy[] {
  const blocked = blockedReason(target, context);
  if (blocked === null) return [LOOK_HINT[target] ?? SCROLL];
  return blocked.otherDay === null ? [blocked.fact] : [blocked.fact, OTHER_DAY[blocked.otherDay]];
}

/** Why a guide cannot be followed on the day in view, before any of its screens is open; null when it can. */
export function guideBlocked(guide: GuideId, context: GuideContext): readonly Copy[] | null {
  const opened: GuideContext = { ...context, edit: null, range: 'day' };
  for (const step of stepsFor(guide, opened)) {
    const blocked = blockedReason(step.target, opened);
    if (blocked !== null) return blocked.otherDay === null ? [blocked.fact] : [blocked.fact, { key: 'guide.otherDay.before' }];
  }
  return null;
}
