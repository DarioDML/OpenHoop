import { alternativesOf, CANDIDATE_METRICS, SLOTS, type AlgoChoices } from '@openhoop/core/calculations';
import { strToU8, zipSync } from 'fflate';

import { DEFAULT_ALARM_PLAN } from '@/data/alarm';
import { emptyProfile } from '@/data/profile';
import {
  bandDifferences,
  bandFactsOf,
  buildSettingsFile,
  MAX_SETTINGS_BYTES,
  parseSettingsFile,
  planSettings,
  PREFERENCE_GROUPS,
  STAYS_ON_PHONE,
  type SettingsFile,
  type SettingsNow,
} from '@/data/settingsFile/file';
import { SETTINGS_ENTRY, settingsTextFrom, splitSettingsFile } from '@/data/settingsFile/read';
import { defaultUserData, type UserData } from '@/data/userData';
import { zipStream } from '@/data/zipStream';

const NOW = new Date('2026-06-15T10:00:00Z');
const MADE = { at: NOW, appVersion: '9.9.9' };

function phone(over: Partial<SettingsNow> = {}): SettingsNow {
  return {
    language: 'en',
    units: 'metric',
    profile: emptyProfile(),
    userData: defaultUserData(),
    alarm: DEFAULT_ALARM_PLAN,
    algoChoices: {},
    highRate: false,
    autoSets: false,
    ecgWrist: 'left',
    ...over,
  };
}

const CHANGED: UserData = {
  ...defaultUserData(),
  name: 'Sam',
  heightCm: 181,
  weightKg: 77,
  goals: ['sleep', 'strength'],
  stepsGoal: 9000,
  theme: 'dark',
  homeSections: ['summary', 'brief'],
  dashboardTiles: ['steps'],
  notifications: { ...defaultUserData().notifications, enabled: true, morningDigest: false, quietStart: '21:00' },
  journalQuestions: ['caffeine'],
  journal: { '2026-06-01': { caffeine: true } },
  cuffLog: true,
  rawRetentionDays: 7,
  backgroundSync: true,
  onboardingDone: true,
};

const OLD = phone({
  language: 'nl',
  units: 'imperial',
  profile: { ...emptyProfile(), birthDate: '1991-02-03', birthYear: 1991, maxHeartRate: 190, restingHeartRate: 52 },
  userData: CHANGED,
  alarm: { enabled: true, minutes: 400, mode: 'window', windowMin: 15, days: [1, 2, 3], skip: '2026-06-16', oneDay: { date: '2026-06-17', minutes: 330 } },
  highRate: true,
  autoSets: true,
  ecgWrist: 'right',
});

const CHOICE: AlgoChoices = Object.fromEntries(
  CANDIDATE_METRICS.flatMap((metric) => alternativesOf(SLOTS, metric).slice(0, 1).map((algo) => [metric, algo])).slice(0, 1),
);

function written(now: SettingsNow, band: Parameters<typeof buildSettingsFile>[1] = null): SettingsFile {
  const file = parseSettingsFile(buildSettingsFile(now, band, MADE), NOW);
  if (file === null) throw new Error('the file was not read');
  return file;
}

function withValue(path: string, value: unknown): SettingsFile {
  const raw = JSON.parse(buildSettingsFile(OLD, null, MADE)) as Record<string, Record<string, unknown>>;
  const [group = '', key] = path.split('.');
  if (key === undefined) (raw as Record<string, unknown>)[group] = value;
  else (raw[group] as Record<string, unknown>)[key] = value;
  const file = parseSettingsFile(JSON.stringify(raw), NOW);
  if (file === null) throw new Error('the file was not read');
  return file;
}

describe('what a settings file holds', () => {
  it('has a place for every preference: in the file, or on this phone only', () => {
    const named = [...Object.values(PREFERENCE_GROUPS).flat(), ...STAYS_ON_PHONE];
    expect([...named].sort()).toEqual(Object.keys(defaultUserData()).sort());
  });

  it('leaves out logs, consent and state of this phone', () => {
    const raw = JSON.parse(buildSettingsFile(OLD, null, MADE)) as { preferences: Record<string, unknown>; alarm: Record<string, unknown> };
    const loose = STAYS_ON_PHONE.filter((key) => key !== 'homeLayoutVersion');
    expect(loose.filter((key) => key in raw.preferences)).toEqual([]);
    expect(raw.preferences.notifications).not.toHaveProperty('enabled');
    expect(raw.alarm.skip).toBeNull();
    expect(raw.alarm.oneDay).toBeNull();
  });

  it('never carries the serial number of a band', () => {
    const facts = bandFactsOf({ name: 'BAND 5XX0000001', model: '5.0', ownerSince: '2026-01-02', configSnapshot: null });
    expect(facts.name).toBeNull();
    expect(bandFactsOf({ name: 'My band', model: '5.0', ownerSince: null, configSnapshot: null }).name).toBe('My band');
  });
});

describe('reading a settings file back', () => {
  it('brings everything over to a new phone and then has nothing left to change', () => {
    const plan = planSettings(written(OLD), phone());
    expect(plan.language).toBe('nl');
    expect(plan.units).toBe('imperial');
    expect(plan.profile).toMatchObject({ birthDate: '1991-02-03', maxHeartRate: 190, restingHeartRate: 52 });
    expect(plan.userData).toMatchObject({ name: 'Sam', goals: ['sleep', 'strength'], theme: 'dark', homeSections: ['summary', 'brief'], journalQuestions: ['caffeine'], cuffLog: true });
    expect(plan.alarm).toMatchObject({ enabled: true, minutes: 400, skip: null, oneDay: null });
    expect([plan.highRate, plan.autoSets, plan.ecgWrist]).toEqual([true, true, 'right']);
    expect(planSettings(written(OLD), OLD).changes).toEqual([]);
  });

  it('counts the changes per group', () => {
    const now = phone();
    const file = written({ ...now, language: 'nl', userData: { ...now.userData, theme: 'dark', stepsGoal: 8000 } });
    expect(planSettings(file, now).changes).toEqual([
      { group: 'goals', count: 1 },
      { group: 'look', count: 2 },
    ]);
  });

  it('keeps notifications off and leaves logs alone, whatever the file says', () => {
    const file = withValue('preferences.notifications', { enabled: true, morningDigest: false });
    const plan = planSettings({ ...file, preferences: { ...file.preferences, journal: {}, onboardingDone: true, rawRetentionDays: 7, backgroundSync: true } }, phone());
    expect(plan.userData.notifications).toMatchObject({ enabled: false, morningDigest: false });
    for (const key of ['journal', 'onboardingDone', 'rawRetentionDays', 'backgroundSync']) expect(plan.userData).not.toHaveProperty(key);
  });

  it('does not wipe what is set here with what the file leaves empty', () => {
    const plan = planSettings(written(phone()), OLD);
    expect(plan.userData).not.toHaveProperty('name');
    expect(plan.userData).not.toHaveProperty('stepsGoal');
    expect(plan.userData).not.toHaveProperty('goals');
    expect(plan.profile).toBeNull();
    expect(planSettings(written(phone()), { ...OLD, algoChoices: CHOICE }).calculations).toEqual([]);
    expect(planSettings(written({ ...OLD, algoChoices: CHOICE }), OLD).calculations).toHaveLength(1);
  });

  it('ignores a value it does not know instead of falling back to the default', () => {
    expect(planSettings(withValue('preferences.theme', 'plaid'), OLD).userData).not.toHaveProperty('theme');
    expect(planSettings(withValue('preferences.stepsGoal', -4), OLD).userData).not.toHaveProperty('stepsGoal');
    expect(planSettings(withValue('alarm', { enabled: 'yes' }), OLD).alarm).toBeNull();
    const custom = { ...OLD, profile: { ...OLD.profile, zoneMode: 'custom' as const } };
    expect(planSettings(withValue('profile.zoneMode', 'plaid'), custom).profile).toBeNull();
    expect(planSettings(withValue('language', 'xx'), OLD).language).toBeNull();
  });

  it('turns down other files, newer versions and oversized ones', () => {
    expect(parseSettingsFile('{"a":1}', NOW)).toBeNull();
    expect(parseSettingsFile('not json', NOW)).toBeNull();
    const raw = buildSettingsFile(OLD, null, MADE);
    expect(parseSettingsFile(raw.replace('"version": 1', '"version": 2'), NOW)).toBeNull();
    expect(parseSettingsFile(raw + ' '.repeat(MAX_SETTINGS_BYTES), NOW)).toBeNull();
  });
});

describe('the band in a settings file', () => {
  const snapshot = (value: string): string =>
    JSON.stringify({
      version: 1,
      source: 'band',
      readAt: 1_780_000_000,
      flags: [{ key: 'enable_sig12', valueText: value, valueHex: '' }],
      config: [],
    });

  it('keeps the start date and drops one in the future', () => {
    const band = { name: null, model: 'MG', ownerSince: '2026-01-02', readAt: null, settings: {} };
    expect(written(OLD, band).band?.ownerSince).toBe('2026-01-02');
    expect(written(OLD, { ...band, ownerSince: '2031-01-01' }).band?.ownerSince).toBeNull();
  });

  it('drops settings no band has', () => {
    const band = { name: null, model: 'MG', ownerSince: null, readAt: null, settings: { made_up_flag: '1' } };
    expect(written(OLD, band).band?.settings).toEqual({});
  });

  it('only names the settings that differ from the band in use', () => {
    const file = bandFactsOf({ name: null, model: null, ownerSince: null, configSnapshot: snapshot('1') });
    expect(bandDifferences(file, snapshot('1'))).toEqual([]);
    expect(bandDifferences(file, snapshot('2'))).toEqual([{ key: 'enable_sig12', inFile: '1', onBand: '2' }]);
    expect(bandDifferences(file, null)).toEqual([]);
  });
});

describe('finding the settings among picked files', () => {
  const source = (bytes: Uint8Array): { read: (length: number) => Promise<Uint8Array>; taken: () => number } => {
    let at = 0;
    return {
      read: (length) => {
        const part = bytes.slice(at, at + length);
        at += part.length;
        return Promise.resolve(part);
      },
      taken: () => at,
    };
  };

  it('reads them from the start of an export without going through the rest', async () => {
    const text = buildSettingsFile(OLD, null, MADE);
    const rest = new Uint8Array(400_000).map((_, i) => (i * 7919) % 251);
    const zip = source(zipSync({ [SETTINGS_ENTRY]: strToU8(text), 'days.csv': [rest, { level: 0 }] }));
    expect(await settingsTextFrom(zip)).toBe(text);
    expect(zip.taken()).toBeLessThan(100_000);
  });

  it('reads what the app itself writes as the first file of an export', async () => {
    const text = buildSettingsFile(OLD, null, MADE);
    const chunks: Uint8Array[] = [];
    const zip = zipStream(async (chunk) => {
      chunks.push(chunk.slice());
    });
    await zip.addDeflated(SETTINGS_ENTRY, (onPart) => onPart(strToU8(text)));
    await zip.addDeflated('days.csv', (onPart) => onPart(strToU8('a,b')));
    await zip.finish();
    expect(await settingsTextFrom(source(new Uint8Array(Buffer.concat(chunks))))).toBe(text);
  });

  it('answers none for an export without settings, a broken zip and one that inflates too far', async () => {
    expect(await settingsTextFrom(source(zipSync({ 'days.csv': strToU8('a,b') })))).toBeNull();
    expect(await settingsTextFrom(source(strToU8('nothing like a zip')))).toBeNull();
    expect(await settingsTextFrom(source(zipSync({ [SETTINGS_ENTRY]: new Uint8Array(MAX_SETTINGS_BYTES * 4) })))).toBeNull();
  });

  it('takes the settings file out and leaves the others', () => {
    const files = [
      { name: 'openhoop-settings.json', bytes: strToU8(buildSettingsFile(OLD, null, MADE)) },
      { name: 'sleeps.csv', bytes: strToU8('a,b') },
      { name: 'other.json', bytes: strToU8('{}') },
    ];
    const { settings, rest } = splitSettingsFile(files, NOW);
    expect(settings?.language).toBe('nl');
    expect(rest.map((file) => file.name)).toEqual(['sleeps.csv', 'other.json']);
  });
});
