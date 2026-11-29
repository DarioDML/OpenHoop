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

  it('gives every link row a target', () => {
    expect(SETTINGS.filter((setting) => setting.control === 'link' && setting.href === undefined).map((setting) => setting.id)).toEqual([]);
  });

  it('sends band settings to the Band page instead of copying their controls', () => {
    for (const id of ['wearLocation', 'testHaptics', 'findBand', 'broadcastHeartRate', 'highRateMotion', 'syncNow', 'pairBand', 'unpairBand']) {
      expect(SETTINGS.find((setting) => setting.id === id)?.href).toBe('/band');
    }
  });

  it('finds Units and nothing else for "units"', () => {
    expect(searchSettings('units', tEn).map((setting) => setting.id)).toEqual(['units']);
    expect(searchSettings('  UNITS ', tEn).map((setting) => setting.id)).toEqual(['units']);
  });

  it('searches in the current language, by sub-label and keywords too', () => {
    expect(searchSettings('eenheden', tNl).map((setting) => setting.id)).toEqual(['units']);
    expect(searchSettings('eenheden', tEn)).toEqual([]);
    expect(searchSettings('fahrenheit', tEn).map((setting) => setting.id)).toContain('units');
    expect(searchSettings('find band', tEn).map((setting) => setting.id)).toContain('findBand');
  });

  it('returns every setting for an empty query and nothing for gibberish', () => {
    expect(searchSettings('', tEn)).toHaveLength(SETTINGS.length);
    expect(searchSettings('zzqx', tEn)).toEqual([]);
  });
});
