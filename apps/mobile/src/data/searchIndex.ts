import type { Href } from 'expo-router';

import { translate, type TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import type { VitalRoute } from '@/ui/daily/metrics';
import { withDay } from '@/ui/daily/useDayParam';
import { SECTION_TITLE, SETTINGS, foldText, queryWords, type SettingDescriptor } from '@/ui/settings/settingsIndex';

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
  | '/home/morning-brief'
  | '/home/evening-review'
  | '/home/notifications'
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
  | '/you'
  | '/you/edit'
  | '/you/achievements'
  | '/you/accuracy'
  | '/you/data'
  | '/coach'
  | '/settings/terms'
  | '/settings/donate-data'
  | '/settings/strava'
  | '/coach/settings'
  | '/coach/memory'
  | '/coach/check-in'
  | '/coach/history';

export type FindPath = PlainPath | VitalRoute;

export type SearchKind = 'metric' | 'page' | 'setting' | 'term';

export interface SearchEntry {
  id: string;
  kind: SearchKind;
  label: string;
  sub?: string;
  href: Href;
  keywords: string[];
  path: FindPath;
  params?: Readonly<Record<string, string>>;
  takesDay: boolean;
  term?: TermId;
  catalogueId?: string;
  category?: MetricCategory;
}

interface Target {
  path: FindPath;
  params?: Readonly<Record<string, string>>;
  day: boolean;
}

type Area = 'today' | 'sleep' | 'training' | 'readiness' | 'health' | 'band' | 'you' | 'coach';

const AREA_LABEL: Readonly<Record<Area, TranslationKey>> = {
  today: 'tabs.today',
  sleep: 'tabs.sleep',
  training: 'tabs.training',
  readiness: 'screen.readiness',
  health: 'tabs.health',
  band: 'bandPage.title',
  you: 'you.title',
  coach: 'coach.title',
};

const AREA_OF: Readonly<Partial<Record<FindPath, Area>>> = {
  '/': 'today',
  '/home/morning-brief': 'today',
  '/home/evening-review': 'today',
  '/home/notifications': 'today',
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
  stages: on('/sleep'),
  sleepNeed: at('/sleep/need'),
  sleepDebt: at('/sleep/need'),
  sleepBank: at('/sleep/need'),
  load: on('/training'),
  loadTrend: on('/training', { range: 'day' }),
  loadDose: on('/training/target'),
  validMinutes: on('/training/target'),
  workoutTrigger: on('/training', { range: 'day' }),
  zones: on('/training', { range: 'day' }),
  loadTarget: on('/training/target'),
  hrRecovery: on('/training/recovery'),
  steps: on('/training/steps'),
  cadence: on('/training/steps'),
  calories: on('/training/calories'),
  sessionLoad: at('/strength'),
  stress: on('/health/stress'),
  heartRate: at('/health/heart-rate'),
  awakeHr: at('/health/heart-rate'),
  vo2max: at('/health/vo2max'),
  bodyAge: at('/health/body-age'),
  wearTime: on('/band'),
  level: at('/you'),
  loadMaxHr: on('/training/target'),
  maxHrObserved: at('/you/edit'),
};

const TERM_KEYWORDS: Readonly<Partial<Record<TermId, TranslationKey>>> = {
  hrv: 'find.kw.term.hrv',
  hrvTrend: 'find.kw.term.hrvTrend',
  beatQuality: 'find.kw.term.beatQuality',
  restingHr: 'find.kw.term.restingHr',
  respiratoryRate: 'find.kw.term.respiratoryRate',
  spo2: 'find.kw.term.spo2',
  skinTemp: 'find.kw.term.skinTemp',
  offNight: 'find.kw.term.offNight',
  readiness: 'find.kw.term.readiness',
  asleep: 'find.kw.term.asleep',
  stages: 'find.kw.term.stages',
  hoursVsNeed: 'find.kw.term.hoursVsNeed',
  sleepingHr: 'find.kw.term.sleepingHr',
  hrDip: 'find.kw.term.hrDip',
  zones: 'find.kw.term.zones',
  hrRecovery: 'find.kw.term.hrRecovery',
  cadence: 'find.kw.term.cadence',
  calories: 'find.kw.term.calories',
  wearTime: 'find.kw.term.wearTime',
  heartRate: 'find.kw.term.heartRate',
  bodyAge: 'find.kw.term.bodyAge',
  vo2max: 'find.kw.term.vo2max',
  sessionLoad: 'find.kw.term.sessionLoad',
  level: 'find.kw.term.level',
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
  { id: 'brief', label: 'home.brief', target: at('/home/morning-brief'), keywords: 'find.kw.brief' },
  { id: 'evening', label: 'home.evening', target: at('/home/evening-review'), keywords: 'find.kw.evening' },
  { id: 'notifications', label: 'home.notifications', target: at('/home/notifications'), keywords: 'find.kw.notifications' },
  { id: 'health', label: 'tabs.health', target: on('/health'), keywords: 'find.kw.health' },
  { id: 'heartRate', label: 'health.hr.title', target: at('/health/heart-rate'), keywords: 'find.kw.heartRate' },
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
  { id: 'you', label: 'you.title', target: at('/you'), keywords: 'find.kw.you' },
  { id: 'youEdit', label: 'profile.edit', target: at('/you/edit'), keywords: 'find.kw.youEdit' },
  { id: 'achievements', label: 'profile.achievements', target: at('/you/achievements'), keywords: 'find.kw.achievements' },
  { id: 'accuracy', label: 'aboutx.accuracy.title', target: at('/you/accuracy'), keywords: 'find.kw.accuracy' },
  { id: 'data', label: 'set.importExport', target: at('/you/data'), keywords: 'find.kw.data' },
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

export function entryHref(entry: SearchEntry, day: string | null): Href {
  if (!entry.takesDay || day === null) return entry.href;
  if (isVitalRoute(entry.path)) return withDay(entry.path, day);
  return { pathname: entry.path, params: { ...entry.params, day } };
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

function metricEntry(term: TermId, t: TFunction, other: Language): SearchEntry {
  const target = TERM_TARGET[term];
  const tOther: TFunction = (key, params) => translate(other, key, params);
  const extra = TERM_KEYWORDS[term];
  const catalogue = CATALOGUE_OF_TERM.get(term);
  return {
    id: `metric-${term}`,
    kind: 'metric',
    label: termName(term, t),
    sub: placeOf(target.path, t),
    href: hrefOf(target),
    keywords: [termName(term, t, true), termName(term, tOther), termName(term, tOther, true), ...(extra === undefined ? [] : bothLanguages(extra, t, other))],
    path: target.path,
    params: target.params,
    takesDay: target.day,
    term,
    catalogueId: catalogue?.id,
    category: catalogue?.category,
  };
}

function pageEntry(page: PageSpec, t: TFunction, other: Language): SearchEntry {
  const { target } = page;
  const category = page.catalogueId === undefined ? undefined : CATEGORY_OF_CATALOGUE.get(page.catalogueId);
  return {
    id: `page-${page.id}`,
    kind: page.catalogueId === undefined ? 'page' : 'metric',
    label: t(page.label),
    sub: placeOf(target.path, t),
    href: hrefOf(target),
    keywords: [translate(other, page.label), ...bothLanguages(page.keywords, t, other)],
    path: target.path,
    params: target.params,
    takesDay: target.day,
    catalogueId: page.catalogueId,
    category,
  };
}

const SETTING_PATHS: ReadonlySet<string> = new Set<FindPath>([
  '/home/customize',
  '/home/widgets',
  '/week',
  '/you/edit',
  '/you/achievements',
  '/you/accuracy',
  '/you/data',
  '/strength',
  '/journal',
  '/band',
  '/band/configuration',
  '/band/raw',
  '/band/diagnostics',
  '/settings/terms',
  '/settings/donate-data',
  '/settings/strava',
  '/coach/settings',
  '/coach/memory',
  '/coach/check-in',
  '/coach/history',
]);

function isFindPath(path: string): path is FindPath {
  return SETTING_PATHS.has(path);
}

function queryParams(query: string): Record<string, string> {
  return Object.fromEntries(
    query.split('&').map((pair) => {
      const [key = '', value = ''] = pair.split('=');
      return [key, decodeURIComponent(value)];
    }),
  );
}

function settingTarget(setting: SettingDescriptor, label: string): { href: Href; path: FindPath; params?: Readonly<Record<string, string>>; takesDay: boolean } {
  const href = setting.href;
  if (typeof href === 'string') {
    const [path, query] = href.split('?');
    if (path !== undefined && isFindPath(path)) {
      const params = query === undefined ? undefined : queryParams(query);
      return { href, path, params, takesDay: path === '/week' || path === '/band' };
    }
  }
  const params = { q: label };
  return { href: { pathname: '/you', params }, path: '/you', params, takesDay: false };
}

function settingEntry(setting: SettingDescriptor, t: TFunction, other: Language): SearchEntry {
  const label = t(setting.label);
  const target = settingTarget(setting, label);
  return {
    id: `setting-${setting.id}`,
    kind: 'setting',
    label,
    sub: `${t('you.title')} › ${t(SECTION_TITLE[setting.section])}`,
    href: target.href,
    keywords: [
      translate(other, setting.label),
      ...(setting.sub === undefined ? [] : bothLanguages(setting.sub, t, other)),
      ...setting.keywords.flatMap((key) => bothLanguages(key, t, other)),
    ],
    path: target.path,
    params: target.params,
    takesDay: target.takesDay,
  };
}

function termEntry(term: TermId, t: TFunction, other: Language): SearchEntry {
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
    term,
  };
}

export function buildSearchIndex({ t, language }: { t: TFunction; language: Language }): SearchEntry[] {
  const other = otherLanguage(language);
  const metrics = TERM_IDS.map((term) => metricEntry(term, t, other));
  const pages = PAGES.map((page) => pageEntry(page, t, other));
  const settings = SETTINGS.map((setting) => settingEntry(setting, t, other));
  const terms = TERM_IDS.map((term) => termEntry(term, t, other));
  return [...metrics, ...pages, ...settings, ...terms];
}

const KIND_RANK: Readonly<Record<SearchKind, number>> = { metric: 0, page: 1, setting: 2, term: 3 };

function matchRank(entry: SearchEntry, words: readonly string[], phrase: string): number | null {
  const label = foldText(entry.label).trim();
  const labelWords = label.split(' ');
  const described = entry.kind === 'term' ? [entry.sub ?? ''] : [];
  const haystack = foldText([entry.label, ...described, ...entry.keywords].join(' '));
  if (!words.every((word) => haystack.includes(word))) return null;
  if (label === phrase) return 0;
  if (label.startsWith(phrase)) return 1;
  if (words.every((word) => labelWords.some((part) => part.startsWith(word)))) return 2;
  if (words.every((word) => label.includes(word))) return 3;
  return 4;
}

export function search(index: readonly SearchEntry[], query: string): SearchEntry[] {
  if (query.trim() === '') return [];
  const words = queryWords(query);
  if (words.length === 0) return [];
  const phrase = foldText(query).trim();
  const ranked = index.flatMap((entry, position) => {
    const rank = matchRank(entry, words, phrase);
    return rank === null ? [] : [{ entry, rank, position }];
  });
  ranked.sort((a, b) => a.rank - b.rank || KIND_RANK[a.entry.kind] - KIND_RANK[b.entry.kind] || a.position - b.position);
  const metricTerms = new Set(ranked.flatMap(({ entry }) => (entry.kind === 'metric' && entry.term !== undefined ? [entry.term] : [])));
  const seen = new Set<string>();
  return ranked.flatMap(({ entry }) => {
    if (entry.kind === 'term' && entry.term !== undefined && metricTerms.has(entry.term)) return [];
    const key = `${foldText(entry.label).trim()}|${entry.path}|${JSON.stringify(entry.params ?? {})}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [entry];
  });
}
