import type { Wrist } from '@openhoop/protocol';
import { CANDIDATE_METRICS, parseAlgoChoices, serializeAlgoChoices, type AlgoChoices, type CandidateMetric } from '@openhoop/core/calculations';
import { keysOf } from '@openhoop/protocol/guards';

import { isValidIsoDate } from '@/lib/format';
import { isRecord, parseJson, type Json } from '@/lib/json';

import { DEFAULT_ALARM_PLAN, parseAlarmPlan, serializeAlarmPlan, type AlarmPlan } from '../alarm';
import { isConfigKey, isFlagKey, parseBandConfig, type ConfigEntry } from '../bandConfig';
import { mergeProfile, serializeZoneFloors, ZONE_MODES } from '../profile';
import { parseLanguage, parseProfile, parseProfileDetails } from '../settingsCodec';
import type { Language, Profile, Units, ZoneMode } from '../types';
import { defaultUserData, parseUserData, type UserData } from '../userData';

export const SETTINGS_FILE_NAME = 'openhoop-settings.json';
export const MAX_SETTINGS_BYTES = 256 * 1024;
const VERSION = 1;
const MAX_NAME = 40;
const MAX_CONFIG_VALUE = 64;

export const PREFERENCE_GROUPS = {
  profile: ['name', 'heightCm', 'sex', 'wearLocation'],
  goals: ['goals', 'stepsGoal', 'sleepGoal', 'weightGoalKg', 'weeklyPlan', 'event'],
  look: ['theme', 'homeHero', 'dashboardTiles', 'homeSections', 'widgetValues', 'stealthMode', 'hideRouteEnds', 'yearStory'],
  alerts: ['notifications', 'loadBuzz'],
  logging: ['journalQuestions', 'cuffLog', 'vendorUse', 'officialAppMode'],
  alarm: ['jetLagShiftAlarm'],
} as const satisfies Record<string, readonly (keyof UserData)[]>;

/** Logs, consent and state that belong to one phone: a file never carries them, and one that does changes nothing. */
export const STAYS_ON_PHONE = [
  'journal',
  'feelingWellDay',
  'weightKg',
  'pregnancyPrefs',
  'onboardingDone',
  'updateOffer',
  'previousDashboardTiles',
  'previousHomeSections',
  'homeLayoutVersion',
  'network',
  'coach',
  'stravaAutoShare',
  'jetLagPlan',
  'windDown',
  'rawRetentionDays',
  'backgroundSync',
  'phoneBuzz',
] as const satisfies readonly (keyof UserData)[];

export type PreferenceGroup = keyof typeof PREFERENCE_GROUPS;
export type SettingsGroup = PreferenceGroup | 'calculations' | 'training';
const PROFILE_PARTS: readonly (readonly (keyof Profile)[])[] = [['birthYear', 'birthDate'], ['maxHeartRate'], ['restingHeartRate'], ['zoneMode', 'zoneFloors']];

type PreferenceKey = (typeof PREFERENCE_GROUPS)[PreferenceGroup][number];

export const SETTINGS_GROUPS: readonly SettingsGroup[] = ['profile', 'goals', 'look', 'alerts', 'alarm', 'logging', 'training', 'calculations'];

export interface BandFacts {
  name: string | null;
  model: string | null;
  ownerSince: string | null;
  readAt: number | null;
  settings: Readonly<Record<string, string>>;
}

export interface SettingsNow {
  language: Language;
  units: Units;
  profile: Profile;
  userData: UserData;
  alarm: AlarmPlan;
  algoChoices: AlgoChoices;
  highRate: boolean;
  autoSets: boolean;
  ecgWrist: Wrist;
}

type ProfileInFile = Omit<Required<Profile>, 'zoneMode'> & { zoneMode: ZoneMode | null };

export interface SettingsFile {
  madeDay: string | null;
  appVersion: string | null;
  language: Language | null;
  units: Units | null;
  profile: ProfileInFile | null;
  preferences: { readonly [key: string]: Json };
  alarm: AlarmPlan | null;
  algoChoices: AlgoChoices | null;
  highRate: boolean | null;
  autoSets: boolean | null;
  ecgWrist: Wrist | null;
  band: BandFacts | null;
}

export interface SettingsPlan {
  language: Language | null;
  units: Units | null;
  profile: Required<Profile> | null;
  userData: Partial<UserData>;
  alarm: AlarmPlan | null;
  calculations: readonly { metric: CandidateMetric; algo: string }[];
  highRate: boolean | null;
  autoSets: boolean | null;
  ecgWrist: Wrist | null;
  changes: readonly { group: SettingsGroup; count: number }[];
}

function configValues(entries: readonly ConfigEntry[]): [string, string][] {
  return entries.flatMap(({ key, valueText }) => (valueText === null ? [] : [[key, valueText]]));
}

/** Bands are often named after their serial number, which does not belong in a file. */
const SERIAL = /\d[A-Z]{1,3}\d{5,}/i;

function nameWithoutSerial(name: string | null): string | null {
  return name === null || SERIAL.test(name) ? null : name;
}

export function bandFactsOf(band: { name: string | null; model: string | null; ownerSince: string | null; configSnapshot: string | null }): BandFacts {
  const config = parseBandConfig(band.configSnapshot);
  const snapshot = config.status === 'ok' ? config.snapshot : null;
  return {
    name: nameWithoutSerial(band.name),
    model: band.model,
    ownerSince: band.ownerSince,
    readAt: snapshot?.readAt ?? null,
    settings: snapshot === null ? {} : Object.fromEntries([...configValues(snapshot.flags), ...configValues(snapshot.config)]),
  };
}

function preferencesOf(userData: UserData): { [key: string]: Json } {
  const all = parseJson(JSON.stringify(userData));
  if (!isRecord(all)) return {};
  const keys: readonly PreferenceKey[] = Object.values(PREFERENCE_GROUPS).flat();
  const out: { [key: string]: Json } = { homeLayoutVersion: userData.homeLayoutVersion, ...Object.fromEntries(keys.flatMap((key) => (all[key] === undefined ? [] : [[key, all[key]]]))) };
  const { notifications, loadBuzz } = userData;
  const { enabled: _enabled, ...kinds } = notifications;
  out.notifications = kinds;
  out.loadBuzz = { atTarget: loadBuzz.atTarget, overTop: loadBuzz.overTop };
  return out;
}

export function buildSettingsFile(now: SettingsNow, band: BandFacts | null, made: { at: Date; appVersion: string }): string {
  const profile = mergeProfile(now.profile, {});
  return JSON.stringify(
    {
      app: 'OpenHoop',
      kind: 'settings',
      version: VERSION,
      madeAt: made.at.toISOString(),
      appVersion: made.appVersion,
      language: now.language,
      units: now.units,
      profile: { ...profile, zoneFloors: serializeZoneFloors(profile.zoneFloors) },
      preferences: preferencesOf(now.userData),
      alarm: parseJson(serializeAlarmPlan({ ...now.alarm, skip: null, oneDay: null })),
      calculations: parseJson(serializeAlgoChoices(now.algoChoices)),
      training: { highRateMotion: now.highRate, autoSets: now.autoSets, ecgWrist: now.ecgWrist },
      band,
    },
    null,
    2,
  );
}

function text(value: Json | undefined, max: number): string | null {
  return typeof value === 'string' && value !== '' && value.length <= max ? value : null;
}

function flag(value: Json | undefined): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function digits(value: Json | undefined): string | null {
  return typeof value === 'number' ? String(value) : null;
}

function profileFrom(value: Json | undefined, today: string): ProfileInFile | null {
  if (!isRecord(value)) return null;
  const details = { birthDate: text(value.birthDate, 10), restingHeartRate: digits(value.restingHeartRate), zoneMode: text(value.zoneMode, 10), zoneFloors: text(value.zoneFloors, 24) };
  const profile = mergeProfile(parseProfile(digits(value.birthYear), digits(value.maxHeartRate), Number(today.slice(0, 4))), parseProfileDetails(details, today));
  return { ...profile, zoneMode: ZONE_MODES.find((mode) => mode === value.zoneMode) ?? null };
}

function alarmFrom(value: Json | undefined): AlarmPlan | null {
  if (!isRecord(value)) return null;
  const plan = parseAlarmPlan(JSON.stringify({ ...value, skip: null, oneDay: null }));
  return plan === DEFAULT_ALARM_PLAN ? null : plan;
}

function bandFrom(value: Json | undefined, now: Date): BandFacts | null {
  if (!isRecord(value)) return null;
  const since = text(value.ownerSince, 10);
  const settings = isRecord(value.settings) ? Object.entries(value.settings) : [];
  return {
    name: text(value.name, MAX_NAME),
    model: text(value.model, MAX_NAME),
    ownerSince: since !== null && isValidIsoDate(since, now) ? since : null,
    readAt: typeof value.readAt === 'number' && Number.isFinite(value.readAt) && value.readAt > 0 ? value.readAt : null,
    settings: Object.fromEntries(
      settings.flatMap(([key, raw]) => {
        const setting = text(raw, MAX_CONFIG_VALUE);
        return setting !== null && (isFlagKey(key) || isConfigKey(key)) ? [[key, setting]] : [];
      }),
    ),
  };
}

/** Null when the text is not a settings file of OpenHoop, or comes from a version this one cannot read. */
export function parseSettingsFile(raw: string, now: Date): SettingsFile | null {
  const value = raw.length > MAX_SETTINGS_BYTES ? undefined : parseJson(raw.replace(/^\uFEFF/, ''));
  if (!isRecord(value) || value.app !== 'OpenHoop' || value.kind !== 'settings' || value.version !== VERSION) return null;
  const madeDay = text(value.madeAt, 30)?.slice(0, 10) ?? null;
  const training = isRecord(value.training) ? value.training : {};
  return {
    madeDay: madeDay !== null && isValidIsoDate(madeDay, now) ? madeDay : null,
    appVersion: text(value.appVersion, 20),
    language: parseLanguage(text(value.language, 2)),
    units: value.units === 'metric' || value.units === 'imperial' ? value.units : null,
    profile: profileFrom(value.profile, now.toISOString().slice(0, 10)),
    preferences: isRecord(value.preferences) ? value.preferences : {},
    alarm: alarmFrom(value.alarm),
    algoChoices: isRecord(value.calculations) ? parseAlgoChoices(JSON.stringify(value.calculations)) : null,
    highRate: flag(training.highRateMotion),
    autoSets: flag(training.autoSets),
    ecgWrist: training.ecgWrist === 'left' || training.ecgWrist === 'right' ? training.ecgWrist : null,
    band: bandFrom(value.band, now),
  };
}

/** Objects compare by what they hold: a file and the app may list the same keys in another order. */
function ordered(value: Json | undefined): Json | undefined {
  if (Array.isArray(value)) return value.map((item) => ordered(item) ?? null);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered(value[key]) ?? null]));
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(ordered(parseJson(JSON.stringify(a)))) === JSON.stringify(ordered(parseJson(JSON.stringify(b))));
}

function changed<T>(next: T | null, current: T): T | null {
  return next === null || same(next, current) ? null : next;
}

/** The whole of a preference as the file has it, with the parts a file never carries filled in from this phone. */
function rawPreference(key: PreferenceKey, value: Json, current: UserData): Json | undefined {
  if (key !== 'notifications' && key !== 'loadBuzz') return value;
  const now = parseJson(JSON.stringify(current[key]));
  if (!isRecord(value) || !isRecord(now)) return undefined;
  return key === 'notifications' ? { ...now, ...value, enabled: current.notifications.enabled } : { ...now, atTarget: value.atTarget ?? now.atTarget ?? null, overTop: value.overTop ?? now.overTop ?? null };
}

/** Undefined when the file has nothing usable for this preference: empty or unreadable never overwrites what is here. */
function preferenceFrom<K extends PreferenceKey>(key: K, preferences: SettingsFile['preferences'], current: UserData): UserData[K] | undefined {
  const value = preferences[key];
  if (value === undefined || value === null || (key === 'goals' && same(value, []))) return undefined;
  const raw = rawPreference(key, value, current);
  if (raw === undefined) return undefined;
  const version = key === 'homeSections' ? { homeLayoutVersion: preferences.homeLayoutVersion ?? null } : {};
  const parsed = parseUserData(JSON.stringify({ ...version, [key]: raw }))[key];
  return same(parsed, defaultUserData()[key]) && !same(parsed, raw) ? undefined : parsed;
}

function profileOver(before: Required<Profile>, file: ProfileInFile): Required<Profile> {
  const born = file.birthDate !== null ? { birthDate: file.birthDate, birthYear: file.birthYear } : file.birthYear !== null && file.birthYear !== before.birthYear ? { birthDate: null, birthYear: file.birthYear } : {};
  return {
    ...before,
    ...born,
    maxHeartRate: file.maxHeartRate ?? before.maxHeartRate,
    restingHeartRate: file.restingHeartRate ?? before.restingHeartRate,
    zoneMode: file.zoneMode ?? before.zoneMode,
    zoneFloors: file.zoneFloors ?? before.zoneFloors,
  };
}

/** What would change on this phone. Only keys a file may carry are looked at, so nothing else in it can have an effect. */
export function planSettings(file: SettingsFile, now: SettingsNow): SettingsPlan {
  const counts = new Map<SettingsGroup, number>();
  const count = (group: SettingsGroup, by = 1): void => void counts.set(group, (counts.get(group) ?? 0) + by);

  const language = changed(file.language, now.language);
  const units = changed(file.units, now.units);
  const before = mergeProfile(now.profile, {});
  const profile = file.profile === null ? null : changed(profileOver(before, file.profile), before);
  if (language !== null) count('look');
  if (units !== null) count('look');
  if (profile !== null) count('profile', PROFILE_PARTS.filter((keys) => keys.some((key) => !same(profile[key], before[key]))).length);

  const userData: Partial<UserData> = {};
  const take = <K extends PreferenceKey>(key: K): boolean => {
    const next = preferenceFrom(key, file.preferences, now.userData);
    if (next === undefined || same(next, now.userData[key])) return false;
    userData[key] = next;
    return true;
  };
  for (const group of keysOf(PREFERENCE_GROUPS)) {
    for (const key of PREFERENCE_GROUPS[group]) if (take(key)) count(group);
  }

  const alarm = changed(file.alarm, { ...now.alarm, skip: null, oneDay: null });
  if (alarm !== null) count('alarm');

  const calculations = CANDIDATE_METRICS.flatMap((metric) => {
    const algo = file.algoChoices?.[metric];
    return algo === undefined || algo === now.algoChoices[metric] ? [] : [{ metric, algo }];
  });
  if (calculations.length > 0) count('calculations', calculations.length);

  const highRate = changed(file.highRate, now.highRate);
  const autoSets = changed(file.autoSets, now.autoSets);
  const ecgWrist = changed(file.ecgWrist, now.ecgWrist);
  for (const value of [highRate, autoSets, ecgWrist]) if (value !== null) count('training');

  return {
    language,
    units,
    profile,
    userData,
    alarm,
    calculations,
    highRate,
    autoSets,
    ecgWrist,
    changes: SETTINGS_GROUPS.flatMap((group) => {
      const n = counts.get(group) ?? 0;
      return n === 0 ? [] : [{ group, count: n }];
    }),
  };
}

export interface BandDifference {
  key: string;
  inFile: string;
  onBand: string;
}

/** Band settings are only compared. Writing one to a band stays a guarded step of its own. */
export function bandDifferences(file: BandFacts, configSnapshot: string | null): BandDifference[] {
  const { settings } = bandFactsOf({ name: null, model: null, ownerSince: null, configSnapshot });
  return Object.entries(file.settings).flatMap(([key, inFile]) => {
    const onBand = settings[key];
    return onBand === undefined || onBand === inFile ? [] : [{ key, inFile, onBand }];
  });
}
