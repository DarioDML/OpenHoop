import type { Href } from 'expo-router';

import { translate, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import type { VitalRoute } from '@/ui/daily/metrics';
import { withDay } from '@/ui/daily/useDayParam';
import { SECTION_TITLE, SETTINGS, foldText, meaningfulWords, settingHref, type SettingDescriptor } from '@/ui/settings/settingsIndex';

import { CATALOGUE, type MetricCategory } from './healthDerived';
import { TERM_IDS, TERMS, termLine, termName, type TermId } from './terms';
import type { Language } from './types';

type PlainPath =
  | '/'
  | '/sleep'
  | '/sleep/need'
  | '/sleep/tonight'
  | '/sleep/edit'
  | '/training'
  | '/training/target'
  | '/training/steps'
  | '/training/calories'
  | '/training/recovery'
  | '/strength'
  | '/activity/start'
  | '/readiness'
  | '/journal'
  | '/week'
  | '/brief'
  | '/stood-out'
  | '/help'
  | '/help/answers'
  | '/help/tours'
  | '/help/levels'
  | '/help/about'
  | '/help/support'
  | '/notifications'
  | '/home/customize'
  | '/home/widgets'
  | '/health'
  | '/health/heart-rate'
  | '/health/ecg'
  | '/health/irregular-rhythm'
  | '/health/blood-pressure'
  | '/health/stress'
  | '/health/breathing'
  | '/health/vo2max'
  | '/health/body-age'
  | '/health/body-composition'
  | '/health/labs'
  | '/health/cycle'
  | '/health/symptoms'
  | '/health/pregnancy'
  | '/health/report'
  | '/band'
  | '/band/battery-pack'
  | '/band/configuration'
  | '/band/raw'
  | '/band/diagnostics'
  | '/band/readings'
  | '/you'
  | '/you/edit'
  | '/you/achievements'
  | '/you/accuracy'
  | '/you/data'
  | '/you/history'
  | '/you/set-aside'
  | '/you/copy'
  | '/you/backup'
  | '/you/export'
  | '/you/privacy'
  | '/you/connections'
  | '/coach'
  | '/settings/terms'
  | '/settings/donate-data'
  | '/settings/strava'
  | '/settings/stealth'
  | '/coach/settings'
  | '/coach/memory'
  | '/coach/check-in'
  | '/coach/history';

export type FindPath = PlainPath | VitalRoute;

export type SearchKind = 'metric' | 'page' | 'setting' | 'term';

interface FoldedEntry {
  label: string;
  labelWords: readonly string[];
  text: string;
  compact: string;
  starts: ReadonlySet<number>;
}

export interface SearchEntry {
  id: string;
  kind: SearchKind;
  label: string;
  sub?: string;
  href: Href;
  keywords: string[];
  path: string;
  params?: Readonly<Record<string, string>>;
  takesDay: boolean;
  /** The page to put a viewed day on, when the entry takes one. */
  dayPath: FindPath | null;
  term?: TermId;
  catalogueId?: string;
  category?: MetricCategory;
  folded: FoldedEntry;
}

type EntryFields = Omit<SearchEntry, 'folded'>;

interface Target {
  path: FindPath;
  params?: Readonly<Record<string, string>>;
  day: boolean;
}

type Area = 'today' | 'sleep' | 'training' | 'readiness' | 'health' | 'band' | 'you' | 'help' | 'coach';

const AREA_LABEL: Readonly<Record<Area, TranslationKey>> = {
  today: 'tabs.today',
  sleep: 'tabs.sleep',
  training: 'tabs.training',
  readiness: 'screen.readiness',
  health: 'tabs.health',
  band: 'bandPage.title',
  you: 'you.title',
  help: 'set.section.help',
  coach: 'coach.title',
};

const AREA_OF: Readonly<Partial<Record<FindPath, Area>>> = {
  '/': 'today',
  '/brief': 'today',
  '/stood-out': 'today',
  '/notifications': 'today',
  '/home/customize': 'today',
  '/home/widgets': 'today',
  '/week': 'today',
  '/readiness': 'readiness',
  '/journal': 'readiness',
  '/coach': 'coach',
  '/coach/settings': 'coach',
  '/coach/memory': 'coach',
  '/coach/check-in': 'coach',
  '/coach/history': 'coach',
};

function areaOf(path: FindPath): Area {
  const fixed = AREA_OF[path];
  if (fixed !== undefined) return fixed;
  if (path.startsWith('/sleep')) return 'sleep';
  if (path.startsWith('/training') || path.startsWith('/strength') || path.startsWith('/activity')) return 'training';
  if (path.startsWith('/health')) return 'health';
  if (path.startsWith('/band')) return 'band';
  if (path.startsWith('/help')) return 'help';
  return 'you';
}

const on = (path: FindPath, params?: Readonly<Record<string, string>>): Target => ({ path, params, day: true });
const at = (path: FindPath, params?: Readonly<Record<string, string>>): Target => ({ path, params, day: false });

const TERM_TARGET: Readonly<Record<TermId, Target>> = {
  readiness: on('/readiness'),
  offNight: on('/readiness', { range: 'day' }),
  hrv: on('/health/vital/hrv'),
  hrvTrend: on('/health/vital/hrv'),
  beatQuality: on('/health/vital/hrv'),
  restingHr: on('/health/vital/resting-heart-rate'),
  respiratoryRate: on('/health/vital/respiratory-rate'),
  spo2: on('/health/vital/blood-oxygen'),
  skinTemp: on('/health/vital/skin-temperature'),
  skinTempChange: on('/health/vital/skin-temperature'),
  normalRange: on('/health'),
  sleepScore: on('/sleep'),
  asleep: on('/sleep', { range: 'day' }),
  inBed: on('/sleep', { range: 'day' }),
  consistency: on('/sleep', { range: 'week' }),
  sleepRegularity: on('/sleep', { range: 'day' }),
  efficiency: on('/sleep'),
  sleepStress: on('/sleep', { range: 'day' }),
  hoursVsNeed: on('/sleep', { range: 'day' }),
  hrDip: on('/sleep', { range: 'day' }),
  eveningHr: on('/sleep', { range: 'day' }),
  sleepingHr: on('/sleep', { range: 'day' }),
  restorative: on('/sleep'),
  latency: on('/sleep', { range: 'day' }),
  disturbances: on('/sleep', { range: 'day' }),
  stages: on('/sleep', { range: 'day' }),
  sleepNeed: on('/sleep/need'),
  sleepDebt: on('/sleep/need'),
  sleepBank: on('/sleep/need'),
  load: on('/training'),
  loadTrend: on('/training', { range: 'day' }),
  loadDose: on('/training/target'),
  validMinutes: on('/training/target'),
  workoutTrigger: on('/training', { range: 'day' }),
  zones: on('/training', { range: 'day' }),
  loadTarget: on('/training/target'),
  easyDay: on('/training/target'),
  hrRecovery: on('/training/recovery'),
  steps: on('/training/steps'),
  cadence: on('/training/steps'),
  movingMinutes: on('/training/steps'),
  calories: on('/training/calories', { range: 'day' }),
  sessionLoad: at('/strength'),
  stress: on('/health/stress'),
  heartRate: on('/health/heart-rate'),
  awakeHr: on('/health/heart-rate'),
  vo2max: at('/health/vo2max'),
  bodyAge: at('/health/body-age'),
  wearTime: on('/band/readings'),
  level: at('/you'),
  loadMaxHr: on('/training/target'),
  maxHrObserved: at('/you/edit'),
  setAside: at('/you/set-aside'),
  coachProfile: at('/coach/memory'),
  coachCorrection: at('/coach/memory'),
};

const TERM_KEYWORDS: Readonly<Partial<Record<TermId, TranslationKey>>> = {
  hrv: 'find.kw.term.hrv',
  hrvTrend: 'find.kw.term.hrvTrend',
  beatQuality: 'find.kw.term.beatQuality',
  restingHr: 'find.kw.term.restingHr',
  respiratoryRate: 'find.kw.term.respiratoryRate',
  spo2: 'find.kw.term.spo2',
  skinTemp: 'find.kw.term.skinTemp',
  skinTempChange: 'find.kw.term.skinTempChange',
  offNight: 'find.kw.term.offNight',
  readiness: 'find.kw.term.readiness',
  asleep: 'find.kw.term.asleep',
  stages: 'find.kw.term.stages',
  hoursVsNeed: 'find.kw.term.hoursVsNeed',
  sleepingHr: 'find.kw.term.sleepingHr',
  hrDip: 'find.kw.term.hrDip',
  latency: 'find.kw.term.latency',
  disturbances: 'find.kw.term.disturbances',
  restorative: 'find.kw.term.restorative',
  zones: 'find.kw.term.zones',
  hrRecovery: 'find.kw.term.hrRecovery',
  cadence: 'find.kw.term.cadence',
  movingMinutes: 'find.kw.term.movingMinutes',
  calories: 'find.kw.term.calories',
  wearTime: 'find.kw.term.wearTime',
  heartRate: 'find.kw.term.heartRate',
  bodyAge: 'find.kw.term.bodyAge',
  vo2max: 'find.kw.term.vo2max',
  sessionLoad: 'find.kw.term.sessionLoad',
  level: 'find.kw.term.level',
};

const TERM_SPELLINGS: Readonly<Partial<Record<TermId, readonly string[]>>> = {
  loadTarget: ['belastingdoel'],
  easyDay: ['rustdag'],
};

interface PageSpec {
  id: string;
  label: TranslationKey;
  target: Target;
  keywords: TranslationKey;
  catalogueId?: string;
}

const PAGES: readonly PageSpec[] = [
  { id: 'today', label: 'tabs.today', target: at('/'), keywords: 'find.kw.today' },
  { id: 'sleep', label: 'tabs.sleep', target: on('/sleep'), keywords: 'find.kw.sleep' },
  { id: 'tonight', label: 'tonight.title', target: at('/sleep/tonight'), keywords: 'find.kw.tonight' },
  { id: 'sleepEdit', label: 'sleepx.edit', target: on('/sleep/edit'), keywords: 'find.kw.sleepEdit' },
  { id: 'readiness', label: 'screen.readiness', target: on('/readiness'), keywords: 'find.kw.readiness' },
  { id: 'journal', label: 'journal.pageTitle', target: at('/journal'), keywords: 'find.kw.journal' },
  { id: 'impacts', label: 'journal.tab.impacts', target: at('/journal', { tab: 'impacts' }), keywords: 'find.kw.impacts' },
  { id: 'training', label: 'tabs.training', target: on('/training'), keywords: 'find.kw.training' },
  { id: 'strength', label: 'strength.home.title', target: at('/strength'), keywords: 'find.kw.strength' },
  { id: 'activityStart', label: 'activity.start.title', target: at('/activity/start'), keywords: 'find.kw.activityStart' },
  { id: 'week', label: 'plan.title', target: on('/week', { range: 'week' }), keywords: 'find.kw.week' },
  { id: 'month', label: 'plan.monthly.title', target: on('/week', { range: 'month' }), keywords: 'find.kw.month' },
  { id: 'brief', label: 'home.brief', target: at('/brief', { slot: 'morning' }), keywords: 'find.kw.brief' },
  { id: 'stoodOut', label: 'standOut.title', target: on('/stood-out'), keywords: 'find.kw.stoodOut' },
  { id: 'help', label: 'set.section.help', target: at('/help'), keywords: 'find.kw.help' },
  { id: 'helpAnswers', label: 'youHelp.answers', target: at('/help/answers'), keywords: 'find.kw.help' },
  { id: 'helpTours', label: 'help.tours', target: at('/help/tours'), keywords: 'find.kw.help' },
  { id: 'helpLevels', label: 'youHelp.levels', target: at('/help/levels'), keywords: 'youHelp.kw.levels' },
  { id: 'about', label: 'set.about', target: at('/help/about'), keywords: 'set.kw.about' },
  { id: 'support', label: 'set.support', target: at('/help/support'), keywords: 'set.kw.support' },
  { id: 'evening', label: 'home.evening', target: at('/brief', { slot: 'evening' }), keywords: 'find.kw.evening' },
  { id: 'notifications', label: 'home.notifications', target: at('/notifications'), keywords: 'find.kw.notifications' },
  { id: 'health', label: 'tabs.health', target: on('/health'), keywords: 'find.kw.health' },
  { id: 'heartRate', label: 'health.hr.title', target: on('/health/heart-rate'), keywords: 'find.kw.heartRate' },
  { id: 'ecg', label: 'health.metrics.ecg', target: at('/health/ecg'), keywords: 'find.kw.ecg', catalogueId: 'ecg' },
  { id: 'rhythm', label: 'health.irregularRhythm.title', target: at('/health/irregular-rhythm'), keywords: 'find.kw.rhythm' },
  { id: 'bloodPressure', label: 'health.metrics.bloodPressure', target: at('/health/blood-pressure'), keywords: 'find.kw.bloodPressure', catalogueId: 'bloodPressure' },
  { id: 'stress', label: 'health.stress.title', target: on('/health/stress'), keywords: 'find.kw.stress' },
  { id: 'breathing', label: 'health.breathing.title', target: at('/health/breathing'), keywords: 'find.kw.breathing' },
  { id: 'bodyAge', label: 'health.bodyAge.title', target: at('/health/body-age'), keywords: 'find.kw.bodyAge' },
  { id: 'weight', label: 'health.metrics.weight', target: at('/health/body-composition'), keywords: 'find.kw.weight', catalogueId: 'weight' },
  { id: 'bodyComposition', label: 'health.bodyComposition.title', target: at('/health/body-composition'), keywords: 'find.kw.bodyComposition' },
  { id: 'labs', label: 'health.metrics.labs', target: at('/health/labs'), keywords: 'find.kw.labs', catalogueId: 'labs' },
  { id: 'cycle', label: 'health.metrics.cycle', target: at('/health/cycle'), keywords: 'find.kw.cycle', catalogueId: 'cycle' },
  { id: 'symptoms', label: 'health.symptoms.title', target: at('/health/symptoms'), keywords: 'find.kw.symptoms' },
  { id: 'pregnancy', label: 'health.pregnancy.title', target: at('/health/pregnancy'), keywords: 'find.kw.pregnancy' },
  { id: 'report', label: 'health.report.title', target: at('/health/report'), keywords: 'find.kw.report' },
  { id: 'band', label: 'bandPage.title', target: on('/band'), keywords: 'find.kw.band' },
  { id: 'batteryPack', label: 'device.batteryPack', target: at('/band/battery-pack'), keywords: 'find.kw.batteryPack' },
  { id: 'bandConfiguration', label: 'bandConfig.configTitle', target: at('/band/configuration'), keywords: 'find.kw.bandConfiguration' },
  { id: 'bandRaw', label: 'bandPage.raw.title', target: at('/band/raw'), keywords: 'find.kw.bandRaw' },
  { id: 'bandDiagnostics', label: 'bandPage.diag.title', target: at('/band/diagnostics'), keywords: 'find.kw.bandDiagnostics' },
  { id: 'bandReadings', label: 'youHelp.page.bandReadings', target: at('/band/readings'), keywords: 'youHelp.kw.bandReadings' },
  { id: 'you', label: 'you.title', target: at('/you'), keywords: 'find.kw.you' },
  { id: 'youEdit', label: 'profile.edit', target: at('/you/edit'), keywords: 'find.kw.youEdit' },
  { id: 'achievements', label: 'profile.achievements', target: at('/you/achievements'), keywords: 'find.kw.achievements' },
  { id: 'accuracy', label: 'aboutx.accuracy.title', target: at('/you/accuracy'), keywords: 'find.kw.accuracy' },
  { id: 'data', label: 'set.importExport', target: at('/you/data'), keywords: 'find.kw.data' },
  { id: 'backup', label: 'set.section.backup', target: at('/you/backup'), keywords: 'set.kw.backup' },
  { id: 'export', label: 'set.exportData', target: at('/you/export'), keywords: 'set.kw.importExport' },
  { id: 'privacy', label: 'set.section.privacy', target: at('/you/privacy'), keywords: 'set.kw.network' },
  { id: 'connections', label: 'set.section.connections', target: at('/you/connections'), keywords: 'set.kw.healthConnect' },
  { id: 'history', label: 'history.title', target: at('/you/history'), keywords: 'find.kw.history' },
  { id: 'coach', label: 'coach.title', target: at('/coach'), keywords: 'find.kw.coach' },
  { id: 'glossary', label: 'terms.title', target: at('/settings/terms'), keywords: 'find.kw.glossary' },
];

const CATALOGUE_OF_TERM: ReadonlyMap<TermId, { id: string; category: MetricCategory }> = new Map(
  CATALOGUE.flatMap((item) => (item.term === null ? [] : [[item.term, { id: item.id, category: item.category }] as const])),
);

const CATEGORY_OF_CATALOGUE: ReadonlyMap<string, MetricCategory> = new Map(CATALOGUE.map((item) => [item.id, item.category]));

function isVitalRoute(path: FindPath): path is VitalRoute {
  return path.startsWith('/health/vital/');
}

function hrefOf({ path, params }: Target): Href {
  return params === undefined || isVitalRoute(path) ? path : { pathname: path, params };
}

/** The page that shows a term, on a given day where the page takes one; built here, never taken from a link. */
export function termHref(term: TermId, day: string | null): Href {
  const target = TERM_TARGET[term];
  if (!target.day || day === null) return hrefOf(target);
  if (isVitalRoute(target.path)) return withDay(target.path, day);
  return { pathname: target.path, params: { ...target.params, day } };
}

export function entryHref(entry: SearchEntry, day: string | null): Href {
  if (entry.dayPath === null || day === null) return entry.href;
  if (isVitalRoute(entry.dayPath)) return withDay(entry.dayPath, day);
  return { pathname: entry.dayPath, params: { ...entry.params, day } };
}

function otherLanguage(language: Language): Language {
  return language === 'en' ? 'nl' : 'en';
}

function bothLanguages(key: TranslationKey, t: TFunction, other: Language): string[] {
  return [t(key), translate(other, key)];
}

function placeOf(path: FindPath, t: TFunction): string {
  return t(AREA_LABEL[areaOf(path)]);
}

function metricEntry(term: TermId, t: TFunction, other: Language): EntryFields {
  const target = TERM_TARGET[term];
  const tOther: TFunction = (key, params) => translate(other, key, params);
  const extra = TERM_KEYWORDS[term];
  const catalogue = CATALOGUE_OF_TERM.get(term);
  return {
    id: `metric-${term}`,
    kind: 'metric',
    label: termName(term, t),
    sub: subUnlessLabel(placeOf(target.path, t), termName(term, t)),
    href: hrefOf(target),
    keywords: [termName(term, t, true), termName(term, tOther), termName(term, tOther, true), ...(TERM_SPELLINGS[term] ?? []), ...(extra === undefined ? [] : bothLanguages(extra, t, other))],
    path: target.path,
    params: target.params,
    takesDay: target.day,
    dayPath: target.day ? target.path : null,
    term,
    catalogueId: catalogue?.id,
    category: catalogue?.category,
  };
}

function subUnlessLabel(sub: string | undefined, label: string): string | undefined {
  return sub === label ? undefined : sub;
}

function pageEntry(page: PageSpec, t: TFunction, other: Language): EntryFields {
  const { target } = page;
  const category = page.catalogueId === undefined ? undefined : CATEGORY_OF_CATALOGUE.get(page.catalogueId);
  return {
    id: `page-${page.id}`,
    kind: page.catalogueId === undefined ? 'page' : 'metric',
    label: t(page.label),
    sub: subUnlessLabel(placeOf(target.path, t), t(page.label)),
    href: hrefOf(target),
    keywords: [translate(other, page.label), ...bothLanguages(page.keywords, t, other)],
    path: target.path,
    params: target.params,
    takesDay: target.day,
    dayPath: target.day ? target.path : null,
    catalogueId: page.catalogueId,
    category,
  };
}

/** Settings shown under another name on their page; the old name stays a keyword in both languages. */
const SETTING_RENAMED: Readonly<Partial<Record<string, { label: TranslationKey; keywords: readonly TranslationKey[] }>>> = {
  glossary: { label: 'youHelp.words', keywords: ['youHelp.kw.words'] },
  calculation: { label: 'youHelp.calc', keywords: ['youHelp.kw.calc'] },
};

const DAY_SETTING_PATHS: readonly FindPath[] = ['/week', '/band'];

function stringParams(params: object | undefined): Record<string, string> | undefined {
  if (params === undefined) return undefined;
  const kept = Object.entries(params).filter((pair): pair is [string, string] => typeof pair[1] === 'string');
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

function queryParams(query: string): Record<string, string> {
  return Object.fromEntries(
    query.split('&').map((pair) => {
      const [key = '', value = ''] = pair.split('=');
      return [key, decodeURIComponent(value)];
    }),
  );
}

function hrefParts(href: Href): { path: string; params?: Readonly<Record<string, string>> } {
  if (typeof href === 'string') {
    const [path = href, query] = href.split('?');
    return { path, params: query === undefined ? undefined : queryParams(query) };
  }
  return { path: href.pathname, params: stringParams(href.params) };
}

function settingEntry(setting: SettingDescriptor, t: TFunction, other: Language): EntryFields {
  const renamed = SETTING_RENAMED[setting.id];
  const label = t(renamed?.label ?? setting.label);
  const href = settingHref(setting);
  const { path, params } = hrefParts(href);
  const dayPath = DAY_SETTING_PATHS.find((day) => day === path) ?? null;
  const names = renamed === undefined ? [translate(other, setting.label)] : [translate(other, renamed.label), ...bothLanguages(setting.label, t, other), ...renamed.keywords.flatMap((key) => bothLanguages(key, t, other))];
  return {
    id: `setting-${setting.id}`,
    kind: 'setting',
    label,
    sub: subUnlessLabel(t(SECTION_TITLE[setting.section]), label),
    href,
    keywords: [...names, ...(setting.sub === undefined ? [] : bothLanguages(setting.sub, t, other)), ...setting.keywords.flatMap((key) => bothLanguages(key, t, other))],
    path,
    params,
    takesDay: dayPath !== null,
    dayPath,
  };
}

function termEntry(term: TermId, t: TFunction, other: Language): EntryFields {
  const label = termName(term, t);
  const params = { q: label };
  return {
    id: `term-${term}`,
    kind: 'term',
    label,
    sub: t(termLine(term)),
    href: { pathname: '/settings/terms', params },
    keywords: [translate(other, TERMS[term].name)],
    path: '/settings/terms',
    params,
    takesDay: false,
    dayPath: null,
    term,
  };
}

function foldEntry(entry: EntryFields): SearchEntry {
  const label = foldText(entry.label).trim();
  const described = entry.kind === 'term' ? [entry.sub ?? ''] : [];
  const words = foldText([entry.label, ...described, ...entry.keywords].join(' ')).trim().split(/\s+/);
  const starts = new Set<number>();
  let offset = 0;
  for (const word of words) {
    starts.add(offset);
    offset += word.length;
  }
  return { ...entry, folded: { label, labelWords: label.split(' '), text: words.join(' '), compact: words.join(''), starts } };
}

export function buildSearchIndex({ t, language }: { t: TFunction; language: Language }): SearchEntry[] {
  const other = otherLanguage(language);
  const metrics = TERM_IDS.map((term) => metricEntry(term, t, other));
  const pages = PAGES.map((page) => pageEntry(page, t, other));
  const settings = SETTINGS.filter((setting) => setting.androidOnly !== true || !isIos()).map((setting) => settingEntry(setting, t, other));
  const terms = TERM_IDS.map((term) => termEntry(term, t, other));
  return [...metrics, ...pages, ...settings, ...terms].map(foldEntry);
}

const KIND_RANK: Readonly<Record<SearchKind, number>> = { metric: 0, page: 1, setting: 2, term: 3 };
const PARTIAL_WORD_LENGTH = 3;
const COMPACT_LENGTH = 4;

interface Match {
  entry: SearchEntry;
  matched: number;
  rare: boolean;
  rank: number;
  position: number;
}

function matchRank({ label, labelWords, text }: FoldedEntry, words: readonly string[], phrases: readonly string[]): number {
  if (phrases.includes(label)) return 0;
  if (phrases.some((phrase) => label.startsWith(phrase))) return 1;
  if (words.every((word) => labelWords.some((part) => part.startsWith(word)))) return 2;
  if (words.every((word) => label.includes(word))) return 3;
  return phrases.some((phrase) => phrase.includes(' ') && text.includes(phrase)) ? 4 : 5;
}

function matchesCompact({ compact, starts }: FoldedEntry, word: string): boolean {
  for (let at = compact.indexOf(word); at !== -1; at = compact.indexOf(word, at + 1)) {
    if (starts.has(at)) return true;
  }
  return false;
}

function compactRank({ label }: FoldedEntry, word: string): number {
  const compactLabel = label.replace(/ /g, '');
  if (compactLabel === word) return 0;
  return compactLabel.startsWith(word) ? 1 : 5;
}

function byRelevance(a: Match, b: Match): number {
  return b.matched - a.matched || Number(b.rare) - Number(a.rare) || a.rank - b.rank || KIND_RANK[a.entry.kind] - KIND_RANK[b.entry.kind] || a.position - b.position;
}

function fullMatches(index: readonly SearchEntry[], words: readonly string[], phrase: string, oneWord: string | null): Match[] {
  const phrases = [phrase, words.join(' ')];
  return index.flatMap((entry, position) => {
    const { folded } = entry;
    if (words.every((word) => folded.text.includes(word))) return [{ entry, matched: words.length, rare: true, rank: matchRank(folded, words, phrases), position }];
    if (oneWord !== null && matchesCompact(folded, oneWord)) return [{ entry, matched: words.length, rare: true, rank: compactRank(folded, oneWord), position }];
    return [];
  });
}

function partialMatches(index: readonly SearchEntry[], words: readonly string[]): Match[] {
  const usable = words.filter((word) => word.length >= PARTIAL_WORD_LENGTH);
  const found = usable.map((word) => ({ word, count: index.filter((entry) => entry.folded.text.includes(word)).length })).filter(({ count }) => count > 0);
  const rarest = found.reduce<{ word: string; count: number } | null>((best, next) => (best === null || next.count < best.count ? next : best), null);
  if (rarest === null) return [];
  return index.flatMap((entry, position) => {
    const { folded } = entry;
    const matched = usable.filter((word) => folded.text.includes(word));
    const starts = matched.some((word) => folded.labelWords.some((part) => part.startsWith(word)));
    if ((!matched.includes(rarest.word) && !starts) || words.every((word) => folded.text.includes(word))) return [];
    return [{ entry, matched: matched.length, rare: matched.includes(rarest.word), rank: matchRank(folded, matched, [matched.join(' ')]), position }];
  });
}

export function hasSearchWords(query: string): boolean {
  return meaningfulWords(query).length > 0;
}

export function search(index: readonly SearchEntry[], query: string): SearchEntry[] {
  const words = meaningfulWords(query);
  if (words.length === 0) return [];
  const phrase = foldText(query).trim();
  const typed = query.trim();
  const compact = phrase.replace(/ /g, '');
  const oneWord = /\s/.test(typed) || compact.length < COMPACT_LENGTH ? null : compact;
  const full = fullMatches(index, words, phrase, oneWord).sort(byRelevance);
  const partial = words.length > 1 ? partialMatches(index, words).sort(byRelevance) : [];
  const ranked = [...full, ...partial];
  const metricTerms = new Set(ranked.flatMap(({ entry }) => (entry.kind === 'metric' && entry.term !== undefined ? [entry.term] : [])));
  const seen = new Set<string>();
  return ranked.flatMap(({ entry }) => {
    if (entry.kind === 'term' && entry.term !== undefined && metricTerms.has(entry.term)) return [];
    const key = `${entry.folded.label}|${entry.path}|${JSON.stringify(entry.params ?? {})}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [entry];
  });
}
