import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { SETTINGS, SETTING_SECTIONS, searchSettings, settingHref } from '@/ui/settings/settingsIndex';

import { SETTINGS_CHECKLIST } from './support/settingsChecklist';

const LABELS: ReadonlyArray<readonly [string, string]> = [
  ['Units', 'units'],
  ['Theme', 'theme'],
  ['Language', 'language'],
  ['Allow notifications', 'notificationsAllow'],
  ['How many notifications', 'notificationAmount'],
  ['Morning digest', 'morningDigest'],
  ['Sync problems', 'syncProblems'],
  ['Goal hits', 'goalHits'],
  ['Coach check-ins', 'coachCheckins'],
  ['Quiet from', 'quietHours'],
  ['Quiet until', 'quietHours'],
  ['Home layout', 'todayLayout'],
  ['Restore previous layout', 'restoreLayout'],
  ['Data source', 'dataSource'],
  ['Wear location', 'wearLocation'],
  ['Test haptics', 'testHaptics'],
  ['Find band', 'findBand'],
  ['Broadcast heart rate', 'broadcastHeartRate'],
  ['High-rate motion during workouts', 'highRateMotion'],
  ['Sync now', 'syncNow'],
  ['Pair a band', 'pairBand'],
  ['Unpair band', 'unpairBand'],
  ['Read configuration', 'readConfiguration'],
  ['band feature flags', 'bandFlags'],
  ['band device settings', 'bandDeviceSettings'],
  ['Put back every changed value', 'restoreConfiguration'],
  ['Share the configuration as JSON', 'shareConfiguration'],
  ['Local-only mode', 'localOnly'],
  ['Retention', 'retention'],
  ['Export CSV', 'importExport'],
  ['Network feature Coach', 'networkCoach'],
  ['Network feature Maps', 'networkMaps'],
  ['Read lab reports with Claude', 'networkLabs'],
  ['Network feature Strava', 'networkStrava'],
  ['You have worn the band since', 'wornSince'],
  ['Delete all data', 'deleteAll'],
  ['Use for Accuracy report', 'importForAccuracy'],
  ['History before OpenHoop', 'importForHistory'],
  ['Choose export files', 'importFiles'],
  ['Export data', 'exportData'],
  ['Calculation per metric', 'calculation'],
  ['Use this calculation', 'calculation'],
  ['Calculation preview', 'calculationPreview'],
  ["Show band maker's export", 'calculationPreview'],
  ['Share the accuracy report', 'accuracyReport'],
  ['Donate your data', 'donateData'],
  ['Strava auto-share', 'stravaAutoShare'],
  ['Share these types', 'stravaAutoShare'],
  ['Health Connect write', 'healthConnectWrite'],
  ['Health Connect read', 'healthConnectRead'],
  ['Sync after each band sync', 'healthConnect'],
  ['Manage access', 'healthConnect'],
  ['Client ID', 'strava'],
  ['Client Secret', 'strava'],
  ['Support', 'support'],
  ['Record raw session', 'rawSessions'],
  ['Record streams', 'rawStreams'],
  ['Start self-test', 'selfTest'],
  ['Terms search', 'glossary'],
  ['Name', 'name'],
  ['Sex', 'sex'],
  ['Goals', 'goals'],
  ['Height', 'height'],
  ['Weight', 'weight'],
  ['Daily steps goal', 'stepsGoal'],
  ['Birth date', 'birthDate'],
  ['Max HR', 'maxHeartRate'],
  ['Resting HR', 'restingHeartRate'],
  ['Heart-rate zones', 'heartRateZones'],
  ['Achievements', 'achievements'],
  ['Coach', 'coachEnabled'],
  ['Coach source', 'coachSource'],
  ['API key', 'coachApiKey'],
  ['Claude model', 'coachModel'],
  ['Tone', 'coachTone'],
  ['Proactivity', 'coachCheckins'],
  ['Data the coach can read', 'coachAccess'],
  ['Delete all coach data', 'coachDeleteAll'],
  ['Coach memory', 'coachMemory'],
  ['Show check-ins', 'coachCheckIn'],
  ['Conversations', 'coachHistory'],
  ['Location permission', 'locationPermission'],
  ['Official-app mode', 'officialAppMode'],
];

const tEn: TFunction = (key, params) => translate('en', key, params);
const tNl: TFunction = (key, params) => translate('nl', key, params);

describe('settings index', () => {
  it('covers every setting and action of checklist section 4', () => {
    expect(SETTINGS_CHECKLIST.map(([row]) => row)).toEqual(Array.from({ length: 79 }, (_, i) => i + 1));
    const ids = new Set(SETTINGS.map((setting) => setting.id));
    const missing = SETTINGS_CHECKLIST.filter(([, id]) => !ids.has(id));
    expect(missing).toEqual([]);
  });

  it('adds the new rows: location, official-app mode, Teams and Strava setup', () => {
    const byId = new Map(SETTINGS.map((setting) => [setting.id, setting]));
    expect(byId.get('locationPermission')?.section).toBe('privacy');
    expect(byId.get('officialAppMode')?.control).toBe('segmented');
    expect(byId.get('teams')?.chip).toBe('notBuilt');
    expect(byId.get('appleHealth')?.chip).toBeUndefined();
    expect(byId.get('strava')?.href).toBe('/settings/strava');
  });

  it('keeps ids unique and every section filled', () => {
    const ids = SETTINGS.map((setting) => setting.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const section of SETTING_SECTIONS) expect(SETTINGS.filter((setting) => setting.section === section).length).toBeGreaterThan(0);
  });

  it('finds the journal by search and sends it to Journal & impacts', () => {
    expect(searchSettings('journal', tEn).map((setting) => setting.id)).toContain('journal');
    expect(searchSettings('habits', tEn).map((setting) => setting.id)).toContain('journal');
    expect(searchSettings('dagboek', tNl).map((setting) => setting.id)).toContain('journal');
    expect(SETTINGS.find((setting) => setting.id === 'journal')).toMatchObject({ control: 'link', href: '/journal', sub: 'set.journal.sub' });
    expect(SETTINGS.find((setting) => setting.id === 'journal')?.section).toBe('progress');
  });

  it('finds Strength by search and sends it to its home under Training', () => {
    const found = searchSettings('lifting', tEn).map((setting) => setting.id);
    expect(found).toContain('strength');
    const strength = SETTINGS.find((setting) => setting.id === 'strength');
    expect(strength).toMatchObject({ control: 'link', href: '/strength', sub: 'set.strength.sub' });
    expect(strength?.section).toBe('progress');
    expect(searchSettings('krachttraining', tNl).map((setting) => setting.id)).toContain('strength');
  });

  it('finds phone buzzes by what they are for, in both languages', () => {
    for (const query of ['phone buzz', 'calls', 'vibrate', 'whatsapp']) expect(searchSettings(query, tEn).map((setting) => setting.id)).toContain('phoneBuzz');
    for (const query of ['oproepen', 'trillen', 'whatsapp']) expect(searchSettings(query, tNl).map((setting) => setting.id)).toContain('phoneBuzz');
    expect(SETTINGS.find((setting) => setting.id === 'phoneBuzz')).toMatchObject({ section: 'notifications', control: 'button' });
  });

  it('gives every link row a target, the Band page for band controls', () => {
    expect(SETTINGS.filter((setting) => setting.control === 'link' && setting.href === undefined && setting.section !== 'band').map((setting) => setting.id)).toEqual([]);
  });

  it('sends band settings to the Band page instead of copying their controls', () => {
    for (const id of ['wearLocation', 'testHaptics', 'findBand', 'broadcastHeartRate', 'highRateMotion', 'syncNow', 'pairBand', 'unpairBand']) {
      const setting = SETTINGS.find((candidate) => candidate.id === id);
      expect(setting === undefined ? null : settingHref(setting)).toBe('/band');
    }
  });

  it('sends configuration, raw data and self-test results straight to their Developer pages', () => {
    const hrefOf = (id: string) => SETTINGS.find((setting) => setting.id === id)?.href;
    for (const id of ['readConfiguration', 'bandFlags', 'bandDeviceSettings', 'restoreConfiguration', 'shareConfiguration']) expect(hrefOf(id)).toBe('/band/configuration');
    expect(hrefOf('rawStreams')).toEqual({ pathname: '/band/raw', params: { part: 'live' } });
    expect(hrefOf('rawSessions')).toEqual({ pathname: '/band/raw', params: { part: 'data' } });
    expect(hrefOf('selfTest')).toEqual({ pathname: '/band/diagnostics', params: { part: 'selftest' } });
  });

  it('finds the Week review, home of the reports, in both languages', () => {
    expect(SETTINGS.find((setting) => setting.id === 'weekReview')?.href).toBe('/week?range=week');
    expect(SETTINGS.find((setting) => setting.id === 'weekReview')?.section).toBe('progress');
    for (const query of ['reports', 'weekly report', 'monthly report', 'week review', 'plan']) expect(searchSettings(query, tEn).map((setting) => setting.id)).toContain('weekReview');
    for (const query of ['rapporten', 'weekrapport', 'maandrapport', 'weekterugblik', 'weekplan']) expect(searchSettings(query, tNl).map((setting) => setting.id)).toContain('weekReview');
  });

  it('finds Units and nothing else for "units"', () => {
    expect(searchSettings('units', tEn).map((setting) => setting.id)).toEqual(['units']);
    expect(searchSettings('  UNITS ', tEn).map((setting) => setting.id)).toEqual(['units']);
  });

  it('matches nothing for a query of only punctuation', () => {
    for (const query of ['-', '?', ' - ! ']) expect(searchSettings(query, tEn)).toEqual([]);
  });

  it('ignores filler words next to a real word, in both languages', () => {
    expect(searchSettings('the units', tEn).map((setting) => setting.id)).toEqual(['units']);
    expect(searchSettings('de eenheden', tNl).map((setting) => setting.id)).toEqual(['units']);
    expect(searchSettings('the', tEn).length).toBeLessThan(SETTINGS.length);
  });

  it('searches in the current language, by sub-label and keywords too', () => {
    expect(searchSettings('eenheden', tNl).map((setting) => setting.id)).toEqual(['units']);
    expect(searchSettings('eenheden', tEn)).toEqual([]);
    expect(searchSettings('fahrenheit', tEn).map((setting) => setting.id)).toContain('units');
    expect(searchSettings('find band', tEn).map((setting) => setting.id)).toContain('findBand');
  });

  it('finds the row of every English label in checklist section 4', () => {
    const misses = LABELS.filter(([label, id]) => !searchSettings(label, tEn).some((setting) => setting.id === id));
    expect(misses).toEqual([]);
  });

  it('finds quiet hours by from and until, and Strava sharing by types', () => {
    for (const query of ['quiet from', 'quiet until', 'quiet start', 'quiet end']) expect(searchSettings(query, tEn).map((setting) => setting.id)).toContain('quietHours');
    for (const query of ['stil vanaf', 'stil tot', 'stil begin', 'stil einde']) expect(searchSettings(query, tNl).map((setting) => setting.id)).toContain('quietHours');
    expect(searchSettings('strava types', tEn).map((setting) => setting.id)).toContain('stravaAutoShare');
    expect(searchSettings('strava pills', tEn).map((setting) => setting.id)).toContain('stravaAutoShare');
    expect(searchSettings('strava soorten', tNl).map((setting) => setting.id)).toContain('stravaAutoShare');
  });

  it('ignores accents, so "officiele" finds the Officiële app row', () => {
    expect(searchSettings('officiele', tNl).map((setting) => setting.id)).toContain('officialAppMode');
    expect(searchSettings('officiele app', tNl).map((setting) => setting.id)).toContain('officialAppMode');
  });

  it('returns every setting for an empty query and nothing for gibberish', () => {
    expect(searchSettings('', tEn)).toHaveLength(SETTINGS.length);
    expect(searchSettings('zzqx', tEn)).toEqual([]);
  });
});
