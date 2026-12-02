import { createFixtureDevice } from '@/data/fixtureSource';
import {
  ALL_PARTS,
  REPORT_FORMS,
  REPORT_TEXT_MAX,
  REPORT_TOPICS,
  reportDraft,
  reportFacts,
  reportFields,
  reportForm,
  reportNumber,
  reportPartViews,
  reportText,
  type ReportInput,
  type ReportSource,
  type ReportTopic,
} from '@/data/problemReport';
import type { DeviceStatus } from '@/data/types';
import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';

import { FIXTURE_NOW } from './support/appData';

const en: TFunction = (key, params) => translate('en', key, params);
const nl: TFunction = (key, params) => translate('nl', key, params);

/** 2026-01-10 07:10 UTC. */
const SYNCED_AT = 1_768_029_000;
const ANDROID: ReportSource = { appVersion: '1.2.0', os: 'android', platformVersion: 35, device: { model: 'MG', firmware: '50.43.2.0' }, lastSync: { atS: SYNCED_AT, stopped: 'idle' } };
const IOS: ReportSource = { ...ANDROID, os: 'ios', platformVersion: '26.1' };
const NUMBER = reportNumber('HRV', '2026-01-10', 'hrv.rmssd5m@1', 0.91);

function input(over: Partial<ReportInput> = {}): ReportInput {
  return { topic: 'number', what: 'Missing this morning.', parts: ALL_PARTS, facts: reportFacts(ANDROID), number: NUMBER, ...over };
}

function params(url: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(url.slice(url.indexOf('?') + 1)));
}

describe('problem report', () => {
  it.each<[ReportTopic, string]>([
    ['number', 'wrong-number.yml'],
    ['sync', 'bug.yml'],
    ['screen', 'bug.yml'],
    ['other', 'bug.yml'],
  ])('%s opens the form %s', (topic, template) => {
    expect(REPORT_FORMS[reportForm(topic)]).toBe(template);
    expect(reportDraft(input({ topic })).url.startsWith(`https://github.com/DarioDML/OpenHoop/issues/new?template=${template}&`)).toBe(true);
  });

  it('fills the form of a number with the number, how it was made and the user’s words', () => {
    expect(params(reportDraft(input()).url)).toEqual({
      template: 'wrong-number.yml',
      version: 'OpenHoop 1.2.0',
      platform: 'Android API 35',
      band: 'MG, firmware 50.43.2.0; last sync 2026-01-10 07:10 UTC, stopped: idle',
      metric: 'HRV, 2026-01-10; calculation hrv.rmssd5m@1, coverage 91 %',
      shown: 'Missing this morning.',
    });
  });

  it('fills the other form with the user’s words as what happened', () => {
    expect(params(reportDraft(input({ topic: 'sync', number: null })).url)).toMatchObject({ template: 'bug.yml', what: 'Missing this morning.' });
  });

  it('leaves out every part the user switched off', () => {
    const off = { appPhone: false, band: false, lastSync: false, calculation: false };
    expect(params(reportDraft(input({ parts: off })).url)).toEqual({ template: 'wrong-number.yml', metric: 'HRV, 2026-01-10', shown: 'Missing this morning.' });
    expect(params(reportDraft(input({ parts: { ...ALL_PARTS, band: false } })).url).band).toBe('last sync 2026-01-10 07:10 UTC, stopped: idle');
    expect(params(reportDraft(input({ parts: { ...ALL_PARTS, lastSync: false } })).url).band).toBe('MG, firmware 50.43.2.0');
    expect(reportFields(input({ what: '   ' }))).not.toHaveProperty('shown');
  });

  it('gives the address only together with the lines it carries and the notice to show first', () => {
    const draft = reportDraft(input());
    const sent = params(draft.url);
    for (const line of draft.lines) expect(sent[line.field]).toBe(line.value);
    expect(Object.keys(sent).sort()).toEqual(['template', ...draft.lines.map((line) => line.field)].sort());
    expect(en(draft.notice.key)).toBe('Opening the form sends these lines to GitHub; nothing is posted until you submit. The issue is public.');
  });

  it('reads the same lines out as text to share or save', () => {
    expect(reportText(reportDraft(input({ topic: 'other', number: null })), en).split('\n')).toEqual([
      'App version: OpenHoop 1.2.0',
      'Phone system: Android API 35',
      'Band: MG, firmware 50.43.2.0; last sync 2026-01-10 07:10 UTC, stopped: idle',
      'What happened: Missing this morning.',
    ]);
    expect(reportText(reportDraft(input()), nl).split('\n')[3]).toBe('Getal: HRV, 2026-01-10; calculation hrv.rmssd5m@1, coverage 91 %');
  });

  it('keeps the user’s words short enough for an address', () => {
    expect(reportFields(input({ what: 'x'.repeat(5_000) })).shown).toHaveLength(REPORT_TEXT_MAX);
  });

  it.each<[string, ReportSource, string]>([
    ['the API level of Android, which is what the system reports', ANDROID, 'Android API 35'],
    ['the same level as text', { ...ANDROID, platformVersion: '35' }, 'Android API 35'],
    ['the version of iOS', IOS, 'iOS 26.1'],
    ['no Android release as if it were a level', { ...ANDROID, platformVersion: '15.0.1' }, 'Android API unknown'],
  ])('names %s', (_, source, platform) => {
    expect(reportFields(input({ facts: reportFacts(source) })).platform).toBe(platform);
  });

  it('says unknown for what it does not know', () => {
    const facts = reportFacts({ appVersion: undefined, os: 'ios', platformVersion: null, device: { model: null, firmware: null } });
    expect(reportFields(input({ facts, topic: 'other', number: null, what: '' }))).toEqual({ version: 'OpenHoop unknown', platform: 'iOS unknown', band: 'unknown' });
    expect(reportFacts({ ...ANDROID, lastSync: { atS: null, stopped: null } }).lastSync).toBeNull();
    expect(reportFacts({ ...ANDROID, lastSync: { atS: SYNCED_AT, stopped: null } }).lastSync).toEqual({ atS: SYNCED_AT, stopped: null });
  });
});

describe('the switches before a report goes out', () => {
  it('show the app and phone as they will go, and the rest by what they hold', () => {
    expect(reportPartViews(input(), en)).toEqual([
      { part: 'appPhone', title: 'App and phone', sub: 'OpenHoop 1.2.0, Android API 35' },
      { part: 'band', title: 'Band', sub: 'Model and firmware, no serial number' },
      { part: 'lastSync', title: 'Last sync', sub: 'Time, result and why it stopped' },
      { part: 'calculation', title: 'How the number was made', sub: 'Calculation and coverage, not the value' },
    ]);
  });

  it('offer how the number was made only for a number, and the last sync only after one', () => {
    expect(reportPartViews(input({ topic: 'sync', number: null }), en).map((p) => p.part)).toEqual(['appPhone', 'band', 'lastSync']);
    expect(reportPartViews(input({ facts: reportFacts({ ...ANDROID, lastSync: null }) }), nl).map((p) => p.title)).toEqual(['App en telefoon', 'Band', 'Hoe het getal gemaakt is']);
  });

  it('have a topic each in both languages', () => {
    for (const topic of REPORT_TOPICS) {
      expect(en(`report.topic.${topic}`)).not.toBe(nl(`report.topic.${topic}`));
    }
  });
});

describe('privacy of the problem report', () => {
  const SECRETS = { name: 'Band of Example Person', serial: '5AB0000001' };

  it('reads only the model and the firmware of the band', () => {
    const device: DeviceStatus = { ...createFixtureDevice(FIXTURE_NOW), name: SECRETS.name, serial: SECRETS.serial, configSnapshot: 'secret-config', batteryPercent: 61 };
    const facts = reportFacts({ ...ANDROID, device });
    expect(Object.keys(facts).sort()).toEqual(['appVersion', 'bandFirmware', 'bandModel', 'lastSync', 'osVersion', 'platform']);
    for (const topic of REPORT_TOPICS) {
      const url = decodeURIComponent(reportDraft(input({ topic, facts, what: '' })).url);
      for (const secret of [SECRETS.name, SECRETS.serial, 'secret-config', '61%']) expect(url).not.toContain(secret);
    }
  });

  it('never carries the value of the number, only its name, day and how it was made', () => {
    expect(Object.keys(NUMBER).sort()).toEqual(['calculation', 'coverage', 'day', 'metric']);
    expect(reportNumber('HRV', 'yesterday', 'whatever it was', 2)).toEqual({ metric: 'HRV', day: 'unknown', calculation: 'unknown', coverage: 1 });
  });

  it.each([
    ['a name', 'Band of Example Person'],
    ['a serial number', '5AB0000001'],
    ['a long number', '20260110123456'],
    ['an address', 'person@example.com'],
    ['another field', '50.43&what=secret'],
    ['a line break', '50.43\nsecret'],
    ['a device code', 'AA:BB:CC:DD:EE:FF'],
  ])('lets nothing but a version or a code through: %s', (_, text) => {
    const facts = reportFacts({ appVersion: text, os: 'android', platformVersion: text, device: { model: 'MG', firmware: text }, lastSync: { atS: SYNCED_AT, stopped: text } });
    expect(reportFields(input({ facts, topic: 'other', number: null, what: '' }))).toEqual({
      version: 'OpenHoop unknown',
      platform: 'Android API unknown',
      band: 'MG, firmware unknown; last sync 2026-01-10 07:10 UTC, stopped: unknown',
    });
  });

  it('keeps a readable app version, also a test build', () => {
    expect(reportFacts({ ...ANDROID, appVersion: '1.4.0-beta.2' }).appVersion).toBe('1.4.0-beta.2');
  });
});
