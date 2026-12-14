import { type CoachPrefs, defaultCoachPrefs, parseCoachPrefs } from '@/coach/prefs';
import { isRecord, type Json } from '@/lib/json';
import { defaultNetworkPrefs, type NetworkPrefs, parseNetworkPrefs } from '@/net/features';
import { parseIsoDate } from '@/lib/dates';
import { THEME_PREFERENCES, type ThemePreference } from '@/lib/themePreference';
import { isValidTimeZone } from '@/lib/timeZones';
import { defaultAutoSharePrefs, parseAutoSharePrefs, type AutoSharePrefs } from '@/strava/autoShare';

import { parseEvent, type TrainingEvent } from './event';
import { defaultLoadBuzzPrefs, type LoadBuzzPrefs, parseLoadBuzzPrefs } from './loadBuzz';
import { defaultPhoneBuzzPrefs, parsePhoneBuzz, type PhoneBuzzPrefs } from './phoneBuzz';
import { defaultPregnancyPrefs, parsePregnancyPrefs, type PregnancyPrefs } from './pregnancyPrefs';
import { defaultStealthMode, parseStealthMode, type StealthMode } from './stealth';
import { parseWeeklyPlan, type WeeklyPlan } from './weeklyPlan';

export const USER_DATA_KEY = 'user.data';

export type Sex = 'female' | 'male' | 'other';
export type HomeHero = 'classic' | 'compact';
export type JournalAnswer = boolean | number;

export const DASHBOARD_TILES = ['hrv', 'restingHr', 'steps', 'respiratoryRate', 'spo2', 'skinTemp', 'sleepDebt', 'calories', 'wearTime'] as const;
export type DashboardTile = (typeof DASHBOARD_TILES)[number];

export const HOME_SECTIONS = ['brief', 'stoodOut', 'summary', 'coach', 'live', 'myDay', 'week', 'tonight', 'dashboard'] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];
export const HOME_LAYOUT_VERSION = 2;
const FORMER_DEFAULT_SECTIONS: readonly HomeSection[] = ['summary', 'brief', 'coach', 'live', 'myDay', 'week', 'tonight', 'dashboard'];

export const GOALS = ['performance', 'sleep', 'longevity', 'stress', 'strength', 'cycle', 'recovery', 'fitness', 'health'] as const;
export type Goal = (typeof GOALS)[number];

export const SLEEP_GOALS = ['plan', 'peak', 'getBy'] as const;
export type SleepGoal = (typeof SLEEP_GOALS)[number];
export const RAW_RETENTION_DAYS = [7, 30] as const;
export type RawRetentionDays = (typeof RAW_RETENTION_DAYS)[number];

export interface VendorUse {
  accuracy: boolean;
  history: boolean;
}

export const WEAR_LOCATIONS = ['wrist', 'bicep', 'torso', 'waist', 'calf'] as const;
export type WearLocation = (typeof WEAR_LOCATIONS)[number];

export const OFFICIAL_APP_MODES = ['only', 'switch'] as const;
export type OfficialAppMode = (typeof OFFICIAL_APP_MODES)[number];

export interface NotificationPrefs {
  enabled: boolean;
  morningDigest: boolean;
  syncProblems: boolean;
  goals: boolean;
  coachCheckins?: boolean;
  appUpdates?: boolean;
  lowBattery?: boolean;
  strengthLockScreen?: boolean;
  yearStoryReady?: boolean;
  quietStart: string;
  quietEnd: string;
}

export const JET_LAG_ANCHOR_SOURCES = ['sleep-data', 'entered'] as const;
export type JetLagAnchorSource = (typeof JET_LAG_ANCHOR_SOURCES)[number];

export const MAX_PRE_ADJUST_DAYS = 7;

export interface SavedJetLagPlan {
  departureDate: string;
  departureMinutes: number;
  homeZone: string;
  destZone: string;
  preDays: number | null;
  bedMinutes: number;
  wakeMinutes: number;
  anchorSource: JetLagAnchorSource;
}

export type UpdateOffer = 'unasked' | 'yes' | 'no';

export interface UserData {
  name: string | null;
  heightCm: number | null;
  weightKg: number | null;
  sex: Sex | null;
  goals: Goal[];
  stepsGoal: number | null;
  onboardingDone: boolean;
  updateOffer: UpdateOffer;
  homeHero: HomeHero;
  dashboardTiles: DashboardTile[];
  previousDashboardTiles: DashboardTile[] | null;
  homeSections: HomeSection[];
  homeLayoutVersion: number;
  previousHomeSections: HomeSection[] | null;
  notifications: NotificationPrefs;
  journalQuestions: string[] | null;
  journal: Record<string, Record<string, JournalAnswer>>;
  /** The day "I feel well again" was pressed: logs up to it no longer make that day or a later one easy. */
  feelingWellDay: string | null;
  weeklyPlan: WeeklyPlan | null;
  event: TrainingEvent | null;
  network: NetworkPrefs;
  coach: CoachPrefs;
  jetLagPlan: SavedJetLagPlan | null;
  sleepGoal: SleepGoal | null;
  windDown: { at: number; bed: number } | null;
  jetLagShiftAlarm: boolean;
  widgetValues: boolean;
  stealthMode: StealthMode;
  hideRouteEnds: boolean;
  loadBuzz: LoadBuzzPrefs;
  phoneBuzz: PhoneBuzzPrefs;
  wearLocation: WearLocation | null;
  theme: ThemePreference;
  stravaAutoShare: AutoSharePrefs;
  rawRetentionDays: RawRetentionDays | null;
  vendorUse: VendorUse;
  officialAppMode: OfficialAppMode | null;
  cuffLog: boolean;
  pregnancyPrefs: PregnancyPrefs;
  weightGoalKg: number | null;
  /** Null until the wearer has chosen. */
  backgroundSync: boolean | null;
  yearStory: boolean;
}

export const DEFAULT_DASHBOARD: DashboardTile[] = ['hrv', 'restingHr', 'steps', 'respiratoryRate'];

export function defaultUserData(): UserData {
  return {
    name: null,
    heightCm: null,
    weightKg: null,
    sex: null,
    goals: [],
    stepsGoal: null,
    onboardingDone: false,
    updateOffer: 'unasked',
    homeHero: 'classic',
    dashboardTiles: [...DEFAULT_DASHBOARD],
    previousDashboardTiles: null,
    homeSections: [...HOME_SECTIONS],
    homeLayoutVersion: HOME_LAYOUT_VERSION,
    previousHomeSections: null,
    notifications: { enabled: false, morningDigest: true, syncProblems: true, goals: true, coachCheckins: false, appUpdates: true, lowBattery: true, strengthLockScreen: true, quietStart: '22:00', quietEnd: '07:00' },
    journalQuestions: null,
    journal: {},
    feelingWellDay: null,
    weeklyPlan: null,
    event: null,
    network: defaultNetworkPrefs(),
    coach: defaultCoachPrefs(),
    jetLagPlan: null,
    sleepGoal: null,
    windDown: null,
    jetLagShiftAlarm: false,
    widgetValues: true,
    stealthMode: defaultStealthMode(),
    hideRouteEnds: true,
    loadBuzz: defaultLoadBuzzPrefs(),
    phoneBuzz: defaultPhoneBuzzPrefs(),
    wearLocation: null,
    theme: 'system',
    stravaAutoShare: defaultAutoSharePrefs(),
    rawRetentionDays: null,
    vendorUse: { accuracy: true, history: true },
    officialAppMode: null,
    cuffLog: false,
    pregnancyPrefs: defaultPregnancyPrefs(),
    weightGoalKg: null,
    backgroundSync: null,
    yearStory: true,
  };
}

function numberIn(value: Json | undefined, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function textOrNull(value: Json | undefined, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed.slice(0, maxLength);
}

function oneOf<T extends string>(value: Json | undefined, options: readonly T[]): T | null {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : null;
}

function listOf<T extends string>(value: Json | undefined, options: readonly T[]): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const item of value) {
    const picked = oneOf(item, options);
    if (picked !== null && !out.includes(picked)) out.push(picked);
  }
  return out;
}

function stringList(value: Json | undefined, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => textOrNull(item, maxLength))
    .filter((item): item is string => item !== null)
    .slice(0, maxItems);
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9-]{1,40}$/;

function clockOr(value: Json | undefined, fallback: string): string {
  return typeof value === 'string' && CLOCK.test(value) ? value : fallback;
}

function parseJournal(value: Json | undefined): UserData['journal'] {
  if (!isRecord(value)) return {};
  const out: UserData['journal'] = {};
  for (const [day, answers] of Object.entries(value)) {
    if (!ISO_DAY.test(day) || !isRecord(answers)) continue;
    const entry: Record<string, JournalAnswer> = {};
    for (const [question, answer] of Object.entries(answers)) {
      if (!ID.test(question)) continue;
      if (typeof answer === 'boolean') entry[question] = answer;
      else if (typeof answer === 'number' && Number.isFinite(answer) && answer >= 0 && answer <= 1000) entry[question] = answer;
    }
    out[day] = entry;
  }
  return out;
}

function wholeNumberIn(value: Json | undefined, min: number, max: number): number | null {
  const n = numberIn(value, min, max);
  return n !== null && Number.isInteger(n) ? n : null;
}

function zoneOrNull(value: Json | undefined): string | null {
  return typeof value === 'string' && isValidTimeZone(value) ? value : null;
}

function parseJetLagPlan(value: Json | undefined): SavedJetLagPlan | null {
  if (!isRecord(value)) return null;
  const departureDate = typeof value.departureDate === 'string' && parseIsoDate(value.departureDate) !== null ? value.departureDate : null;
  const departureMinutes = wholeNumberIn(value.departureMinutes, 0, 1439);
  const homeZone = zoneOrNull(value.homeZone);
  const destZone = zoneOrNull(value.destZone);
  const bedMinutes = wholeNumberIn(value.bedMinutes, 0, 1439);
  const wakeMinutes = wholeNumberIn(value.wakeMinutes, 0, 1439);
  const anchorSource = oneOf(value.anchorSource, JET_LAG_ANCHOR_SOURCES);
  const preDays = value.preDays === null ? null : wholeNumberIn(value.preDays, 0, MAX_PRE_ADJUST_DAYS);
  if (value.preDays !== null && preDays === null) return null;
  if (departureDate === null || departureMinutes === null || homeZone === null || destZone === null) return null;
  if (bedMinutes === null || wakeMinutes === null || bedMinutes === wakeMinutes || anchorSource === null) return null;
  return { departureDate, departureMinutes, homeZone, destZone, preDays, bedMinutes, wakeMinutes, anchorSource };
}

function parseWindDown(value: Json | undefined): UserData['windDown'] {
  if (!isRecord(value)) return null;
  const at = typeof value.at === 'number' && Number.isSafeInteger(value.at) && value.at > 0 ? value.at : null;
  const bed = wholeNumberIn(value.bed, 0, 1439);
  return at === null || bed === null ? null : { at, bed };
}

/** Layouts saved before "What stood out" existed get it as the second section, after the brief; it can be hidden like any other. */
function withStoodOut(saved: readonly HomeSection[], version: number | null): HomeSection[] {
  if ((version !== null && version >= 2) || saved.includes('stoodOut')) return [...saved];
  const at = saved.indexOf('brief') + 1;
  return [...saved.slice(0, at), 'stoodOut', ...saved.slice(at)];
}

export function layoutVersionOf(record: Readonly<Record<string, Json>>): number | null {
  return wholeNumberIn(record.homeLayoutVersion, 1, Number.MAX_SAFE_INTEGER);
}

export function parseUserData(raw: string | null): UserData {
  const base = defaultUserData();
  if (raw === null || raw === '') return base;
  let parsed: Json;
  try {
    parsed = JSON.parse(raw) as Json;
  } catch {
    return base;
  }
  if (!isRecord(parsed)) return base;
  const notifications = isRecord(parsed.notifications) ? parsed.notifications : {};
  const tiles = listOf(parsed.dashboardTiles, DASHBOARD_TILES);
  const previous = Array.isArray(parsed.previousDashboardTiles) ? listOf(parsed.previousDashboardTiles, DASHBOARD_TILES) : null;
  const saved = listOf(parsed.homeSections, HOME_SECTIONS);
  const layoutVersion = layoutVersionOf(parsed);
  const sections = layoutVersion === null && saved.join() === FORMER_DEFAULT_SECTIONS.join() ? base.homeSections : withStoodOut(saved, layoutVersion);
  const previousSections = Array.isArray(parsed.previousHomeSections) ? listOf(parsed.previousHomeSections, HOME_SECTIONS) : null;
  return {
    name: textOrNull(parsed.name, 40),
    heightCm: numberIn(parsed.heightCm, 80, 250),
    weightKg: numberIn(parsed.weightKg, 25, 300),
    sex: oneOf(parsed.sex, ['female', 'male', 'other'] as const),
    goals: listOf(parsed.goals, GOALS),
    stepsGoal: numberIn(parsed.stepsGoal, 1000, 50000),
    onboardingDone: parsed.onboardingDone === true,
    updateOffer: oneOf(parsed.updateOffer, ['yes', 'no'] as const) ?? 'unasked',
    homeHero: oneOf(parsed.homeHero, ['classic', 'compact'] as const) ?? base.homeHero,
    dashboardTiles: tiles.length > 0 ? tiles : base.dashboardTiles,
    previousDashboardTiles: previous && previous.length > 0 ? previous : null,
    homeSections: Array.isArray(parsed.homeSections) ? sections : base.homeSections,
    homeLayoutVersion: Math.max(layoutVersion ?? HOME_LAYOUT_VERSION, HOME_LAYOUT_VERSION),
    previousHomeSections: previousSections,
    notifications: {
      enabled: notifications.enabled === true,
      morningDigest: typeof notifications.morningDigest === 'boolean' ? notifications.morningDigest : base.notifications.morningDigest,
      syncProblems: typeof notifications.syncProblems === 'boolean' ? notifications.syncProblems : base.notifications.syncProblems,
      goals: notifications.goals === true,
      coachCheckins: notifications.coachCheckins === true,
      appUpdates: notifications.appUpdates !== false,
      strengthLockScreen: notifications.strengthLockScreen !== false,
      ...(typeof notifications.yearStoryReady === 'boolean' ? { yearStoryReady: notifications.yearStoryReady } : {}),
      lowBattery: typeof notifications.lowBattery === 'boolean' ? notifications.lowBattery : isRecord(parsed.notifications) ? notifications.enabled === true : true,
      quietStart: clockOr(notifications.quietStart, base.notifications.quietStart),
      quietEnd: clockOr(notifications.quietEnd, base.notifications.quietEnd),
    },
    journalQuestions: Array.isArray(parsed.journalQuestions) ? stringList(parsed.journalQuestions, 40, 40).filter((id) => ID.test(id)) : null,
    journal: parseJournal(parsed.journal),
    feelingWellDay: typeof parsed.feelingWellDay === 'string' && parseIsoDate(parsed.feelingWellDay) !== null ? parsed.feelingWellDay : null,
    weeklyPlan: parseWeeklyPlan(parsed.weeklyPlan),
    event: parseEvent(parsed.event),
    network: parseNetworkPrefs(parsed.network),
    coach: parseCoachPrefs(parsed.coach),
    jetLagPlan: parseJetLagPlan(parsed.jetLagPlan),
    sleepGoal: oneOf(parsed.sleepGoal, SLEEP_GOALS),
    windDown: parseWindDown(parsed.windDown),
    jetLagShiftAlarm: parsed.jetLagShiftAlarm === true,
    widgetValues: parsed.widgetValues !== false,
    stealthMode: parseStealthMode(parsed.stealthMode),
    hideRouteEnds: typeof parsed.hideRouteEnds === 'boolean' ? parsed.hideRouteEnds : base.hideRouteEnds,
    loadBuzz: parseLoadBuzzPrefs(parsed.loadBuzz),
    phoneBuzz: parsePhoneBuzz(parsed.phoneBuzz),
    wearLocation: oneOf(parsed.wearLocation, WEAR_LOCATIONS),
    theme: oneOf(parsed.theme, THEME_PREFERENCES) ?? base.theme,
    stravaAutoShare: parseAutoSharePrefs(parsed.stravaAutoShare),
    rawRetentionDays: RAW_RETENTION_DAYS.find((days) => days === parsed.rawRetentionDays) ?? null,
    vendorUse: {
      accuracy: !isRecord(parsed.vendorUse) || parsed.vendorUse.accuracy !== false,
      history: !isRecord(parsed.vendorUse) || parsed.vendorUse.history !== false,
    },
    officialAppMode: oneOf(parsed.officialAppMode, OFFICIAL_APP_MODES),
    cuffLog: parsed.cuffLog === true,
    pregnancyPrefs: parsePregnancyPrefs(parsed.pregnancyPrefs),
    weightGoalKg: numberIn(parsed.weightGoalKg, 25, 300),
    backgroundSync: typeof parsed.backgroundSync === 'boolean' ? parsed.backgroundSync : null,
    yearStory: parsed.yearStory !== false,
  };
}

export function serializeUserData(data: UserData): string {
  return JSON.stringify(data);
}

export function initialOf(name: string | null): string | null {
  if (name === null) return null;
  const first = Array.from(name.trim())[0];
  return first ? first.toUpperCase() : null;
}
