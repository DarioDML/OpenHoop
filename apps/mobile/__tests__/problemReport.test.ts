import { REPORT_FIELDS, REPORT_FORMS, reportFacts, reportFields, reportLines, reportUrl, type ReportForm, type ReportSource } from '@/data/problemReport';
import { createFixtureDevice } from '@/data/fixtureSource';
import type { DeviceStatus } from '@/data/types';
import { translate } from '@/i18n';

import { FIXTURE_NOW } from './support/appData';

const SOURCE: ReportSource = { appVersion: '1.2.0', os: 'android', osVersion: '15', device: { model: 'MG', firmware: '50.43.2.0' } };

function params(url: string): URLSearchParams {
  return new URLSearchParams(url.slice(url.indexOf('?') + 1));
}

describe('problem report', () => {
  it.each<[ReportForm, string]>([
    ['bug', 'bug.yml'],
    ['wrongNumber', 'wrong-number.yml'],
  ])('%s opens the form %s with the three fields filled in and nothing else', (form, template) => {
    const url = reportUrl(form, reportFacts(SOURCE));
    expect(url.startsWith(`https://github.com/DarioDML/OpenHoop/issues/new?template=${template}&`)).toBe(true);
    expect(Object.fromEntries(params(url))).toEqual({ template, version: 'OpenHoop 1.2.0', platform: 'Android 15', band: 'MG, firmware 50.43.2.0' });
    expect(REPORT_FORMS[form]).toBe(template);
  });

  it('shows exactly the text it puts in the form', () => {
    const facts = reportFacts(SOURCE);
    const lines = reportLines(facts);
    expect(lines.map((line) => line.field)).toEqual(REPORT_FIELDS);
    for (const form of ['bug', 'wrongNumber'] as const) {
      const sent = params(reportUrl(form, facts));
      for (const line of lines) expect(sent.get(line.field)).toBe(line.value);
      expect([...sent.keys()].sort()).toEqual(['band', 'platform', 'template', 'version']);
    }
    expect(lines.map((line) => `${translate('nl', line.label)}: ${line.value}`)).toEqual(['Appversie: OpenHoop 1.2.0', 'Telefoonsysteem: Android 15', 'Band: MG, firmware 50.43.2.0']);
  });

  it('says unknown for what it does not know', () => {
    const facts = reportFacts({ appVersion: undefined, os: 'ios', osVersion: null, device: { model: null, firmware: null } });
    expect(reportFields(facts)).toEqual({ version: 'OpenHoop unknown', platform: 'iOS unknown', band: 'unknown' });
    expect(reportFields({ ...facts, bandModel: '5.0' }).band).toBe('5.0, firmware unknown');
    expect(reportFields({ ...facts, bandFirmware: '50.36.2.0' }).band).toBe('unknown, firmware 50.36.2.0');
  });

  it('takes a numeric system version', () => {
    expect(reportFields(reportFacts({ ...SOURCE, osVersion: 35 })).platform).toBe('Android 35');
  });
});

describe('privacy of the problem report', () => {
  const SECRETS = { name: 'Band of Example Person', serial: '5AB0000001' };

  it('reads only the model and the firmware of the band', () => {
    const device: DeviceStatus = { ...createFixtureDevice(FIXTURE_NOW), name: SECRETS.name, serial: SECRETS.serial, configSnapshot: 'secret-config', batteryPercent: 61, lastSyncAt: 1_767_225_600 };
    const facts = reportFacts({ ...SOURCE, device });
    expect(Object.keys(facts).sort()).toEqual(['appVersion', 'bandFirmware', 'bandModel', 'osVersion', 'platform']);
    for (const form of ['bug', 'wrongNumber'] as const) {
      const url = decodeURIComponent(reportUrl(form, facts));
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
    const facts = reportFacts({ appVersion: text, os: 'android', osVersion: text, device: { model: 'MG', firmware: text } });
    expect(reportFields(facts)).toEqual({ version: 'OpenHoop unknown', platform: 'Android unknown', band: 'MG, firmware unknown' });
  });

  it('keeps a readable app version, also a test build', () => {
    expect(reportFacts({ ...SOURCE, appVersion: '1.4.0-beta.2' }).appVersion).toBe('1.4.0-beta.2');
  });

  it('stays short', () => {
    expect(reportUrl('wrongNumber', reportFacts(SOURCE)).length).toBeLessThan(300);
  });
});
