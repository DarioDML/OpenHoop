import { existsSync } from 'fs';
import { join } from 'path';

import { HELP_ENTRIES, HELP_GROUPS, helpEntry, helpForBand, helpGroups, searchHelp, type HelpContext, type HelpGroupView } from '@/data/help';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { GUIDE_IDS } from '@/ui/guide/guides';
import type { DeviceStateId } from '@/ui/manage/deviceState';

const APP_DIR = join(__dirname, '..', 'src', 'app');
const ANDROID: HelpContext = { smartWakeAvailable: true };

const en: TFunction = (key, params) => translate('en', key, params);
const nl: TFunction = (key, params) => translate('nl', key, params);

function ids(groups: readonly HelpGroupView[]): string[] {
  return groups.flatMap((group) => group.entries.map((entry) => entry.id));
}

function routeExists(path: string): boolean {
  const rel = path.slice(1);
  return existsSync(join(APP_DIR, `${rel}.tsx`)) || existsSync(join(APP_DIR, rel, 'index.tsx'));
}

describe('help content', () => {
  it('has every group, in order, with questions in each', () => {
    const groups = helpGroups(ANDROID, en);
    expect(groups.map((group) => group.group)).toEqual(HELP_GROUPS);
    for (const group of groups) expect(group.entries.length).toBeGreaterThan(0);
  });

  it('gives every question its own id', () => {
    const all = HELP_ENTRIES.map((entry) => entry.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each([
    ['en', en],
    ['nl', nl],
  ] as const)('answers every question without a placeholder left over (%s)', (_, t) => {
    for (const smartWakeAvailable of [true, false]) {
      for (const entry of helpGroups({ smartWakeAvailable }, t).flatMap((group) => group.entries)) {
        expect(entry.question).toMatch(/\?$/);
        expect(entry.paragraphs.length).toBeGreaterThan(0);
        for (const text of [entry.question, ...entry.paragraphs]) expect(text).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it('links only to screens that exist', () => {
    for (const entry of helpGroups(ANDROID, en).flatMap((group) => group.entries)) {
      for (const { href } of entry.links) expect(routeExists(typeof href === 'string' ? href : href.pathname)).toBe(true);
    }
  });

  it('offers every guide from a question', () => {
    const offered = new Set(HELP_ENTRIES.flatMap((entry) => (entry.guide === undefined ? [] : [entry.guide])));
    expect([...offered].sort()).toEqual([...GUIDE_IDS].sort());
  });

  it('names controls as they are labelled', () => {
    const entry = helpGroups(ANDROID, nl)
      .flatMap((group) => group.entries)
      .find((e) => e.id === 'removeNap');
    expect(entry?.paragraphs[0]).toContain(nl('lastNight.edit'));
    expect(entry?.paragraphs[0]).toContain(nl('editSleep.delete'));
  });

  it('spells out the four levels', () => {
    const entry = helpGroups(ANDROID, en)
      .flatMap((group) => group.entries)
      .find((e) => e.id === 'levels');
    expect(entry?.paragraphs).toEqual(['Level A: Measured by the band itself', 'Level B: Own model, calibrated', 'Level C: Own method, different outcome', 'Level D: Raw data only']);
  });

  it('says what the phone can do about the next alarm', () => {
    const answer = (context: HelpContext): string | undefined => helpEntry('alarmNextDay')?.answer(context)[0]?.key;
    expect(answer({ smartWakeAvailable: true })).toBe('alarmx.rearmNote');
    expect(answer({ smartWakeAvailable: false })).toBe('alarmx.rearmWarning');
  });
});

describe('help for what the band page shows', () => {
  it.each<[DeviceStateId, string]>([
    ['notConnected', 'notConnected'],
    ['dataAtRisk', 'syncOften'],
    ['syncing', 'syncStopped'],
    ['waitingForData', 'firstNight'],
    ['firstDay', 'firstNight'],
    ['charging', 'charging'],
    ['lowBattery', 'charging'],
  ])('%s opens %s', (state, id) => {
    expect(helpForBand(state, 'open')?.id).toBe(id);
  });

  it('a locked band comes first, and a band without a problem has no question', () => {
    expect(helpForBand('lowBattery', 'locked')?.id).toBe('lock');
    expect(helpForBand(null, 'locked')?.id).toBe('lock');
    expect(helpForBand(null, 'open')).toBeNull();
  });
});

describe('help search', () => {
  it('finds a question in either language', () => {
    expect(ids(searchHelp('alarm phone off', ANDROID, en))).toContain('alarmAlone');
    expect(ids(searchHelp('wekker', ANDROID, en))).toContain('setAlarm');
    expect(ids(searchHelp('backup', ANDROID, nl))).toContain('backup');
    expect(ids(searchHelp('firmware', ANDROID, en))).toEqual(expect.arrayContaining(['firmware', 'lock', 'report']));
  });

  it('keeps the groups and shows everything without words', () => {
    expect(searchHelp('  ', ANDROID, en)).toEqual(helpGroups(ANDROID, en));
    expect(searchHelp('zzz', ANDROID, en)).toEqual([]);
  });
});
