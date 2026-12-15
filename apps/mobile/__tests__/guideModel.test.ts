import type { DayRecord, SleepEditRow, SleepPeriodRecord } from '@openhoop/core';
import { existsSync } from 'fs';
import { join } from 'path';

import { createFixtureDays } from '@/data/fixtureSource';
import { editableSleeps } from '@/data/sleepEditForm';
import { translate } from '@/i18n';
import { copyText, joinCopies } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';
import {
  GUIDES,
  GUIDE_IDS,
  GUIDE_SIGNALS,
  GUIDE_TARGETS,
  blockedReason,
  guideBlocked,
  guideContext,
  sleepRemovalSignal,
  stepsFor,
  whyMissing,
  type GuideContext,
  type GuideDayFacts,
  type GuideId,
  type GuideSignal,
  type GuideSource,
} from '@/ui/guide/guides';
import { GUIDE_IDLE, GUIDE_OPEN_LIMIT_MS, guideDeadline, guideReducer, guideStepView, normalPath, type GuideEvent, type GuideRun, type GuideState } from '@/ui/guide/machine';
import { cardTop, createTargetRegistry, scrollNeeded, type TargetRect } from '@/ui/guide/targets';

import { FIXTURE_NOW } from './support/appData';

const APP_DIR = join(__dirname, '..', 'src', 'app');
const HOUR_S = 3_600;
const NAP_MAX_S = 4 * HOUR_S;
const STARTED_MS = 1_000;

const en: TFunction = (key, params) => translate('en', key, params);
const nl: TFunction = (key, params) => translate('nl', key, params);

const DAY: GuideDayFacts = { day: '2026-01-10', recorded: true, night: 'recorded', naps: 1, workouts: 1 };
const EMPTY_DAY: GuideDayFacts = { day: '2026-01-11', recorded: true, night: 'none', naps: 0, workouts: 0 };
const READY: GuideContext = { view: DAY, edit: null, range: 'day', alarmOn: false };

function onDay(change: Partial<GuideDayFacts>): GuideContext {
  return { ...READY, view: { ...DAY, ...change } };
}

const start = (guide: GuideId, path = '/you', context: GuideContext = READY): GuideEvent => ({ type: 'start', guide, context, path, atMs: STARTED_MS });
const go = (path: string): GuideEvent => ({ type: 'path', path });
const signal = (name: GuideSignal): GuideEvent => ({ type: 'signal', signal: name });

function play(guide: GuideId, events: readonly GuideEvent[], context: GuideContext = READY): GuideState {
  return events.reduce<GuideState>(guideReducer, guideReducer(GUIDE_IDLE, start(guide, '/you', context)));
}

function running(state: GuideState): GuideRun {
  if (state.kind !== 'running') throw new Error(`expected a running guide, got ${state.kind}`);
  return state.run;
}

describe('guides', () => {
  it.each(GUIDE_IDS)('%s has steps on screens that exist, with a text in both languages', (id) => {
    for (const step of GUIDES[id].steps) {
      const rel = step.path.slice(1);
      const found = step.path === '/' || [join(APP_DIR, `${rel}.tsx`), join(APP_DIR, rel, 'index.tsx'), join(APP_DIR, '(tabs)', `${rel}.tsx`)].some(existsSync);
      expect(found).toBe(true);
      for (const t of [en, nl]) expect(copyText(step.text, t)).not.toMatch(/\{\w+\}/);
    }
  });

  it('uses every target and signal, and no other', () => {
    const steps = GUIDE_IDS.flatMap((id) => GUIDES[id].steps);
    const signals = [...steps.map((step) => step.done), ...GUIDE_IDS.map((id) => GUIDES[id].again)].filter((name) => name !== 'arrive' && name !== undefined);
    expect(new Set(steps.map((step) => step.target))).toEqual(new Set(GUIDE_TARGETS));
    expect(new Set(signals)).toEqual(new Set(GUIDE_SIGNALS));
  });

  it('only waits for the next screen when there is one', () => {
    for (const id of GUIDE_IDS) {
      GUIDES[id].steps.forEach((step, i) => {
        const next = GUIDES[id].steps[i + 1];
        if (step.done === 'arrive') expect(next !== undefined && next.path !== step.path).toBe(true);
      });
    }
  });

  it('opens the day in view', () => {
    expect(GUIDES.fixSleep.open(READY)).toEqual({ pathname: '/sleep', params: { day: '2026-01-10', range: 'day' } });
    expect(GUIDES.removeNap.open(onDay({ day: null }))).toEqual({ pathname: '/sleep/edit', params: {} });
    expect(GUIDES.setAlarm.open(READY)).toEqual({ pathname: '/sleep/tonight', params: { section: 'alarm' } });
  });

  it('does not ask to turn on an alarm that is on', () => {
    expect(stepsFor('setAlarm', READY).map((step) => step.target)).toEqual(['alarm.enabled', 'alarm.time', 'alarm.save']);
    expect(stepsFor('setAlarm', { ...READY, alarmOn: true }).map((step) => step.target)).toEqual(['alarm.time', 'alarm.save']);
  });
});

describe('opening', () => {
  it('waits for the first screen', () => {
    expect(guideDeadline(play('fixSleep', []))).toBe(STARTED_MS + GUIDE_OPEN_LIMIT_MS);
    const state = play('fixSleep', [go('/(tabs)/sleep')]);
    expect(running(state)).toMatchObject({ opening: null, index: 0 });
    expect(guideDeadline(state)).toBeNull();
  });

  it('begins at once on a screen that is open already, where no path change will follow', () => {
    const state = guideReducer(GUIDE_IDLE, start('setAlarm', '/sleep/tonight?section=planner'));
    expect(running(state).opening).toBeNull();
    expect(guideStepView(running(state), READY, en)?.count).toBe('Step 1 of 3');
    expect(running(guideReducer(GUIDE_IDLE, start('fixSleep', '/(tabs)/sleep'))).opening).toBeNull();
  });

  it('is not disturbed by the path it started from', () => {
    expect(running(play('fixSleep', [go('/you'), go('/sleep')])).opening).toBeNull();
  });

  it('ends when another page opens instead', () => {
    const state = play('fixSleep', [go('/coach')]);
    expect(state).toEqual({ kind: 'ended', guide: 'fixSleep', how: 'notOpened' });
    expect(guideReducer(state, go('/sleep'))).toBe(state);
  });

  it('ends when nothing opens in time, so it cannot turn up later', () => {
    const opening = play('fixSleep', []);
    expect(guideReducer(opening, { type: 'time', atMs: STARTED_MS + GUIDE_OPEN_LIMIT_MS - 1 })).toBe(opening);
    const ended = guideReducer(opening, { type: 'time', atMs: STARTED_MS + GUIDE_OPEN_LIMIT_MS });
    expect(ended).toEqual({ kind: 'ended', guide: 'fixSleep', how: 'notOpened' });
    expect(guideReducer(ended, go('/sleep'))).toBe(ended);
  });

  it('has no time limit once it has begun', () => {
    const state = play('fixSleep', [go('/sleep')]);
    expect(guideReducer(state, { type: 'time', atMs: STARTED_MS + 100 * GUIDE_OPEN_LIMIT_MS })).toBe(state);
  });

  it('can be left', () => {
    expect(play('fixSleep', [{ type: 'exit' }])).toEqual({ kind: 'ended', guide: 'fixSleep', how: 'exit' });
  });
});

describe('a run', () => {
  it('follows the user through the screens and ends when the last control reports', () => {
    const path = [go('/sleep'), go('/sleep/edit'), signal('sleepEdit.changed')];
    expect(running(play('fixSleep', path)).index).toBe(2);
    expect(play('fixSleep', [...path, signal('sleepEdit.saved')])).toEqual({ kind: 'ended', guide: 'fixSleep', how: 'done' });
  });

  it('goes back with the user and forward again', () => {
    const state = play('addActivity', [go('/'), go('/action-center'), go('/activity/add'), go('/action-center')]);
    expect(running(state).index).toBe(1);
    expect(running(guideReducer(state, go('/activity/add'))).index).toBe(2);
    expect(running(guideReducer(state, go('/'))).index).toBe(0);
  });

  it('skips a screen the user passed another way', () => {
    expect(running(play('addActivity', [go('/'), go('/activity/add')])).index).toBe(2);
  });

  it('accepts a later control that was used first', () => {
    const state = play('setAlarm', [go('/sleep/tonight'), signal('alarm.changed')]);
    expect(running(state).index).toBe(2);
    expect(play('setAlarm', [go('/sleep/tonight'), signal('alarm.saved')])).toMatchObject({ kind: 'ended', how: 'done' });
  });

  it('ignores a control that belongs to an earlier step or another guide', () => {
    const state = play('fixSleep', [go('/sleep'), go('/sleep/edit'), signal('sleepEdit.changed')]);
    expect(guideReducer(state, signal('sleepEdit.changed'))).toBe(state);
    expect(guideReducer(state, signal('alarm.saved'))).toBe(state);
  });

  it('ends quietly when the user leaves the path', () => {
    expect(play('fixSleep', [go('/sleep'), go('/coach')])).toEqual({ kind: 'ended', guide: 'fixSleep', how: 'left' });
    expect(play('removeWorkout', [go('/training'), go('/')])).toMatchObject({ kind: 'ended', how: 'left' });
  });

  it('stays while another day is picked', () => {
    expect(running(play('fixSleep', [go('/sleep'), go('/home/date-picker'), go('/sleep')])).index).toBe(0);
  });

  it('can be left at any moment', () => {
    expect(play('fixSleep', [go('/sleep'), { type: 'exit' }])).toMatchObject({ kind: 'ended', how: 'exit' });
  });

  it('does nothing when no guide runs', () => {
    const over = play('fixSleep', [{ type: 'exit' }]);
    for (const event of [go('/sleep'), signal('sleepEdit.saved'), { type: 'exit' } as const, { type: 'time', atMs: Number.MAX_SAFE_INTEGER } as const]) {
      expect(guideReducer(GUIDE_IDLE, event)).toBe(GUIDE_IDLE);
      expect(guideReducer(over, event)).toBe(over);
    }
  });

  it('can start again, and another guide takes over', () => {
    const over = play('fixSleep', [{ type: 'exit' }]);
    expect(running(guideReducer(over, start('setAlarm'))).guide).toBe('setAlarm');
    const other = guideReducer(play('fixSleep', [go('/sleep')]), start('removeNap', '/sleep'));
    expect(running(other)).toMatchObject({ guide: 'removeNap', index: 0, opening: { from: '/sleep' } });
  });

  it.each([
    ['/(tabs)/sleep', '/sleep'],
    ['/(tabs)', '/'],
    ['/sleep/edit?day=2026-01-10', '/sleep/edit'],
    ['/sleep/edit/', '/sleep/edit'],
    ['', '/'],
  ])('reads %s as %s', (raw, path) => {
    expect(normalPath(raw)).toBe(path);
  });
});

describe('saving an activity replaces the screen', () => {
  const onAdd = [go('/'), go('/action-center'), go('/activity/add')];
  const DONE = { kind: 'ended', guide: 'addActivity', how: 'done' };

  it('is done when the saved activity opens before its signal arrives', () => {
    const state = play('addActivity', [...onAdd, signal('activityAdd.typeChosen'), go('/activity/details')]);
    expect(state).toEqual(DONE);
    expect(guideReducer(state, signal('activityAdd.saved'))).toBe(state);
  });

  it('is done when the signal arrives first', () => {
    const state = play('addActivity', [...onAdd, signal('activityAdd.saved')]);
    expect(state).toEqual(DONE);
    expect(guideReducer(state, go('/activity/details'))).toBe(state);
  });

  it('is not done by an activity opened from anywhere else', () => {
    expect(play('addActivity', [go('/'), go('/activity/details')])).toMatchObject({ how: 'left' });
    expect(play('fixSleep', [go('/sleep'), go('/activity/details')])).toMatchObject({ how: 'left' });
  });

  it('deleting a workout is done in either order too', () => {
    const onEdit = [go('/training'), go('/activity/details'), go('/activity/edit')];
    expect(play('removeWorkout', [...onEdit, signal('activity.deleted'), go('/activity/details')])).toMatchObject({ how: 'done' });
    expect(play('removeWorkout', [...onEdit, go('/activity/details'), signal('activity.deleted')])).toMatchObject({ how: 'done' });
  });
});

describe('removing a nap', () => {
  const asked = [go('/sleep/edit'), signal('sleepEdit.napPicked'), signal('sleepEdit.deleteAsked')];

  it('is done when the nap is gone', () => {
    expect(play('removeNap', [...asked, signal('sleepEdit.deleted')])).toEqual({ kind: 'ended', guide: 'removeNap', how: 'done' });
  });

  it('starts over when an edited nap was only put back to its detected times', () => {
    const state = play('removeNap', [...asked, signal('sleepEdit.restored')]);
    expect(running(state).index).toBe(0);
    const again = [signal('sleepEdit.napPicked'), signal('sleepEdit.deleteAsked'), signal('sleepEdit.deleted')].reduce(guideReducer, state);
    expect(again).toMatchObject({ kind: 'ended', how: 'done' });
  });

  it.each([
    ['a detected nap', { kind: 'nap', source: 'detected', removed: false }, 'sleepEdit.deleted'],
    ['a nap added by hand', { kind: 'nap', source: 'manual', removed: false }, 'sleepEdit.deleted'],
    ['an edited nap', { kind: 'nap', source: 'edited', removed: false }, 'sleepEdit.restored'],
    ['a deleted sleep that comes back', { kind: 'night', source: 'detected', removed: true }, 'sleepEdit.restored'],
    ['a night', { kind: 'night', source: 'detected', removed: false }, null],
  ] as const)('%s reports %j as %s', (_, sleep, expected) => {
    expect(sleepRemovalSignal(sleep)).toBe(expected);
  });

  it('says that an edited nap reads differently', () => {
    expect(joinCopies(whyMissing('sleepEdit.delete', READY), en)).toContain(en('sleepx.editRestore'));
  });
});

describe('the step card', () => {
  it('counts, says one short step and reads both out', () => {
    const run = running(play('fixSleep', [go('/sleep')]));
    expect(guideStepView(run, READY, en)).toEqual({
      target: 'sleep.editRow',
      count: 'Step 1 of 3',
      text: 'Tap Edit sleep, at the bottom of the page.',
      announcement: 'Step 1 of 3. Tap Edit sleep, at the bottom of the page.',
      missing: 'Scroll the page: it can be further down, or under the edge of the screen.',
    });
    expect(guideStepView(run, READY, nl)?.text).toBe('Tik op Slaap bewerken, onderaan de pagina.');
  });

  it('shows nothing while the first screen opens', () => {
    expect(guideStepView(running(play('fixSleep', [])), READY, en)).toBeNull();
  });

  it('counts only the steps there are', () => {
    const context = { ...READY, alarmOn: true };
    expect(guideStepView(running(play('setAlarm', [go('/sleep/tonight')], context)), context, en)?.count).toBe('Step 1 of 2');
  });
});

describe('a guide that cannot be followed', () => {
  it.each<[Partial<GuideDayFacts>, GuideId, string]>([
    [{ night: 'none' }, 'fixSleep', 'No night was recorded for this day, so there are no times to change. A nap can be added by hand. Pick another day first, then open this again.'],
    [{ night: 'removed' }, 'fixSleep', 'This night was deleted. Restore it first, then its times can be changed.'],
    [{ recorded: false, night: 'none', naps: 0, workouts: 0 }, 'fixSleep', 'There is no data for this day. Pick another day first, then open this again.'],
    [{ workouts: 0 }, 'removeWorkout', 'There is no activity to remove on this day. A strength session is removed on its own page. Pick another day first, then open this again.'],
    [{ naps: 0 }, 'removeNap', 'There is no nap on this day. Pick another day first, then open this again.'],
  ])('%j: %s says so before it starts', (change, guide, text) => {
    expect(joinCopies(guideBlocked(guide, onDay(change)) ?? [], en)).toBe(text);
  });

  it('never points at arrows or a switcher of a screen that is not open', () => {
    for (const guide of GUIDE_IDS) {
      for (const change of [{ night: 'none' }, { naps: 0 }, { workouts: 0 }, { recorded: false }] as const) {
        for (const t of [en, nl]) expect(joinCopies(guideBlocked(guide, onDay(change)) ?? [], t)).not.toMatch(/arrows|pijlen|at the top|bovenaan/);
      }
    }
  });

  it('judges the day in view, not one an edit screen was left on', () => {
    expect(guideBlocked('removeNap', { ...READY, edit: EMPTY_DAY })).toBeNull();
  });

  it('is not blocked by the range that is open', () => {
    for (const guide of GUIDE_IDS) expect(guideBlocked(guide, { ...READY, range: 'week' })).toBeNull();
  });
});

describe('"Don\'t see it?"', () => {
  it('describes the day of the edit screen, which has its own arrows', () => {
    const moved: GuideContext = { ...READY, edit: EMPTY_DAY };
    expect(joinCopies(whyMissing('sleepEdit.list', moved), en)).toBe('There is no nap on this day. Pick another day with the arrows.');
    expect(joinCopies(whyMissing('sleepEdit.times', moved), nl)).toMatch(/Kies een andere dag met de pijlen\.$/);
    const back: GuideContext = { ...READY, view: EMPTY_DAY, edit: DAY };
    expect(blockedReason('sleepEdit.list', back)).toBeNull();
    expect(blockedReason('sleepEdit.times', back)).toBeNull();
  });

  it('describes the day in view on the other screens', () => {
    expect(joinCopies(whyMissing('training.workouts', { ...READY, view: EMPTY_DAY, edit: DAY }), en)).toMatch(/Pick another day at the top\.$/);
  });

  it('names the range when the control is on another one', () => {
    expect(joinCopies(whyMissing('training.workouts', { ...READY, range: 'week' }), en)).toBe('It is on the view of one day. Choose Day at the top.');
    expect(blockedReason('sleep.editRow', READY)).toBeNull();
  });

  it('says where to look when the control does exist', () => {
    expect(joinCopies(whyMissing('alarm.save', READY), en)).toBe('Save is off until you change something, and while the band is connecting or syncing.');
    expect(joinCopies(whyMissing('alarm.time', READY), en)).toBe('It is in the part Alarm. Choose it at the top.');
    expect(joinCopies(whyMissing('tabBar.add', READY), nl)).toBe('De plus staat in de balk onderaan Vandaag, Slaap, Training en Gezondheid.');
    for (const target of GUIDE_TARGETS) for (const t of [en, nl]) expect(joinCopies(whyMissing(target, READY), t)).not.toMatch(/\{\w+\}/);
  });
});

describe('what a guide knows about the day', () => {
  const days = createFixtureDays(FIXTURE_NOW);
  const source: GuideSource = { days, day: null, editDay: null, range: 'day', sleepEdits: [], activities: [], alarmOn: false, napMaxS: NAP_MAX_S };

  function dayWhere(predicate: (day: DayRecord) => boolean): DayRecord {
    const found = days.find(predicate);
    if (found === undefined) throw new Error('the fixture has no such day');
    return found;
  }

  const withoutNight = dayWhere((d) => d.sleep.periods.length === 0);

  function deleted(day: DayRecord, fromHour: number, hours: number): SleepEditRow {
    const onset = day.start + fromHour * HOUR_S;
    const offset = onset + hours * HOUR_S;
    return { id: 1, deviceId: day.deviceId, targetOnset: onset, targetOffset: offset, onset, offset, removed: true, createdAt: day.start };
  }

  it('reads the night, naps and workouts of the day in view', () => {
    const day = dayWhere((d) => d.workouts.length > 0 && d.sleep.periods.some((p) => !p.nap));
    expect(guideContext({ ...source, day: day.day }).view).toMatchObject({ day: day.day, recorded: true, night: 'recorded', workouts: day.workouts.length });
    expect(guideContext({ ...source, day: withoutNight.day }).view).toMatchObject({ recorded: true, night: 'none', naps: 0 });
  });

  it('keeps the day of the edit screen apart from the day in view', () => {
    const night = dayWhere((d) => d.sleep.periods.some((p) => !p.nap));
    const context = guideContext({ ...source, day: night.day, editDay: withoutNight.day });
    expect(context.view).toMatchObject({ day: night.day, night: 'recorded' });
    expect(context.edit).toMatchObject({ day: withoutNight.day, night: 'none' });
    expect(guideContext({ ...source, day: night.day }).edit).toBeNull();
  });

  it('tells a deleted night from a missing one', () => {
    expect(guideContext({ ...source, sleepEdits: [deleted(withoutNight, 1, 7)], day: withoutNight.day }).view.night).toBe('removed');
  });

  it('does not take a deleted nap for a deleted night', () => {
    const nap = deleted(withoutNight, 14, 1);
    expect(editableSleeps(withoutNight, [nap])[0]).toMatchObject({ kind: 'night', removed: true });
    const { view } = guideContext({ ...source, sleepEdits: [nap], day: withoutNight.day });
    expect(view).toMatchObject({ night: 'none', naps: 0 });
    expect(joinCopies(guideBlocked('fixSleep', { ...READY, view }) ?? [], en)).toMatch(/^No night was recorded/);
  });

  it('draws the line at the longest nap there can be', () => {
    const nightOf = (hours: number): string => guideContext({ ...source, sleepEdits: [deleted(withoutNight, 2, hours)], day: withoutNight.day }).view.night;
    expect(nightOf(4)).toBe('none');
    expect(nightOf(4.5)).toBe('removed');
  });

  it('a deleted nap leaves a recorded night and the other naps alone', () => {
    const day = dayWhere((d) => d.sleep.periods.some((p) => !p.nap));
    const other: SleepPeriodRecord = { onset: day.start + 15 * HOUR_S, offset: day.start + 16 * HOUR_S, asleepS: HOUR_S, inBedS: HOUR_S, nap: true, source: 'detected', editId: null };
    const withNap: DayRecord = { ...day, sleep: { ...day.sleep, periods: [...day.sleep.periods, other] } };
    const { view } = guideContext({ ...source, days: [withNap], sleepEdits: [deleted(withNap, 12, 1)], day: withNap.day });
    expect(view).toMatchObject({ night: 'recorded', naps: day.sleep.periods.filter((p) => p.nap).length + 1 });
  });

  it('knows a day that is not there', () => {
    expect(guideContext(source).view).toEqual({ day: null, recorded: false, night: 'none', naps: 0, workouts: 0 });
    expect(guideContext({ ...source, day: '2020-01-01' }).view.recorded).toBe(false);
  });
});

describe('target registry', () => {
  const rect = (y: number): TargetRect => ({ x: 10, y, width: 100, height: 48 });
  const measured = (value: TargetRect | null) => async (): Promise<TargetRect | null> => value;

  it('measures what is registered and forgets what is gone', async () => {
    const registry = createTargetRegistry();
    expect(registry.has('alarm.save')).toBe(false);
    expect(await registry.measure('alarm.save')).toBeNull();
    const remove = registry.register('alarm.save', measured(rect(200)));
    expect(registry.has('alarm.save')).toBe(true);
    expect(await registry.measure('alarm.save')).toEqual(rect(200));
    remove();
    remove();
    expect(registry.has('alarm.save')).toBe(false);
  });

  it('uses the newest of two screens that show the same control', async () => {
    const registry = createTargetRegistry();
    const first = registry.register('sleepEdit.save', measured(rect(1)));
    const second = registry.register('sleepEdit.save', measured(rect(2)));
    expect(await registry.measure('sleepEdit.save')).toEqual(rect(2));
    second();
    expect(await registry.measure('sleepEdit.save')).toEqual(rect(1));
    first();
    expect(await registry.measure('sleepEdit.save')).toBeNull();
  });

  it('gives nothing for a control without a size, or one that cannot be measured', async () => {
    const registry = createTargetRegistry();
    for (const value of [null, { ...rect(0), width: 0 }, { ...rect(0), y: Number.NaN }]) {
      const remove = registry.register('alarm.time', measured(value));
      expect(await registry.measure('alarm.time')).toBeNull();
      remove();
    }
    registry.register('alarm.time', async () => {
      throw new Error('gone');
    });
    expect(await registry.measure('alarm.time')).toBeNull();
  });

  it('drops a measurement of a control that went away meanwhile', async () => {
    const registry = createTargetRegistry();
    let finish: (value: TargetRect) => void = () => undefined;
    const remove = registry.register('alarm.time', () => new Promise((resolve) => (finish = resolve)));
    const result = registry.measure('alarm.time');
    remove();
    finish(rect(5));
    expect(await result).toBeNull();
  });

  it('knows which day a screen with its own arrows is on', () => {
    const registry = createTargetRegistry();
    expect(registry.dayOn('/sleep/edit')).toBeNull();
    const first = registry.showDay('/sleep/edit', '2026-01-10');
    const second = registry.showDay('/sleep/edit', '2026-01-09');
    first();
    expect(registry.dayOn('/sleep/edit')).toBe('2026-01-09');
    second();
    expect(registry.dayOn('/sleep/edit')).toBeNull();
  });

  it('tells subscribers until they stop listening', () => {
    const registry = createTargetRegistry();
    const listener = jest.fn();
    const stop = registry.subscribe(listener);
    const remove = registry.register('tabBar.add', measured(rect(0)));
    remove();
    remove();
    registry.showDay('/sleep/edit', '2026-01-10');
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    registry.register('tabBar.add', measured(rect(0)));
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['in view', rect(300), 0],
    ['above', rect(40), -60],
    ['below', rect(700), 148],
    ['taller than the room', { ...rect(250), height: 900 }, 150],
  ])('scrolls a control that is %s into the free part of the window', (_, target, by) => {
    expect(scrollNeeded(target, { top: 100, bottom: 600 })).toBe(by);
  });
});

describe('where the tour card goes', () => {
  const room = { top: 40, bottom: 756 };
  const card = 350;
  const control = (y: number, height = 100): TargetRect => ({ x: 12, y, width: 336, height });

  it.each([
    ['high on the screen, below it', control(100), 100 + 100 + 16],
    ['low on the screen, above it', control(600), 600 - 16 - card],
  ])('puts the card next to a control %s', (_, target, top) => {
    expect(cardTop(target, card, room, 16)).toBe(top);
  });

  it.each([
    ['between the bars', control(250, 300)],
    ['taller than the screen', control(-200, 1400)],
    ['partly under the gesture bar', control(700, 200)],
  ])('keeps the whole card, buttons included, inside the safe area for a control %s', (_, target) => {
    const top = cardTop(target, card, room, 16);
    expect(top).toBeGreaterThanOrEqual(room.top);
    expect(top + card).toBeLessThanOrEqual(room.bottom);
  });

  it('pins the card to the bottom edge when nothing fits beside the control, so Next stays in reach', () => {
    expect(cardTop(control(-200, 1400), card, room, 16)).toBe(room.bottom - card);
  });

  it.each([
    ['beside a control', control(100)],
    ['with no control', null],
  ])('starts below the status bar when the card is taller than the room, %s', (_, target) => {
    expect(cardTop(target, 900, room, 16)).toBe(room.top);
  });

  it('puts the card above a control in the lower half when it fits on both sides', () => {
    expect(cardTop(control(420, 20), 200, room, 16)).toBe(420 - 16 - 200);
  });

  it('puts a card with no control a third of the way down the room', () => {
    expect(cardTop(null, card, room, 16)).toBe(Math.round(room.top + (room.bottom - room.top - card) / 3));
  });
});
