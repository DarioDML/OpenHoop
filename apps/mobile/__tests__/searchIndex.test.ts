import { existsSync, readdirSync } from 'fs';
import { join } from 'path';

import { buildSearchIndex, entryHref, hasSearchWords, search, type SearchEntry } from '@/data/searchIndex';
import { CATALOGUE } from '@/data/healthDerived';
import { SETTINGS, searchSettings } from '@/ui/settings/settingsIndex';
import { TERM_IDS, termName } from '@/data/terms';
import { translate } from '@/i18n';
import * as platform from '@/lib/platform';
import type { TFunction } from '@/i18n/useT';
import type { Language } from '@/data/types';

const APP_DIR = join(__dirname, '..', 'src', 'app');

function tFor(language: Language): TFunction {
  return (key, params) => translate(language, key, params);
}

function indexFor(language: Language): SearchEntry[] {
  return buildSearchIndex({ t: tFor(language), language });
}

function paths(results: readonly SearchEntry[]): string[] {
  return results.map((entry) => entry.path);
}

function routeExists(path: string): boolean {
  const vital = /^\/health\/vital\/[a-z-]+$/.test(path);
  if (vital) return existsSync(join(APP_DIR, 'health', 'vital', '[vital].tsx'));
  const tabs = ['/sleep', '/training', '/health'];
  if (tabs.includes(path)) return existsSync(join(APP_DIR, '(tabs)', `${path.slice(1)}.tsx`));
  if (path === '/') return existsSync(join(APP_DIR, '(tabs)', 'index.tsx'));
  const rel = path.slice(1);
  if (existsSync(join(APP_DIR, `${rel}.tsx`)) || existsSync(join(APP_DIR, rel, 'index.tsx'))) return true;
  const parent = join(APP_DIR, rel, '..');
  return existsSync(parent) && readdirSync(parent).some((name) => /^\[\w+\]\.tsx$/.test(name));
}

describe('search index', () => {
  const en = indexFor('en');
  const nl = indexFor('nl');

  it.each([
    ['en', 'blood oxygen'],
    ['en', 'SpO2'],
    ['en', 'spo₂'],
    ['nl', 'zuurstof'],
    ['nl', 'SpO2'],
    ['nl', 'blood oxygen'],
  ] as const)('%s "%s" finds the blood oxygen page first', (language, query) => {
    const results = search(language === 'en' ? en : nl, query);
    expect(results[0]?.path).toBe('/health/vital/blood-oxygen');
    expect(results[0]?.label).toBe(termName('spo2', tFor(language)));
  });

  it('"units" finds the units setting', () => {
    const results = search(en, 'units');
    const setting = results.find((entry) => entry.kind === 'setting');
    expect(setting?.label).toBe(translate('en', 'set.units'));
    expect(setting?.id).toBe('setting-units');
  });

  it('"eenheden" finds the units setting in Dutch', () => {
    expect(search(nl, 'eenheden').some((entry) => entry.id === 'setting-units')).toBe(true);
  });

  it('indexes every setting and every glossary term', () => {
    for (const setting of SETTINGS.filter(({ androidOnly }) => androidOnly !== true)) expect(en.some((entry) => entry.id === `setting-${setting.id}`)).toBe(true);
    for (const id of TERM_IDS) expect(en.some((entry) => entry.id === `term-${id}`)).toBe(true);
  });

  it('names every metric through its term', () => {
    for (const entry of en) {
      if (entry.term === undefined || entry.kind === 'setting') continue;
      expect(entry.label).toBe(termName(entry.term, tFor('en')));
    }
    for (const entry of nl) {
      if (entry.term === undefined || entry.kind === 'setting') continue;
      expect(entry.label).toBe(termName(entry.term, tFor('nl')));
    }
  });

  it('points every entry at a route that exists', () => {
    for (const entry of en) expect([entry.id, routeExists(entry.path)]).toEqual([entry.id, true]);
  });

  it('gives every entry a unique id', () => {
    expect(new Set(en.map((entry) => entry.id)).size).toBe(en.length);
  });

  it('returns nothing for an empty query and for nonsense', () => {
    expect(search(en, '')).toEqual([]);
    expect(search(en, '   ')).toEqual([]);
    expect(search(en, 'xqzvw')).toEqual([]);
  });

  it('folds accents and ignores filler words', () => {
    expect(search(nl, 'paraatheid')[0]?.path).toBe('/readiness');
    expect(search(en, 'the heart rate variability')[0]?.path).toBe('/health/vital/hrv');
    expect(search(nl, 'Huidtemperatúúr')[0]?.path).toBe('/health/vital/skin-temperature');
  });

  it('puts a metric before its glossary entry and drops the duplicate', () => {
    const results = search(en, 'resting heart rate');
    expect(results[0]?.path).toBe('/health/vital/resting-heart-rate');
    expect(results.some((entry) => entry.id === 'term-restingHr')).toBe(false);
  });

  it('keeps a glossary entry when only its description matches', () => {
    const results = search(en, 'artefacts');
    expect(results.map((entry) => entry.id)).toContain('term-beatQuality');
    expect(results.find((entry) => entry.id === 'term-beatQuality')?.href).toEqual({ pathname: '/settings/terms', params: { q: termName('beatQuality', tFor('en')) } });
  });

  it('keeps the viewed day on pages that take one', () => {
    const vital = search(en, 'blood oxygen')[0];
    expect(vital?.takesDay).toBe(true);
    if (vital === undefined) return;
    expect(entryHref(vital, '2026-11-20')).toBe('/health/vital/blood-oxygen?day=2026-11-20');
    expect(entryHref(vital, null)).toBe(vital.href);
    const consistency = en.find((entry) => entry.id === 'metric-consistency');
    expect(consistency === undefined ? null : entryHref(consistency, '2026-11-20')).toEqual({ pathname: '/sleep', params: { range: 'week', day: '2026-11-20' } });
  });

  it('does not add a day to pages that do not take one', () => {
    const band = en.find((entry) => entry.id === 'page-bandRaw');
    expect(band?.takesDay).toBe(false);
    if (band === undefined) return;
    expect(entryHref(band, '2026-11-20')).toBe(band.href);
  });

  it('keeps the page of every setting that has one', () => {
    for (const setting of SETTINGS) {
      if (setting.href === undefined || setting.androidOnly === true) continue;
      expect([setting.id, en.find((entry) => entry.id === `setting-${setting.id}`)?.href]).toEqual([setting.id, setting.href]);
    }
  });

  it('gives every metric list row exactly one entry', () => {
    for (const item of CATALOGUE) expect([item.id, en.filter((entry) => entry.catalogueId === item.id).length]).toEqual([item.id, 1]);
  });

  it('finds the week review with its goals and both reports', () => {
    expect(search(en, 'week review')[0]?.href).toEqual({ pathname: '/week', params: { range: 'week' } });
    expect(search(en, 'goals').map((entry) => entry.path)).toContain('/week');
    expect(search(nl, 'maandrapport')[0]?.href).toEqual({ pathname: '/week', params: { range: 'month' } });
    expect(search(nl, 'weekterugblik')[0]?.path).toBe('/week');
  });

  it('opens night-only and day-only values on Day, whatever range was last used', () => {
    for (const term of ['inBed', 'hoursVsNeed', 'sleepStress', 'hrDip', 'eveningHr', 'sleepingHr', 'latency', 'disturbances', 'sleepRegularity', 'offNight', 'zones', 'loadTrend', 'workoutTrigger']) {
      expect([term, en.find((entry) => entry.id === `metric-${term}`)?.params]).toEqual([term, { range: 'day' }]);
    }
  });

  it('opens the Load inputs on Load target, where they are shown', () => {
    for (const term of ['loadDose', 'loadMaxHr', 'validMinutes']) expect(en.find((entry) => entry.id === `metric-${term}`)?.path).toBe('/training/target');
  });

  it('opens the impacts tab of the journal', () => {
    expect(search(en, 'impacts')[0]?.href).toEqual({ pathname: '/journal', params: { tab: 'impacts' } });
    expect(search(nl, 'invloeden')[0]?.href).toEqual({ pathname: '/journal', params: { tab: 'impacts' } });
  });

  it('ranks an exact name first even when it holds a filler word', () => {
    expect(search(en, 'time in bed')[0]?.id).toBe('metric-inBed');
  });

  it('never sends a day to Today', () => {
    expect(en.find((entry) => entry.id === 'page-today')?.takesDay).toBe(false);
  });

  it('opens every setting without a page on a You search that finds it', () => {
    for (const language of ['en', 'nl'] as const) {
      const t = tFor(language);
      for (const setting of SETTINGS) {
        if (setting.href !== undefined) continue;
        expect([setting.id, searchSettings(t(setting.label), t).some((found) => found.id === setting.id)]).toEqual([setting.id, true]);
      }
    }
  });

  it('opens a setting without its own page on the page of its section, and says where that is', () => {
    const units = en.find((entry) => entry.id === 'setting-units');
    expect(units?.href).toBe('/you/display');
    expect(units?.sub).toBe(translate('en', 'set.section.display'));
    expect(en.find((entry) => entry.id === 'setting-localOnly')?.sub).toBe('Privacy');
    expect(en.find((entry) => entry.id === 'setting-syncNow')?.sub).toBe('Band');
    const glossary = en.find((entry) => entry.id === 'setting-glossary');
    expect(glossary?.href).toBe('/settings/terms');
  });

  const CHECKLIST: readonly (readonly [number, string, string])[] = [
    [1, 'readiness', '/readiness'],
    [2, 'sleep score', '/sleep'],
    [3, 'load', '/training'],
    [4, 'what counts', '/readiness'],
    [5, 'unusual night', '/readiness'],
    [6, 'hrv 7-day average', '/health/vital/hrv'],
    [7, 'behaviour impacts', '/journal'],
    [8, 'load the day before', '/journal'],
    [9, 'morning brief', '/brief'],
    [10, 'evening review', '/brief'],
    [11, 'time asleep', '/sleep'],
    [12, 'time in bed', '/sleep'],
    [13, 'wake time', '/sleep'],
    [14, 'sleep stages', '/sleep'],
    [15, 'restorative sleep', '/sleep'],
    [16, 'sleep efficiency', '/sleep'],
    [17, 'latency', '/sleep'],
    [18, 'disturbances', '/sleep'],
    [19, 'contributors', '/sleep'],
    [20, 'sleep need', '/sleep/need'],
    [21, 'sleep debt', '/sleep/need'],
    [22, 'sleep bank', '/sleep/need'],
    [23, 'consistency', '/sleep'],
    [24, 'regularity', '/sleep'],
    [25, 'heart rate through the night', '/sleep'],
    [26, 'heart-rate dip', '/sleep'],
    [27, 'naps', '/sleep'],
    [28, 'your night', '/sleep'],
    [29, 'planned bedtime', '/sleep/tonight'],
    [30, 'alarm', '/sleep/tonight'],
    [31, 'wind-down', '/sleep/tonight'],
    [32, 'jet lag', '/sleep/tonight'],
    [33, 'edit sleep', '/sleep/edit'],
    [34, 'hrv', '/health/vital/hrv'],
    [35, 'beats set aside', '/health/vital/hrv'],
    [36, 'resting heart rate', '/health/vital/resting-heart-rate'],
    [37, 'respiratory rate', '/health/vital/respiratory-rate'],
    [38, 'blood oxygen', '/health/vital/blood-oxygen'],
    [39, 'skin temperature', '/health/vital/skin-temperature'],
    [40, 'skin temperature change', '/health/vital/skin-temperature'],
    [41, 'vitals within your range', '/health'],
    [42, 'heart rate', '/health/heart-rate'],
    [43, 'live heart rate', '/health/heart-rate'],
    [44, 'ecg', '/health/ecg'],
    [45, 'blood pressure', '/health/blood-pressure'],
    [46, 'rhythm alerts', '/health/irregular-rhythm'],
    [47, 'stress', '/health/stress'],
    [48, 'breathing', '/health/breathing'],
    [49, 'load target', '/training/target'],
    [50, 'load trend', '/training'],
    [51, 'heart-rate zones', '/training'],
    [52, 'activities', '/training'],
    [53, 'workout', '/training'],
    [54, 'route map', '/training'],
    [55, 'heart-rate recovery', '/training/recovery'],
    [56, 'steps', '/training/steps'],
    [57, 'brisk minutes', '/training/steps'],
    [58, 'calories', '/training/calories'],
    [59, 'active minutes', '/training'],
    [60, 'time worn', '/band'],
    [61, 'wear streak', '/you'],
    [62, 'weekly plan', '/week'],
    [63, 'weekly report', '/week'],
    [64, 'monthly report', '/week'],
    [65, 'strength', '/strength'],
    [66, 'volume', '/strength'],
    [67, 'sets reps', '/strength'],
    [68, 'rpe', '/strength'],
    [69, 'personal records', '/strength'],
    [70, 'tempo', '/strength'],
    [71, 'strength heart rate', '/strength'],
    [72, 'saved workouts', '/strength'],
    [73, 'vo2 max', '/health/vo2max'],
    [74, 'body age', '/health/body-age'],
    [75, 'pace of aging', '/health/body-age'],
    [76, 'healthspan', '/health/body-age'],
    [77, 'weight', '/health/body-composition'],
    [78, 'body fat', '/health/body-composition'],
    [79, 'height', '/you/edit'],
    [80, 'lab markers', '/health/labs'],
    [81, 'biomarker', '/health/labs'],
    [82, 'add lab results', '/health/labs'],
    [83, 'cycle', '/health/cycle'],
    [84, 'symptoms', '/health/symptoms'],
    [85, 'pregnancy', '/health/pregnancy'],
    [86, 'journal', '/journal'],
    [87, 'notes', '/journal'],
    [88, 'battery', '/band'],
    [89, 'charging', '/band'],
    [90, 'battery health', '/band'],
    [91, 'connection', '/band'],
    [92, 'last sync', '/band'],
    [93, 'firmware', '/band'],
    [94, 'on wrist', '/band'],
    [95, 'restarts', '/band/diagnostics'],
    [96, 'history lock', '/band'],
    [97, 'signal strength', '/band'],
    [98, 'battery pack', '/band/battery-pack'],
    [99, 'band configuration', '/band/configuration'],
    [100, 'wear location', '/band'],
    [101, 'find band', '/band'],
    [102, 'ppg', '/band/raw'],
    [103, 'accelerometer', '/band/raw'],
    [104, 'packet log', '/band/raw'],
    [105, 'algorithm versions', '/band/diagnostics'],
    [106, 'self-test', '/band/diagnostics'],
    [107, 'system states', '/band/diagnostics'],
    [108, 'phone storage', '/you/data'],
    [109, 'accuracy', '/you/accuracy'],
    [110, 'calculation method', '/you/accuracy'],
    [111, 'imported official data', '/you/data'],
    [112, 'data levels', '/you/accuracy'],
    [113, 'donate', '/settings/donate-data'],
    [114, 'badges', '/you/achievements'],
    [115, 'lifetime totals', '/you'],
    [116, 'notifications inbox', '/notifications'],
    [117, 'widgets', '/home/widgets'],
    [118, 'health connect', '/you/connections'],
    [119, 'local-only', '/you/privacy'],
    [120, 'coach', '/coach'],
  ];

  it('covers all 120 checklist data points', () => {
    expect(CHECKLIST.map(([row]) => row)).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
  });

  it.each(CHECKLIST)('checklist row %i: "%s" opens %s', (_row, query, path) => {
    expect(paths(search(en, query))).toContain(path);
  });

  it.each([
    [1, 'paraatheid', '/readiness'],
    [2, 'slaapscore', '/sleep'],
    [3, 'belasting', '/training'],
    [4, 'wat telt', '/readiness'],
    [5, 'ongewone nacht', '/readiness'],
    [7, 'invloeden', '/journal'],
    [9, 'ochtendoverzicht', '/brief'],
    [10, 'avondoverzicht', '/brief'],
    [14, 'slaapfasen', '/sleep'],
    [20, 'slaapbehoefte', '/sleep/need'],
    [21, 'slaapschuld', '/sleep/need'],
    [27, 'dutjes', '/sleep'],
    [30, 'wekker', '/sleep/tonight'],
    [32, 'jetlag', '/sleep/tonight'],
    [33, 'slaap bewerken', '/sleep/edit'],
    [34, 'hartslagvariabiliteit', '/health/vital/hrv'],
    [36, 'rusthartslag', '/health/vital/resting-heart-rate'],
    [37, 'ademhaling', '/health/vital/respiratory-rate'],
    [38, 'zuurstof', '/health/vital/blood-oxygen'],
    [39, 'huidtemperatuur', '/health/vital/skin-temperature'],
    [42, 'hartslag', '/health/heart-rate'],
    [44, 'ecg', '/health/ecg'],
    [45, 'bloeddruk', '/health/blood-pressure'],
    [46, 'ritmemeldingen', '/health/irregular-rhythm'],
    [47, 'stress', '/health/stress'],
    [49, 'belastingsdoel', '/training/target'],
    [51, 'hartslagzones', '/training'],
    [52, 'activiteiten', '/training'],
    [55, 'hartslagherstel', '/training/recovery'],
    [56, 'stappen', '/training/steps'],
    [58, 'calorieen', '/training/calories'],
    [62, 'weekplan', '/week'],
    [64, 'maandrapport', '/week'],
    [65, 'kracht', '/strength'],
    [73, 'vo2', '/health/vo2max'],
    [74, 'lichaamsleeftijd', '/health/body-age'],
    [77, 'gewicht', '/health/body-composition'],
    [79, 'lengte', '/you/edit'],
    [80, 'labowaarden', '/health/labs'],
    [83, 'cyclus', '/health/cycle'],
    [84, 'symptomen', '/health/symptoms'],
    [85, 'zwangerschap', '/health/pregnancy'],
    [86, 'dagboek', '/journal'],
    [88, 'batterij', '/band'],
    [92, 'laatste synchronisatie', '/band'],
    [95, 'herstarts', '/band/diagnostics'],
    [98, 'batterijpack', '/band/battery-pack'],
    [99, 'bandconfiguratie', '/band/configuration'],
    [102, 'optische', '/band/raw'],
    [108, 'opslag', '/you/data'],
    [109, 'nauwkeurigheid', '/you/accuracy'],
    [113, 'doneren', '/settings/donate-data'],
    [114, 'prestaties', '/you/achievements'],
    [116, 'meldingen', '/notifications'],
    [117, 'widgets', '/home/widgets'],
    [119, 'lokaal', '/you/privacy'],
    [120, 'coach', '/coach'],
  ] as const)('Dutch, checklist row %i: "%s" opens %s', (_row, query, path) => {
    expect(paths(search(nl, query))).toContain(path);
  });

  it('puts the page within the first five results for every checklist row', () => {
    const low = CHECKLIST.filter(([, query, path]) => !paths(search(en, query)).slice(0, 5).includes(path)).map(([row, query]) => `${row} ${query}`);
    expect(low).toEqual([]);
  });

  it.each([
    ['en', 'VO2max', '/health/vo2max'],
    ['en', 'vo₂max', '/health/vo2max'],
    ['nl', 'VO2max', '/health/vo2max'],
    ['nl', 'vo₂max', '/health/vo2max'],
    ['en', 'bloodoxygen', '/health/vital/blood-oxygen'],
    ['en', 'sleepdebt', '/sleep/need'],
    ['en', 'sleepde', '/sleep/need'],
    ['nl', 'lichaamsleeftijd', '/health/body-age'],
    ['nl', 'bloeddruk', '/health/blood-pressure'],
    ['nl', 'bodyage', '/health/body-age'],
  ] as const)('%s one-word "%s" opens %s first', (language, query, path) => {
    expect(search(language === 'en' ? en : nl, query)[0]?.path).toBe(path);
  });

  it('matches a one-word form only from the start of a word', () => {
    const entry = buildSearchIndex({ t: tFor('en'), language: 'en' }).filter((item) => item.id === 'metric-sleepDebt');
    expect(search(entry, 'sleepdebt')).toHaveLength(1);
    expect(search(entry, 'leepdebt')).toEqual([]);
  });

  it.each([
    ['en', 'active calories', '/training/calories'],
    ['en', 'resting calories', '/training/calories'],
    ['en', 'calorie split', '/training/calories'],
    ['en', 'recent events', '/band'],
    ['en', 'band events', '/band'],
    ['en', 'movement', '/health/heart-rate'],
    ['en', 'motion', '/health/heart-rate'],
    ['en', 'hrv night curve', '/health/vital/hrv'],
    ['en', 'hrv through the night', '/health/vital/hrv'],
    ['en', 'hrv curve', '/health/vital/hrv'],
    ['en', 'skin temperature night curve', '/health/vital/skin-temperature'],
    ['en', 'skin temperature through the night', '/health/vital/skin-temperature'],
    ['en', 'blood oxygen night curve', '/health/vital/blood-oxygen'],
    ['en', 'blood oxygen through the night', '/health/vital/blood-oxygen'],
    ['en', 'gravity', '/band/raw'],
    ['en', 'undecodable', '/band/diagnostics'],
    ['en', 'raw', '/band/raw'],
    ['en', 'one rep max', '/strength'],
    ['en', '1 rep max', '/strength'],
    ['en', 'strength today', '/strength'],
    ['nl', 'actieve calorieën', '/training/calories'],
    ['nl', 'calorieën in rust', '/training/calories'],
    ['nl', 'calorieverdeling', '/training/calories'],
    ['nl', 'recente gebeurtenissen', '/band'],
    ['nl', 'bandgebeurtenissen', '/band'],
    ['nl', 'beweging', '/health/heart-rate'],
    ['nl', 'hrv nachtcurve', '/health/vital/hrv'],
    ['nl', 'hrv door de nacht', '/health/vital/hrv'],
    ['nl', 'huidtemperatuur nachtcurve', '/health/vital/skin-temperature'],
    ['nl', 'huidtemperatuur door de nacht', '/health/vital/skin-temperature'],
    ['nl', 'bloedzuurstof curve', '/health/vital/blood-oxygen'],
    ['nl', 'bloedzuurstof door de nacht', '/health/vital/blood-oxygen'],
    ['nl', 'zwaartekracht', '/band/raw'],
    ['nl', 'onleesbare frames', '/band/diagnostics'],
    ['nl', 'één herhaling maximum', '/strength'],
    ['nl', '1 rep max', '/strength'],
    ['nl', 'kracht vandaag', '/strength'],
    ['nl', 'verandering', '/health/vital/skin-temperature'],
    ['nl', 'verschil', '/health/vital/skin-temperature'],
    ['nl', 'temperatuurverandering', '/health/vital/skin-temperature'],
    ['nl', 'weekoverzicht', '/week'],
    ['nl', 'belastingdoel', '/training/target'],
  ] as const)('%s "%s" opens %s', (language, query, path) => {
    expect(paths(search(language === 'en' ? en : nl, query)).slice(0, 3)).toContain(path);
  });

  it('lists Raw data before Diagnostics for raw', () => {
    for (const [index, query] of [[en, 'raw'], [nl, 'ruwe']] as const) {
      const found = paths(search(index, query));
      expect(found[0]).toBe('/band/raw');
      expect(found).toContain('/band/diagnostics');
    }
  });

  it('ranks the page that holds the typed phrase above entries that only hold its words', () => {
    const ids = search(en, 'your night').map((entry) => entry.id);
    expect(ids).toContain('metric-hrv');
    expect(ids.indexOf('page-sleep')).toBeLessThan(ids.indexOf('metric-hrv'));
  });

  it.each([
    ['en', 'latency', 'metric-latency'],
    ['en', 'disturbances', 'metric-disturbances'],
    ['en', 'restorative', 'metric-restorative'],
    ['nl', 'onderbrekingen', 'metric-disturbances'],
    ['nl', 'herstellend', 'metric-restorative'],
    ['en', 'time to fall asleep', 'metric-latency'],
    ['en', 'times awake', 'metric-disturbances'],
    ['nl', 'keren wakker', 'metric-disturbances'],
  ] as const)('still finds the sleep values under their old and new names (%s "%s")', (language, query, id) => {
    expect(search(language === 'en' ? en : nl, query).slice(0, 3).map((entry) => entry.id)).toContain(id);
  });

  it('finds quiet hours under its other Dutch name', () => {
    expect(search(nl, 'rustige uren')[0]?.id).toBe('setting-quietHours');
  });

  it('never repeats a label as its own sub-label', () => {
    for (const entry of en) expect(entry.sub === undefined || entry.sub !== entry.label).toBe(true);
  });

  it('ranks Body above Strength for weight', () => {
    const ids = search(en, 'weight').map((entry) => entry.id);
    expect(ids).toContain('page-bodyComposition');
    expect(ids).not.toContain('page-strength');
  });

  it.each([
    ['en', 'what is hrv', 'metric-hrv'],
    ['en', 'how is my hrv', 'metric-hrv'],
    ['en', 'how much did i sleep', 'page-sleep'],
    ['en', 'how many steps', 'metric-steps'],
    ['en', 'show me my hrv', 'metric-hrv'],
    ['en', 'do i need more sleep', 'metric-sleepNeed'],
    ['nl', 'toon mijn hartslag', 'metric-heartRate'],
    ['nl', 'wat is hrv', 'metric-hrv'],
    ['nl', 'hoe is mijn rusthartslag', 'metric-restingHr'],
    ['nl', 'hoeveel slaap', 'page-sleep'],
  ] as const)('%s "%s" finds %s first', (language, query, id) => {
    expect(search(language === 'en' ? en : nl, query)[0]?.id).toBe(id);
  });

  it('puts full matches before partial ones and keeps partial ones on the rarest word', () => {
    const ids = search(en, 'battery health').map((entry) => entry.id);
    expect(ids[0]).toBe('page-band');
    expect(ids).toContain('page-batteryPack');
    const isBattery = (id: string): boolean => {
      const entry = en.find((item) => item.id === id);
      return /batter/.test([entry?.label, ...(entry?.keywords ?? [])].join(' ').toLowerCase());
    };
    const firstOther = ids.findIndex((id) => !isBattery(id));
    if (firstOther !== -1) expect(ids.slice(firstOther).every((id) => !isBattery(id))).toBe(true);
  });

  it('ranks an entry by how many of the words it matches', () => {
    const entries = en.filter((entry) => entry.id === 'metric-sleepDebt' || entry.id === 'metric-sleepBank' || entry.id === 'metric-steps');
    expect(search(entries, 'xqzvw sleep debt').map((entry) => entry.id)[0]).toBe('metric-sleepDebt');
    expect(search(entries, 'xqzvw sleep debt').map((entry) => entry.id)).not.toContain('metric-steps');
  });

  it('needs a matched word of three letters or more for a partial match', () => {
    expect(search(en, 'xqzvw hr')).toEqual([]);
    expect(search(en, 'xqzvw hrv')[0]?.id).toBe('metric-hrv');
  });

  it.each(['a', 'de', 'the', 'het', 'what is', 's', '?'])('finds nothing and has nothing to search for "%s"', (query) => {
    for (const index of [en, nl]) expect(search(index, query)).toEqual([]);
    expect(hasSearchWords(query)).toBe(false);
  });

  it('has something to search for once a real word is typed', () => {
    expect(hasSearchWords('the hrv')).toBe(true);
    expect(hasSearchWords('xqzvw')).toBe(true);
  });

  it('opens day-only values with the exact link', () => {
    const href = (id: string): unknown => en.find((entry) => entry.id === id)?.href;
    expect(href('metric-stages')).toEqual({ pathname: '/sleep', params: { range: 'day' } });
    expect(href('metric-calories')).toEqual({ pathname: '/training/calories', params: { range: 'day' } });
    expect(href('metric-zones')).toEqual({ pathname: '/training', params: { range: 'day' } });
    expect(search(en, 'strength today')[0]?.href).toBe('/strength');
  });

  it('folds the text of an entry when the index is built, not on each search', () => {
    const index = buildSearchIndex({ t: tFor('en'), language: 'en' });
    const spy = jest.spyOn(String.prototype, 'normalize');
    search(index, 'blood oxygen');
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    expect(calls).toBeLessThanOrEqual(3);
  });

  it('opens About, Support and the other new pages, and finds a renamed setting by its old name', () => {
    expect(search(en, 'about openhoop')[0]?.href).toBe('/help/about');
    expect(paths(search(en, 'support the project'))).toContain('/help/support');
    expect(paths(search(nl, 'steun het project'))).toContain('/help/support');
    expect(paths(search(en, 'backup'))).toContain('/you/backup');
    expect(paths(search(en, 'band readings'))).toContain('/band/readings');
    for (const [language, index] of [['en', en], ['nl', nl]] as const) {
      const old = translate(language, 'set.glossary');
      const found = search(index, old).find((entry) => entry.id === 'setting-glossary');
      expect(found?.label).toBe(translate(language, 'youHelp.words'));
      expect(search(index, translate(language, 'set.calculation')).some((entry) => entry.id === 'setting-calculation')).toBe(true);
    }
  });

  it('finds the add-ons by any common word on Android, and never on an iPhone', () => {
    const isIos = jest.spyOn(platform, 'isIos').mockReturnValue(false);
    const android = { en: indexFor('en'), nl: indexFor('nl') };
    isIos.mockReturnValue(true);
    const iphone = indexFor('en');
    isIos.mockRestore();
    for (const word of ['add-ons', 'plugin', 'uninstall']) {
      expect(paths(search(android.en, word))).toContain('/you/add-ons');
      expect(paths(search(iphone, word))).not.toContain('/you/add-ons');
    }
    expect(paths(search(android.nl, 'plug-in'))).toContain('/you/add-ons');
  });

  it('keeps the viewed day on a setting that lives on a page that takes one', () => {
    const sync = en.find((entry) => entry.id === 'setting-syncNow');
    expect(sync === undefined ? null : entryHref(sync, '2026-11-20')).toEqual({ pathname: '/band', params: { day: '2026-11-20' } });
  });
});
