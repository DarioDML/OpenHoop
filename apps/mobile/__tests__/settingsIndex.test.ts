import { translate } from '@/i18n';
import type { TFunction } from '@/i18n/useT';
import { SEARCH_ONLY, SETTINGS, searchSettings, type SettingSection } from '@/ui/settings/settingsIndex';

const CHECKLIST: ReadonlyArray<readonly [number, string]> = [
  [1, 'units'],
  [2, 'theme'],
  [3, 'language'],
  [4, 'notificationsAllow'],
  [5, 'notificationAmount'],
  [6, 'morningDigest'],
  [7, 'syncProblems'],
  [8, 'goalHits'],
  [9, 'coachCheckins'],
  [10, 'quietHours'],
  [11, 'quietHours'],
  [12, 'todayLayout'],
  [13, 'restoreLayout'],
  [14, 'dataSource'],
  [15, 'wearLocation'],
  [16, 'testHaptics'],
  [17, 'findBand'],
  [18, 'broadcastHeartRate'],
  [19, 'highRateMotion'],
  [20, 'syncNow'],
  [21, 'pairBand'],
  [22, 'unpairBand'],
  [23, 'readConfiguration'],
  [24, 'bandFlags'],
  [25, 'bandDeviceSettings'],
  [26, 'restoreConfiguration'],
  [27, 'shareConfiguration'],
  [28, 'localOnly'],
  [29, 'retention'],
  [30, 'importExport'],
  [31, 'networkCoach'],
  [32, 'networkMaps'],
  [33, 'networkLabs'],
  [34, 'networkStrava'],
  [35, 'wornSince'],
  [36, 'deleteAll'],
  [37, 'importForAccuracy'],
  [38, 'importForHistory'],
  [39, 'importFiles'],
  [40, 'exportData'],
  [41, 'calculation'],
  [42, 'calculationPreview'],
  [43, 'accuracyReport'],
  [44, 'donateData'],
  [45, 'stravaAutoShare'],
  [46, 'stravaAutoShare'],
  [47, 'healthConnectWrite'],
  [48, 'healthConnectRead'],
  [49, 'healthConnect'],
  [50, 'strava'],
  [51, 'support'],
  [52, 'rawSessions'],
  [53, 'rawStreams'],
  [54, 'selfTest'],
  [55, 'glossary'],
  [56, 'name'],
  [57, 'sex'],
  [58, 'goals'],
  [59, 'height'],
  [60, 'weight'],
  [61, 'stepsGoal'],
  [62, 'birthDate'],
  [63, 'maxHeartRate'],
  [64, 'restingHeartRate'],
  [65, 'heartRateZones'],
  [66, 'achievements'],
  [67, 'coachEnabled'],
  [68, 'coachSource'],
  [69, 'coachApiKey'],
  [70, 'coachModel'],
  [71, 'coachTone'],
  [72, 'coachCheckins'],
  [73, 'coachAccess'],
  [74, 'coachDeleteAll'],
  [75, 'coachMemory'],
  [76, 'coachCheckIn'],
  [77, 'coachHistory'],
  [78, 'officialAppMode'],
];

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
    expect(CHECKLIST.map(([row]) => row)).toEqual(Array.from({ length: 78 }, (_, i) => i + 1));
    const ids = new Set(SETTINGS.map((setting) => setting.id));
    const missing = CHECKLIST.filter(([, id]) => !ids.has(id));
    expect(missing).toEqual([]);
  });

  it('adds the new rows: location, official-app mode, Teams and Strava setup', () => {
    const byId = new Map(SETTINGS.map((setting) => [setting.id, setting]));
    expect(byId.get('locationPermission')?.section).toBe('privacy');
    expect(byId.get('officialAppMode')?.control).toBe('segmented');
    expect(byId.get('teams')?.chip).toBe('notBuilt');
    expect(byId.get('appleHealth')?.chip).toBe('notBuilt');
    expect(byId.get('strava')?.href).toBe('/settings/strava');
  });

  it('keeps ids unique and every section filled', () => {
    const ids = SETTINGS.map((setting) => setting.id);
    expect(new Set(ids).size).toBe(ids.length);
    const sections: SettingSection[] = ['general', 'notifications', 'today', 'profile', 'privacy', 'connections', 'accuracy', 'coach', 'about'];
    for (const section of sections) {
      expect(SETTINGS.filter((setting) => setting.section === section && !SEARCH_ONLY.has(setting.id)).length).toBeGreaterThan(0);
    }
  });

  it('finds the journal by search and sends it to Journal & impacts', () => {
    expect(searchSettings('journal', tEn).map((setting) => setting.id)).toContain('journal');
    expect(searchSettings('habits', tEn).map((setting) => setting.id)).toContain('journal');
    expect(searchSettings('dagboek', tNl).map((setting) => setting.id)).toContain('journal');
    expect(SETTINGS.find((setting) => setting.id === 'journal')).toMatchObject({ control: 'link', href: '/journal', sub: 'set.journal.sub' });
    expect(SEARCH_ONLY.has('journal')).toBe(true);
  });

  it('finds Strength by search and sends it to its home under Training', () => {
    const found = searchSettings('lifting', tEn).map((setting) => setting.id);
    expect(found).toContain('strength');
    const strength = SETTINGS.find((setting) => setting.id === 'strength');
    expect(strength).toMatchObject({ control: 'link', href: '/strength', sub: 'set.strength.sub' });
    expect(SEARCH_ONLY.has('strength')).toBe(true);
    expect(searchSettings('krachttraining', tNl).map((setting) => setting.id)).toContain('strength');
  });

  it('gives every link row a target', () => {
    expect(SETTINGS.filter((setting) => setting.control === 'link' && setting.href === undefined).map((setting) => setting.id)).toEqual([]);
  });

  it('sends band settings to the Band page instead of copying their controls', () => {
    for (const id of ['wearLocation', 'testHaptics', 'findBand', 'broadcastHeartRate', 'highRateMotion', 'syncNow', 'pairBand', 'unpairBand']) {
      expect(SETTINGS.find((setting) => setting.id === id)?.href).toBe('/band');
    }
  });

  it('sends configuration, raw data and self-test results straight to their Band pages', () => {
    const hrefOf = (id: string) => SETTINGS.find((setting) => setting.id === id)?.href;
    for (const id of ['readConfiguration', 'bandFlags', 'bandDeviceSettings', 'restoreConfiguration', 'shareConfiguration']) expect(hrefOf(id)).toBe('/band/configuration');
    for (const id of ['rawSessions', 'rawStreams']) expect(hrefOf(id)).toBe('/band/raw');
    expect(hrefOf('selfTest')).toBe('/band/diagnostics');
  });

  it('finds the Week review, home of the reports, in both languages', () => {
    expect(SETTINGS.find((setting) => setting.id === 'weekReview')?.href).toBe('/week?range=week');
    expect(SEARCH_ONLY.has('weekReview')).toBe(true);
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
