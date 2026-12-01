import { createFixtureDevice } from '@/data/fixtureSource';
import { REPORT_FIELDS, REPORT_FORMS, reportDraft, reportFacts, reportFields, type ReportForm, type ReportSource } from '@/data/problemReport';
import type { DeviceStatus } from '@/data/types';
import { translate } from '@/i18n';

import { FIXTURE_NOW } from './support/appData';

const ANDROID: ReportSource = { appVersion: '1.2.0', os: 'android', platformVersion: 35, device: { model: 'MG', firmware: '50.43.2.0' } };
const IOS: ReportSource = { ...ANDROID, os: 'ios', platformVersion: '26.1' };

function params(url: string): URLSearchParams {
  return new URLSearchParams(url.slice(url.indexOf('?') + 1));
}

describe('problem report', () => {
  it.each<[ReportForm, string]>([
    ['bug', 'bug.yml'],
    ['wrongNumber', 'wrong-number.yml'],
  ])('%s opens the form %s with the three fields filled in and nothing else', (form, template) => {
    const { url } = reportDraft(form, reportFacts(ANDROID));
    expect(url.startsWith(`https://github.com/DarioDML/OpenHoop/issues/new?template=${template}&`)).toBe(true);
    expect(Object.fromEntries(params(url))).toEqual({ template, version: 'OpenHoop 1.2.0', platform: 'Android API 35', band: 'MG, firmware 50.43.2.0' });
    expect(REPORT_FORMS[form]).toBe(template);
  });

  it('gives the address only together with the lines it carries and the notice to show first', () => {
    for (const form of ['bug', 'wrongNumber'] as const) {
      const draft = reportDraft(form, reportFacts(ANDROID));
      const sent = params(draft.url);
      expect(draft.form).toBe(form);
      expect(draft.lines.map((line) => line.field)).toEqual(REPORT_FIELDS);
      for (const line of draft.lines) expect(sent.get(line.field)).toBe(line.value);
      expect([...sent.keys()].sort()).toEqual(['band', 'platform', 'template', 'version']);
      expect(translate('en', draft.notice.key)).toBe('Opening the form sends these lines to GitHub; nothing is posted until you submit. The issue is public.');
      expect(translate('nl', draft.notice.key)).toMatch(/openbaar\.$/);
    }
    expect(reportDraft('bug', reportFacts(ANDROID)).lines.map((line) => `${translate('nl', line.label)}: ${line.value}`)).toEqual([
      'Appversie: OpenHoop 1.2.0',
      'Telefoonsysteem: Android API 35',
      'Band: MG, firmware 50.43.2.0',
    ]);
  });

  it.each<[string, ReportSource, string]>([
    ['the API level of Android, which is what the system reports', ANDROID, 'Android API 35'],
    ['the same level as text', { ...ANDROID, platformVersion: '35' }, 'Android API 35'],
    ['the version of iOS', IOS, 'iOS 26.1'],
    ['no Android release as if it were a level', { ...ANDROID, platformVersion: '15.0.1' }, 'Android API unknown'],
  ])('names %s', (_, source, platform) => {
    expect(reportFields(reportFacts(source)).platform).toBe(platform);
  });

  it('says unknown for what it does not know', () => {
    const facts = reportFacts({ appVersion: undefined, os: 'ios', platformVersion: null, device: { model: null, firmware: null } });
    expect(reportFields(facts)).toEqual({ version: 'OpenHoop unknown', platform: 'iOS unknown', band: 'unknown' });
    expect(reportFields({ ...facts, bandModel: '5.0' }).band).toBe('5.0, firmware unknown');
    expect(reportFields({ ...facts, bandFirmware: '50.36.2.0' }).band).toBe('unknown, firmware 50.36.2.0');
  });
});

describe('privacy of the problem report', () => {
  const SECRETS = { name: 'Band of Example Person', serial: '5AB0000001' };

  it('reads only the model and the firmware of the band', () => {
    const device: DeviceStatus = { ...createFixtureDevice(FIXTURE_NOW), name: SECRETS.name, serial: SECRETS.serial, configSnapshot: 'secret-config', batteryPercent: 61, lastSyncAt: 1_767_225_600 };
    const facts = reportFacts({ ...ANDROID, device });
    expect(Object.keys(facts).sort()).toEqual(['appVersion', 'bandFirmware', 'bandModel', 'osVersion', 'platform']);
    for (const form of ['bug', 'wrongNumber'] as const) {
      const url = decodeURIComponent(reportDraft(form, facts).url);
      for (const secret of [SECRETS.name, SECRETS.serial, 'secret-config', '61', '1767225600']) expect(url).not.toContain(secret);
    }
  });

  it.each([
    ['a name', 'Band of Example Person'],
    ['a serial number', '5AB0000001'],
    ['a long number', '20260110123456'],
    ['an address', 'person@example.com'],
    ['another field', '50.43&what=secret'],
    ['a line break', '50.43\nsecret'],
    ['a device code', 'AA:BB:CC:DD:EE:FF'],
  ])('lets nothing but a version through: %s', (_, text) => {
    const unknown = { version: 'OpenHoop unknown', band: 'MG, firmware unknown' };
    const source: ReportSource = { appVersion: text, os: 'android', platformVersion: text, device: { model: 'MG', firmware: text } };
    expect(reportFields(reportFacts(source))).toEqual({ ...unknown, platform: 'Android API unknown' });
    expect(reportFields(reportFacts({ ...source, os: 'ios' }))).toEqual({ ...unknown, platform: 'iOS unknown' });
  });

  it('keeps a readable app version, also a test build', () => {
    expect(reportFacts({ ...ANDROID, appVersion: '1.4.0-beta.2' }).appVersion).toBe('1.4.0-beta.2');
  });

  it('stays short', () => {
    expect(reportDraft('wrongNumber', reportFacts(ANDROID)).url.length).toBeLessThan(300);
  });
});
