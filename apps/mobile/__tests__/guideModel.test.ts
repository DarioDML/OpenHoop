import type { DayRecord, SleepEditRow } from '@openhoop/core';
import { existsSync } from 'fs';
import { join } from 'path';

import { createFixtureDays } from '@/data/fixtureSource';
import { translate } from '@/i18n';
import { copyText } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';
import { GUIDES, GUIDE_IDS, GUIDE_SIGNALS, GUIDE_TARGETS, blockedReason, guideBlocked, guideContext, stepsFor, whyMissing, type GuideContext, type GuideId, type GuideSignal } from '@/ui/guide/guides';
import { GUIDE_IDLE, guideReducer, guideStepView, normalPath, type GuideEvent, type GuideRun, type GuideState } from '@/ui/guide/machine';
import { createTargetRegistry, scrollNeeded, type TargetRect } from '@/ui/guide/targets';

import { FIXTURE_NOW } from './support/appData';

const APP_DIR = join(__dirname, '..', 'src', 'app');
const en: TFunction = (key, params) => translate('en', key, params);
const nl: TFunction = (key, params) => translate('nl', key, params);

const READY: GuideContext = { day: '2026-01-10', range: 'day', recorded: true, night: 'recorded', naps: 1, workouts: 1, alarmOn: false };

function play(guide: GuideId, events: readonly GuideEvent[], context: GuideContext = READY): GuideState {
  return events.reduce<GuideState>(guideReducer, guideReducer(GUIDE_IDLE, { type: 'start', guide, context }));
}

function running(state: GuideState): GuideRun {
  if (state.kind !== 'running') throw new Error(`expected a running guide, got ${state.kind}`);
  return state.run;
}

const go = (path: string): GuideEvent => ({ type: 'path', path });
const signal = (name: GuideSignal): GuideEvent => ({ type: 'signal', signal: name });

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
    expect(new Set(steps.map((step) => step.target))).toEqual(new Set(GUIDE_TARGETS));
    expect(new Set(steps.map((step) => step.done).filter((done) => done !== 'arrive'))).toEqual(new Set(GUIDE_SIGNALS));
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
    expect(GUIDES.removeNap.open({ ...READY, day: null })).toEqual({ pathname: '/sleep/edit', params: {} });
    expect(GUIDES.setAlarm.open(READY)).toEqual({ pathname: '/sleep/tonight', params: { section: 'alarm' } });
  });

  it('does not ask to turn on an alarm that is on', () => {
    expect(stepsFor('setAlarm', READY).map((step) => step.target)).toEqual(['alarm.enabled', 'alarm.time', 'alarm.save']);
    expect(stepsFor('setAlarm', { ...READY, alarmOn: true }).map((step) => step.target)).toEqual(['alarm.time', 'alarm.save']);
  });
});

describe('a run', () => {
  it('starts when its first screen is open, whatever pages come before it', () => {
    expect(running(play('fixSleep', [])).opening).toBe(true);
    expect(running(play('fixSleep', [go('/you')])).opening).toBe(true);
    expect(running(play('fixSleep', [go('/you'), go('/(tabs)/sleep')]))).toMatchObject({ opening: false, index: 0 });
  });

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

  it('can be left at any moment, also while opening', () => {
    expect(play('fixSleep', [{ type: 'exit' }])).toEqual({ kind: 'ended', guide: 'fixSleep', how: 'exit' });
    expect(play('fixSleep', [go('/sleep'), { type: 'exit' }])).toMatchObject({ kind: 'ended', how: 'exit' });
  });

  it('does nothing when no guide runs', () => {
    const ended = play('fixSleep', [{ type: 'exit' }]);
    for (const event of [go('/sleep'), signal('sleepEdit.saved'), { type: 'exit' } as const]) {
      expect(guideReducer(GUIDE_IDLE, event)).toBe(GUIDE_IDLE);
      expect(guideReducer(ended, event)).toBe(ended);
    }
  });

  it('can start again, and another guide takes over', () => {
    const ended = play('fixSleep', [{ type: 'exit' }]);
    expect(running(guideReducer(ended, { type: 'start', guide: 'setAlarm', context: READY })).guide).toBe('setAlarm');
    const other = guideReducer(play('fixSleep', [go('/sleep')]), { type: 'start', guide: 'removeNap', context: READY });
    expect(running(other)).toMatchObject({ guide: 'removeNap', index: 0, opening: true });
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

describe('the step card', () => {
  it('counts, says one short step and reads both out', () => {
    const run = running(play('fixSleep', [go('/sleep')]));
    expect(guideStepView(run, READY, en)).toEqual({
      target: 'sleep.editRow',
      count: 'Step 1 of 3',
      text: 'Tap Edit sleep, at the end of the day.',
      announcement: 'Step 1 of 3. Tap Edit sleep, at the end of the day.',
      missing: 'Scroll the page: it can be further down, or under the edge of the screen.',
    });
    expect(guideStepView(run, READY, nl)?.text).toBe('Tik op Slaap bewerken, onderaan de dag.');
  });

  it('shows nothing while the first screen opens', () => {
    expect(guideStepView(running(play('fixSleep', [])), READY, en)).toBeNull();
  });

  it('counts only the steps there are', () => {
    const context = { ...READY, alarmOn: true };
    expect(guideStepView(running(play('setAlarm', [go('/sleep/tonight')], context)), context, en)?.count).toBe('Step 1 of 2');
  });
});

describe('"Don\'t see it?"', () => {
  it.each<[Partial<GuideContext>, GuideId, string]>([
    [{ night: 'none' }, 'fixSleep', 'guide.why.noNight'],
    [{ night: 'removed' }, 'fixSleep', 'guide.why.nightRemoved'],
    [{ recorded: false, night: 'none', naps: 0, workouts: 0 }, 'fixSleep', 'guide.why.noDay'],
    [{ workouts: 0 }, 'removeWorkout', 'guide.why.noWorkout'],
    [{ naps: 0 }, 'removeNap', 'guide.why.noNap'],
  ])('%j: %s says so before it starts', (change, guide, key) => {
    expect(guideBlocked(guide, { ...READY, ...change })?.key).toBe(key);
  });

  it('a guide that can be followed is not blocked, whatever range is open', () => {
    for (const guide of GUIDE_IDS) expect(guideBlocked(guide, { ...READY, range: 'week' })).toBeNull();
  });

  it('names the range when the control is on another one', () => {
    const reason = whyMissing('training.workouts', { ...READY, range: 'week' });
    expect(copyText(reason, en)).toBe('It is on the view of one day. Choose Day at the top.');
    expect(blockedReason('sleep.editRow', READY)).toBeNull();
  });

  it('says where to look when the control does exist', () => {
    expect(copyText(whyMissing('alarm.save', READY), en)).toBe('Save is off until you change something, and while the band is connecting or syncing.');
    expect(copyText(whyMissing('tabBar.add', READY), nl)).toBe('De plus staat in de balk onderaan Vandaag, Slaap, Training en Gezondheid.');
    for (const target of GUIDE_TARGETS) for (const t of [en, nl]) expect(copyText(whyMissing(target, READY), t)).not.toMatch(/\{\w+\}/);
  });
});

describe('what a guide knows about the day', () => {
  const days = createFixtureDays(FIXTURE_NOW);
  const source = { days, range: 'day' as const, sleepEdits: [], activities: [], alarmOn: false };

  function withNight(predicate: (day: DayRecord) => boolean): DayRecord {
    const found = days.find(predicate);
    if (found === undefined) throw new Error('the fixture has no such day');
    return found;
  }

  it('reads the night, naps and workouts of the day in view', () => {
    const day = withNight((d) => d.workouts.length > 0 && d.sleep.periods.some((p) => !p.nap));
    expect(guideContext({ ...source, day: day.day })).toMatchObject({ day: day.day, recorded: true, night: 'recorded', workouts: day.workouts.length });
    const without = withNight((d) => d.sleep.periods.length === 0);
    expect(guideContext({ ...source, day: without.day })).toMatchObject({ recorded: true, night: 'none', naps: 0 });
  });

  it('tells a deleted night from a missing one', () => {
    const without = withNight((d) => d.sleep.periods.length === 0);
    const edit: SleepEditRow = { id: 1, deviceId: without.deviceId, targetOnset: without.start + 3600, targetOffset: without.start + 7 * 3600, onset: without.start + 3600, offset: without.start + 7 * 3600, removed: true, createdAt: without.start };
    expect(guideContext({ ...source, sleepEdits: [edit], day: without.day }).night).toBe('removed');
  });

  it('knows a day that is not there', () => {
    expect(guideContext({ ...source, day: null })).toMatchObject({ recorded: false, night: 'none', naps: 0, workouts: 0 });
    expect(guideContext({ ...source, day: '2020-01-01' }).recorded).toBe(false);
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

  it('tells subscribers until they stop listening', () => {
    const registry = createTargetRegistry();
    const seen: string[] = [];
    const stop = registry.subscribe((id) => seen.push(id));
    const remove = registry.register('tabBar.add', measured(rect(0)));
    remove();
    stop();
    registry.register('tabBar.add', measured(rect(0)));
    expect(seen).toEqual(['tabBar.add', 'tabBar.add']);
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
