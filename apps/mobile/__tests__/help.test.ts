import { existsSync } from 'fs';
import { join } from 'path';
import { Platform } from 'react-native';

import { HELP_ENTRIES, HELP_GROUPS, helpAnswerHref, helpEntry, helpEntryView, helpForBand, helpGroupFromParam, helpGroups, helpPage, searchHelp, type HelpContext, type HelpEntryView, type HelpGroupView } from '@/data/help';
import { REPORT_NOTICE } from '@/data/problemReport';
import { allTranslations, translate } from '@/i18n';
import { copyText } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';
import { GUIDE_IDS } from '@/ui/guide/guides';
import type { DeviceStateId } from '@/ui/manage/deviceState';

const APP_DIR = join(__dirname, '..', 'src', 'app');
const ANDROID: HelpContext = { smartWakeAvailable: true };

const en: TFunction = (key, params) => translate('en', key, params);
const nl: TFunction = (key, params) => translate('nl', key, params);
const LANGUAGES = [
  ['en', en],
  ['nl', nl],
] as const;

function ids(groups: readonly HelpGroupView[]): string[] {
  return groups.flatMap((group) => group.entries.map((entry) => entry.id));
}

function view(id: string, t: TFunction = en, context: HelpContext = ANDROID): HelpEntryView {
  const entry = helpEntry(id);
  if (entry === null) throw new Error(`no help entry ${id}`);
  return helpEntryView(entry, context, t);
}

function answer(id: string, t: TFunction = en, context: HelpContext = ANDROID): string {
  return view(id, t, context).paragraphs.join(' ');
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

  it.each(LANGUAGES)('answers every question without a placeholder left over (%s)', (_, t) => {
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

  it.each(LANGUAGES)('names controls as they are labelled (%s)', (_, t) => {
    expect(view('removeNap', t).paragraphs[0]).toContain(t('lastNight.edit'));
    expect(view('removeNap', t).paragraphs[0]).toContain(t('editSleep.delete'));
  });

  it('spells out the four levels', () => {
    expect(view('levels').paragraphs).toEqual(['Level A: Measured by the band itself', 'Level B: Own model, calibrated', 'Level C: Own method, different outcome', 'Level D: Raw data only']);
  });
});

describe('answers that must stay true', () => {
  it.each(LANGUAGES)('a report says when its lines reach GitHub, with the words shown before it opens (%s)', (_, t) => {
    expect(view('report', t).paragraphs).toContain(copyText(REPORT_NOTICE, t));
    expect(answer('report', t)).not.toMatch(/nothing is sent|niets verstuurd/);
  });

  it('the data lock is told as a report, about a certificate on the band', () => {
    expect(answer('lock')).toMatch(/^Reported for firmware 50\.43 and later: the band gives its history only while it holds a valid certificate/);
    expect(answer('lock', nl)).toMatch(/^Gemeld voor firmware 50\.43 en later/);
    expect(answer('lock')).not.toContain(en('lock.locked.body'));
  });

  it('syncing by itself says what Android and an iPhone do in the background, and what it needs', () => {
    const real = Platform.OS;
    try {
      Platform.OS = 'android';
      expect(answer('syncSelf')).toMatch(/^Yes, with a paired band near your phone\. About every two hours Android/);
      expect(answer('syncSelf')).toContain('“Sync in the background”');
      expect(answer('syncSelf', nl)).toMatch(/^Ja, met een gekoppelde band/);
      Platform.OS = 'ios';
      expect(answer('syncSelf')).toMatch(/^Yes, with a paired band near your phone\. About every two hours/);
      expect(answer('syncSelf')).toContain('still being tested on iPhone');
      expect(answer('syncSelf')).toContain('app switcher');
      expect(answer('syncSelf', nl)).toMatch(/^Ja, met een gekoppelde band/);
      expect(answer('syncSelf', en, { smartWakeAvailable: false })).toMatch(/^Partly\. .*allow OpenHoop to use Bluetooth/);
      expect(answer('syncSelf', nl, { smartWakeAvailable: false })).toMatch(/^Deels\./);
    } finally {
      Platform.OS = real;
    }
  });

  it.each(LANGUAGES)('a backup answer names the place its link opens (%s)', (_, t) => {
    const { links, paragraphs } = view('backup', t);
    expect(links).toHaveLength(1);
    expect(paragraphs[0]).toContain(`${t('you.title')}, ${links[0]?.label ?? 'no link'}`);
    expect(view('export', t).paragraphs[0]).toContain(links[0]?.label ?? 'no link');
  });

  it('says the copy is locked with a passphrase that cannot be recovered', () => {
    expect(answer('backup')).toContain('“Copy of your data” makes a backup locked with a passphrase you choose');
    expect(answer('backup')).toContain('A forgotten passphrase cannot be recovered.');
    expect(answer('backup', nl)).toContain('Een vergeten wachtzin kan niemand terughalen.');
  });

  it('the next alarm needs a sync, also in the note on the alarm itself', () => {
    const next = (context: HelpContext): string | undefined => helpEntry('alarmNextDay')?.answer(context)[0]?.key;
    expect(next({ smartWakeAvailable: true })).toBe('alarmx.rearmNote');
    expect(next({ smartWakeAvailable: false })).toBe('alarmx.rearmWarning');
    expect(en('alarmx.rearmWarning')).toContain('Sync after a ring');
    expect(nl('alarmx.rearmWarning')).toContain('Synchroniseer na een alarm');
    for (const language of ['en', 'nl'] as const) {
      const stale = Object.entries(allTranslations[language]).filter(([, text]) => /Open the app after a ring|Open de app na een alarm/.test(text));
      expect(stale).toEqual([]);
    }
  });

  it.each(LANGUAGES)('using the official app comes with its firmware warning first (%s)', (_, t) => {
    expect(view('switchApps', t).paragraphs[0]).toBe(t('help.a.officialFirmware'));
    expect(t('help.a.officialFirmware')).toMatch(/firmware/);
  });

  it.each(LANGUAGES)('only Readiness is said to compare you with your own days (%s)', (_, t) => {
    const text = answer('differ', t);
    expect(text).toContain(t('score.readiness'));
    expect(text).toContain(t('metric.sleepScore'));
    expect(text).toContain(t('score.load'));
    expect(text).toMatch(/fitted on one wearer|op één drager zijn afgestemd/);
  });

  it.each(LANGUAGES)('where the data is names the files outside the database and what is shared (%s)', (_, t) => {
    const real = Platform.OS;
    try {
      Platform.OS = 'android';
      expect(answer('where', t)).toContain('CSV');
      expect(answer('where', t)).toContain(t('set.rawSessions'));
      expect(answer('where', t)).toMatch(/widget/);
      expect(answer('where', t)).toContain('Health Connect');
      Platform.OS = 'ios';
      expect(answer('where', t)).toContain('iCloud');
    } finally {
      Platform.OS = real;
    }
  });

  it('tells the data lock on the band page the same way as in Help', () => {
    expect(en('lock.locked.body')).toMatch(/^Reported for firmware 50\.43 and later: the band holds its history back while it has no valid certificate signed by its maker\./);
    expect(nl('lock.locked.body')).toMatch(/^Gemeld voor firmware 50\.43 en later/);
    for (const t of [en, nl]) expect(t('lock.locked.body')).not.toMatch(/third-party|derden/);
  });

  it('gives no number of days for the band’s history', () => {
    for (const t of [en, nl]) expect(t('states.dataAtRisk.body', { days: 7 }).replace('7', '')).not.toMatch(/\d/);
    expect(answer('syncOften')).not.toMatch(/\d/);
    expect(answer('syncOften', nl)).not.toMatch(/\d/);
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
    expect(ids(searchHelp('kopie', ANDROID, nl))).toContain('backup');
    expect(ids(searchHelp('passphrase', ANDROID, en))).toContain('backup');
    expect(ids(searchHelp('firmware', ANDROID, en))).toEqual(expect.arrayContaining(['firmware', 'lock', 'report']));
  });

  it('keeps the groups and shows everything without words', () => {
    expect(searchHelp('  ', ANDROID, en)).toEqual(helpGroups(ANDROID, en));
    expect(searchHelp('zzz', ANDROID, en)).toEqual([]);
  });
});

describe('the Answers page', () => {
  it('opens with the questions people ask most, in order', () => {
    const page = helpPage(ANDROID, en);
    expect(page.often.map((entry) => entry.question)).toEqual([
      'What do the three rings mean?',
      'Why is there no number?',
      'What is my usual range?',
      'The band did not sync. What now?',
      'How do I change last night’s times?',
      'How do I move to a new phone?',
      'What do levels A to D mean?',
    ]);
    expect(page.often.find((entry) => entry.id === 'fixSleep')?.guide).toBe('fixSleep');
  });

  it('answers the rings with the names the rings carry', () => {
    expect(answer('rings')).toBe('Sleep score: how much of the sleep you needed you got. Readiness: how ready your body is, 50 is a usual night. Load: how hard your heart worked today. Each goes from 0 to 100.');
    expect(answer('rings', nl)).toMatch(/^Slaapscore: .* Paraatheid: .* Belasting: /);
  });

  it('lists the tours with their number of stops', () => {
    expect(helpPage(ANDROID, nl).tours.map((tour) => `${tour.title}, ${tour.stops}`)).toEqual(['Vandaag, 5 stops', 'Je nacht, 6 stops', 'Training en Belasting, 5 stops', 'Je band, 3 stops']);
  });

  it('has the rows for when an answer is not enough, on screens that exist', () => {
    const page = helpPage(ANDROID, en);
    expect(page.more.map((row) => [row.title, row.sub])).toEqual([
      ['Band page', 'Syncs, and why one did not happen'],
      ['Phone self-test', 'Checks storage, time and Bluetooth'],
      ['Ask the coach', 'Answers with your own numbers, if you use it'],
    ]);
    for (const row of page.more) expect(routeExists(typeof row.href === 'string' ? row.href : row.href.pathname)).toBe(true);
  });

  it('opens a question in its own group from a link, and takes only a known group', () => {
    expect(helpAnswerHref('fixSleep')).toEqual({ pathname: '/help/answers', params: { group: 'find', open: 'fixSleep' } });
    expect(helpAnswerHref('nothing')).toBe('/help/answers');
    expect(helpGroupFromParam('sync')).toBe('sync');
    expect(helpGroupFromParam('<b>sync</b>')).toBeNull();
    expect(helpGroupFromParam(['sync'])).toBeNull();
  });

  it('still keeps every question for search', () => {
    expect(helpPage(ANDROID, en).groups.flatMap((group) => group.entries)).toHaveLength(HELP_ENTRIES.length);
  });
});
