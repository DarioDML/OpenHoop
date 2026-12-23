import type { Href } from 'expo-router';

import type { TranslationKey } from '@/i18n';
import type { TFunction } from '@/i18n/useT';

export type SettingSection = 'profile' | 'progress' | 'band' | 'display' | 'notifications' | 'connections' | 'addons' | 'coach' | 'privacy' | 'backup' | 'help' | 'developer';

export interface SettingDescriptor {
  id: string;
  section: SettingSection;
  label: TranslationKey;
  sub?: TranslationKey;
  keywords: readonly TranslationKey[];
  control: 'toggle' | 'segmented' | 'link' | 'button' | 'value';
  href?: Href;
  chip?: 'notBuilt' | 'notAvailable';
  androidOnly?: true;
}

export const SETTING_SECTIONS: readonly SettingSection[] = ['profile', 'progress', 'band', 'display', 'notifications', 'connections', 'addons', 'coach', 'privacy', 'backup', 'help', 'developer'];

export const SECTION_TITLE: Readonly<Record<SettingSection, TranslationKey>> = {
  profile: 'set.section.profile',
  progress: 'set.section.progress',
  band: 'set.section.band',
  display: 'set.section.display',
  notifications: 'set.section.notifications',
  connections: 'set.section.connections',
  addons: 'set.section.addons',
  coach: 'set.section.coach',
  privacy: 'set.section.privacy',
  backup: 'set.section.backup',
  help: 'set.section.help',
  developer: 'set.section.developer',
};

export const SECTION_PAGE: Readonly<Record<SettingSection, Href>> = {
  profile: '/you/edit',
  progress: '/you/progress',
  band: '/band',
  display: '/you/display',
  notifications: '/you/notifications',
  connections: '/you/connections',
  addons: '/you/add-ons',
  coach: '/coach/settings',
  privacy: '/you/privacy',
  backup: '/you/backup',
  help: '/help',
  developer: '/you/developer',
};

const LEGACY_SECTION: Readonly<Record<string, SettingSection>> = {
  general: 'display',
  today: 'display',
  accuracy: 'help',
  about: 'help',
};

export function sectionFromParam(value: string | string[] | undefined): SettingSection | null {
  if (typeof value !== 'string') return null;
  return SETTING_SECTIONS.find((section) => section === value) ?? LEGACY_SECTION[value] ?? null;
}

export function settingById(id: string): SettingDescriptor | undefined {
  return SETTINGS.find((setting) => setting.id === id);
}

export function settingHref(setting: SettingDescriptor): Href {
  return setting.href ?? SECTION_PAGE[setting.section];
}

export function sectionIds(section: SettingSection): string[] {
  return SETTINGS.filter((setting) => setting.section === section).map((setting) => setting.id);
}

export const SETTINGS: readonly SettingDescriptor[] = [
  { id: 'editProfile', section: 'profile', label: 'set.editProfile', sub: 'set.editProfile.sub', keywords: ['set.kw.profile'], control: 'link', href: '/you/edit' },
  { id: 'name', section: 'profile', label: 'set.name', keywords: ['set.kw.profile'], control: 'value', href: '/you/edit' },
  { id: 'goals', section: 'profile', label: 'set.goals', keywords: ['set.kw.goals'], control: 'value', href: '/you/edit' },
  { id: 'stepsGoal', section: 'profile', label: 'set.stepsGoal', keywords: ['set.kw.stepsGoal'], control: 'value', href: '/you/edit' },
  { id: 'heartRateZones', section: 'profile', label: 'set.heartRateZones', keywords: ['set.kw.heartRate'], control: 'value', href: '/you/edit' },
  { id: 'maxHeartRate', section: 'profile', label: 'set.maxHeartRate', keywords: ['set.kw.heartRate'], control: 'value', href: '/you/edit' },
  { id: 'restingHeartRate', section: 'profile', label: 'set.restingHeartRate', keywords: ['set.kw.heartRate'], control: 'value', href: '/you/edit' },
  { id: 'height', section: 'profile', label: 'set.height', keywords: ['set.kw.body'], control: 'value', href: '/you/edit' },
  { id: 'weight', section: 'profile', label: 'set.weight', keywords: ['set.kw.body'], control: 'value', href: '/you/edit' },
  { id: 'sex', section: 'profile', label: 'set.sex', keywords: ['set.kw.body'], control: 'value', href: '/you/edit' },
  { id: 'birthDate', section: 'profile', label: 'set.birthDate', keywords: ['set.kw.birthDate'], control: 'value', href: '/you/edit' },

  { id: 'achievements', section: 'progress', label: 'set.achievements', keywords: ['set.kw.achievements'], control: 'link', href: '/you/achievements' },
  { id: 'weekReview', section: 'progress', label: 'set.weekReview', sub: 'set.weekReview.sub', keywords: ['set.kw.weekReview'], control: 'link', href: '/week?range=week' },
  { id: 'strength', section: 'progress', label: 'set.strength', sub: 'set.strength.sub', keywords: ['set.kw.strength'], control: 'link', href: '/strength' },
  { id: 'journal', section: 'progress', label: 'set.journal', sub: 'set.journal.sub', keywords: ['set.kw.journal'], control: 'link', href: '/journal' },

  { id: 'syncNow', section: 'band', label: 'set.syncNow', sub: 'set.onBand', keywords: ['set.kw.band'], control: 'link' },
  { id: 'findBand', section: 'band', label: 'set.findBand', sub: 'set.onBand', keywords: ['set.kw.band'], control: 'link' },
  { id: 'testHaptics', section: 'band', label: 'set.testHaptics', sub: 'set.onBand', keywords: ['set.kw.band'], control: 'link' },
  { id: 'broadcastHeartRate', section: 'band', label: 'set.broadcastHeartRate', sub: 'set.onBand', keywords: ['set.kw.band'], control: 'link' },
  { id: 'highRateMotion', section: 'band', label: 'set.highRateMotion', sub: 'set.onBand', keywords: ['set.kw.band'], control: 'link' },
  { id: 'autoSets', section: 'band', label: 'strength.autoSets', sub: 'set.onBand', keywords: ['set.kw.band', 'set.kw.strength'], control: 'link' },
  { id: 'wearLocation', section: 'band', label: 'set.wearLocation', sub: 'set.onBand', keywords: ['set.kw.wearLocation'], control: 'link' },
  { id: 'wornSince', section: 'band', label: 'set.wornSince', sub: 'set.wornSince.sub', keywords: ['set.kw.wornSince'], control: 'button' },
  { id: 'officialAppMode', section: 'band', label: 'set.officialAppMode', sub: 'set.officialAppMode.sub', keywords: ['set.kw.officialAppMode'], control: 'segmented' },
  { id: 'pairBand', section: 'band', label: 'set.pairBand', sub: 'set.onBand', keywords: ['set.kw.band'], control: 'link' },
  { id: 'unpairBand', section: 'band', label: 'set.unpairBand', sub: 'set.onBand', keywords: ['set.kw.band'], control: 'link' },

  { id: 'units', section: 'display', label: 'set.units', keywords: ['set.kw.units'], control: 'segmented' },
  { id: 'theme', section: 'display', label: 'set.theme', sub: 'set.theme.sub', keywords: ['set.kw.theme'], control: 'segmented' },
  { id: 'language', section: 'display', label: 'set.language', keywords: ['set.kw.language'], control: 'segmented' },
  { id: 'todayLayout', section: 'display', label: 'set.todayLayout', sub: 'set.todayLayout.sub', keywords: ['set.kw.todayLayout'], control: 'link', href: '/home/customize' },
  { id: 'restoreLayout', section: 'display', label: 'set.restoreLayout', sub: 'set.restoreLayout.sub', keywords: ['set.kw.todayLayout'], control: 'button' },
  { id: 'widgets', section: 'display', label: 'set.widgets', sub: 'set.widgets.sub', keywords: ['set.kw.widgets'], control: 'link', href: '/home/widgets' },
  { id: 'widgetValues', section: 'display', label: 'set.widgetValues', sub: 'set.widgetValues.sub', keywords: ['set.kw.widgets'], control: 'toggle' },
  { id: 'stealthMode', section: 'display', label: 'set.stealthMode', sub: 'set.stealthMode.sub', keywords: ['set.kw.stealthMode'], control: 'link', href: '/settings/stealth' },

  { id: 'notificationsAllow', section: 'notifications', label: 'set.notificationsAllow', sub: 'set.notificationsAllow.sub', keywords: ['set.kw.notifications'], control: 'toggle' },
  { id: 'notificationAmount', section: 'notifications', label: 'set.notificationAmount', sub: 'set.notificationAmount.sub', keywords: ['set.kw.notifications'], control: 'segmented' },
  { id: 'morningDigest', section: 'notifications', label: 'set.morningDigest', sub: 'set.morningDigest.sub', keywords: ['set.kw.notifications'], control: 'toggle' },
  { id: 'syncProblems', section: 'notifications', label: 'set.syncProblems', sub: 'set.syncProblems.sub', keywords: ['set.kw.notifications'], control: 'toggle' },
  { id: 'goalHits', section: 'notifications', label: 'set.goalHits', sub: 'set.goalHits.sub', keywords: ['set.kw.notifications'], control: 'toggle' },
  { id: 'strengthLockScreen', section: 'notifications', label: 'set.strengthLockScreen', sub: 'set.strengthLockScreen.sub', keywords: ['set.kw.strength', 'set.kw.notifications'], control: 'toggle' },
  { id: 'appUpdates', section: 'notifications', label: 'set.appUpdates', sub: 'set.appUpdates.sub', keywords: ['set.kw.notifications'], control: 'toggle' },
  { id: 'coachCheckins', section: 'notifications', label: 'set.coachCheckins', sub: 'set.coachCheckins.sub', keywords: ['set.kw.coachCheckins'], control: 'segmented' },
  { id: 'phoneBuzz', section: 'notifications', label: 'set.phoneBuzz', sub: 'set.phoneBuzz.sub', keywords: ['set.kw.phoneBuzz'], control: 'button', href: '/settings/phone-buzz' },
  { id: 'quietHours', section: 'notifications', label: 'set.quietHours', sub: 'set.quietHours.sub', keywords: ['set.kw.quietHours'], control: 'button' },

  { id: 'healthConnect', section: 'connections', label: 'set.healthConnect', sub: 'set.healthConnect.sub', keywords: ['set.kw.healthConnect'], control: 'button', href: '/you/health-store' },
  { id: 'healthConnectWrite', section: 'connections', label: 'set.healthConnectWrite', sub: 'set.healthConnectWrite.sub', keywords: ['set.kw.healthConnect'], control: 'button', href: '/you/health-store' },
  { id: 'healthConnectRead', section: 'connections', label: 'set.healthConnectRead', sub: 'set.healthConnectRead.sub', keywords: ['set.kw.healthConnect'], control: 'button', href: '/you/health-store' },
  { id: 'appleHealth', section: 'connections', label: 'set.appleHealth', sub: 'set.appleHealth.sub', keywords: ['set.kw.appleHealth'], control: 'button', href: '/you/health-store' },
  { id: 'smartScale', section: 'connections', label: 'set.smartScale', sub: 'set.smartScale.sub', keywords: ['set.kw.body'], control: 'value', href: '/you/health-store' },
  { id: 'strava', section: 'connections', label: 'set.strava', sub: 'set.strava.sub', keywords: ['set.kw.strava', 'set.kw.stravaSetup'], control: 'link', href: '/settings/strava' },
  { id: 'stravaAutoShare', section: 'connections', label: 'set.stravaAutoShare', sub: 'set.stravaAutoShare.sub', keywords: ['set.kw.strava'], control: 'segmented', href: '/settings/strava' },
  { id: 'teams', section: 'connections', label: 'set.teams', sub: 'set.teams.sub', keywords: ['set.kw.teams'], control: 'button', href: '/you/not-yet', chip: 'notBuilt' },
  { id: 'selfHost', section: 'connections', label: 'set.selfHost', sub: 'set.selfHost.sub', keywords: ['set.kw.teams'], control: 'button', href: '/you/not-yet' },
  { id: 'providerLabs', section: 'connections', label: 'set.providerLabs', sub: 'set.providerLabs.sub', keywords: ['set.kw.providers'], control: 'value', href: '/you/not-yet', chip: 'notAvailable' },
  { id: 'providerClinician', section: 'connections', label: 'set.providerClinician', sub: 'set.providerClinician.sub', keywords: ['set.kw.providers'], control: 'value', href: '/you/not-yet', chip: 'notAvailable' },
  { id: 'providerRecords', section: 'connections', label: 'set.providerRecords', sub: 'set.providerRecords.sub', keywords: ['set.kw.providers'], control: 'value', href: '/you/not-yet', chip: 'notAvailable' },
  { id: 'providerPlugin', section: 'connections', label: 'set.providerPlugin', sub: 'set.providerPlugin.sub', keywords: ['set.kw.providers'], control: 'button', href: '/you/not-yet' },

  { id: 'addOns', section: 'addons', label: 'set.addOns', sub: 'set.addOns.sub', keywords: ['set.kw.addOns'], control: 'link', href: '/you/add-ons', androidOnly: true },

  { id: 'coachEnabled', section: 'coach', label: 'set.coachEnabled', sub: 'set.coachEnabled.sub', keywords: ['set.kw.coach'], control: 'toggle' },
  { id: 'coachSettings', section: 'coach', label: 'set.coachSettings', sub: 'set.coachSettings.sub', keywords: ['set.kw.coach'], control: 'link', href: '/coach/settings' },
  { id: 'coachMemory', section: 'coach', label: 'set.coachMemory', sub: 'set.coachMemory.sub', keywords: ['set.kw.coach'], control: 'link', href: '/coach/memory' },
  { id: 'coachSource', section: 'coach', label: 'set.coachSource', sub: 'set.onCoach', keywords: ['set.kw.coach'], control: 'link', href: { pathname: '/coach/settings', params: { open: 'key' } } },
  { id: 'coachApiKey', section: 'coach', label: 'set.coachApiKey', sub: 'set.onCoach', keywords: ['set.kw.coachKey'], control: 'link', href: { pathname: '/coach/settings', params: { open: 'key' } } },
  { id: 'coachModel', section: 'coach', label: 'set.coachModel', sub: 'set.onCoach', keywords: ['set.kw.coachModel'], control: 'link', href: { pathname: '/coach/settings', params: { open: 'model' } } },
  { id: 'coachTone', section: 'coach', label: 'set.coachTone', sub: 'set.onCoach', keywords: ['set.kw.coach'], control: 'link', href: { pathname: '/coach/settings', params: { open: 'tone' } } },
  { id: 'coachAccess', section: 'coach', label: 'set.coachAccess', sub: 'set.onCoach', keywords: ['set.kw.coach'], control: 'link', href: '/coach/access' },
  { id: 'coachDeleteAll', section: 'coach', label: 'set.coachDeleteAll', sub: 'set.onCoach', keywords: ['set.kw.coach'], control: 'link', href: '/coach/settings' },
  { id: 'coachCheckIn', section: 'coach', label: 'set.coachCheckIn', sub: 'set.coachCheckIn.sub', keywords: ['set.kw.coachCheckins', 'set.kw.coachCheckIn'], control: 'link', href: '/coach/check-in' },
  { id: 'coachHistory', section: 'coach', label: 'set.coachHistory', sub: 'set.coachHistory.sub', keywords: ['set.kw.coach'], control: 'link', href: '/coach/history' },

  { id: 'localOnly', section: 'privacy', label: 'set.localOnly', sub: 'set.localOnly.sub', keywords: ['set.kw.network'], control: 'toggle' },
  { id: 'networkCoach', section: 'privacy', label: 'set.networkCoach', sub: 'set.networkCoach.sub', keywords: ['set.kw.network'], control: 'toggle', href: '/you/privacy/coach' },
  { id: 'networkMaps', section: 'privacy', label: 'set.networkMaps', sub: 'set.networkMaps.sub', keywords: ['set.kw.network'], control: 'toggle', href: '/you/privacy/maps' },
  { id: 'networkLabs', section: 'privacy', label: 'set.networkLabs', sub: 'set.networkLabs.sub', keywords: ['set.kw.network'], control: 'toggle', href: '/you/privacy/labs' },
  { id: 'networkStrava', section: 'privacy', label: 'set.networkStrava', sub: 'set.networkStrava.sub', keywords: ['set.kw.network'], control: 'toggle', href: '/you/privacy/strava' },
  { id: 'networkUpdates', section: 'privacy', label: 'set.networkUpdates', sub: 'set.networkUpdates.sub', keywords: ['set.kw.network'], control: 'toggle', href: '/you/privacy/updates' },
  { id: 'locationPermission', section: 'privacy', label: 'set.locationPermission', sub: 'set.locationPermission.sub', keywords: ['set.kw.location'], control: 'button' },
  { id: 'history', section: 'privacy', label: 'history.title', sub: 'set.history.sub', keywords: ['set.kw.history'], control: 'link', href: '/you/history' },
  { id: 'setAside', section: 'privacy', label: 'set.setAside', sub: 'set.setAside.sub', keywords: ['set.kw.setAside'], control: 'link', href: '/you/set-aside' },
  { id: 'deleteAll', section: 'privacy', label: 'set.deleteAll', sub: 'set.deleteAll.sub', keywords: ['set.kw.deleteAll'], control: 'button' },

  { id: 'encryptedBackup', section: 'backup', label: 'set.encryptedBackup', sub: 'set.encryptedBackup.sub', keywords: ['set.kw.backup'], control: 'link', href: '/you/backup' },
  { id: 'importExport', section: 'backup', label: 'set.importExport', sub: 'set.importExport.sub', keywords: ['set.kw.importExport'], control: 'link', href: '/you/data' },
  { id: 'importFiles', section: 'backup', label: 'set.importFiles', sub: 'set.onData', keywords: ['set.kw.importExport'], control: 'link', href: '/you/data' },
  { id: 'importForHistory', section: 'backup', label: 'set.importForHistory', sub: 'set.onData', keywords: ['set.kw.importExport'], control: 'link', href: '/you/data' },
  { id: 'importForAccuracy', section: 'backup', label: 'set.importForAccuracy', sub: 'set.onData', keywords: ['set.kw.importExport'], control: 'link', href: '/you/data' },
  { id: 'exportData', section: 'backup', label: 'set.exportData', sub: 'set.onData', keywords: ['set.kw.importExport'], control: 'link', href: '/you/export' },
  { id: 'donateData', section: 'backup', label: 'set.donateData', sub: 'set.donateData.sub', keywords: ['set.kw.donate'], control: 'link', href: '/settings/donate-data' },
  { id: 'retention', section: 'backup', label: 'set.retention', sub: 'set.retention.sub', keywords: ['set.kw.retention'], control: 'segmented' },

  { id: 'accuracyReport', section: 'help', label: 'set.accuracyReport', sub: 'set.accuracyReport.sub', keywords: ['set.kw.accuracy'], control: 'link', href: '/you/accuracy' },
  { id: 'calculation', section: 'help', label: 'set.calculation', sub: 'set.calculation.sub', keywords: ['set.kw.calculation'], control: 'link', href: '/you/accuracy' },
  { id: 'calculationPreview', section: 'help', label: 'set.calculationPreview', sub: 'set.calculationPreview.sub', keywords: ['set.kw.calculation', 'set.kw.calculationPreview'], control: 'link', href: '/you/accuracy' },
  { id: 'glossary', section: 'help', label: 'set.glossary', sub: 'set.glossary.sub', keywords: ['set.kw.glossary'], control: 'link', href: '/settings/terms' },
  { id: 'about', section: 'help', label: 'set.about', sub: 'set.about.sub', keywords: ['set.kw.about'], control: 'button', href: '/help/about' },
  { id: 'support', section: 'help', label: 'set.support', sub: 'set.support.sub', keywords: ['set.kw.support'], control: 'button', href: '/help/support' },
  { id: 'version', section: 'help', label: 'set.version', keywords: ['set.kw.about'], control: 'value', href: '/update' },

  { id: 'dataSource', section: 'developer', label: 'set.dataSource', sub: 'set.dataSource.sub', keywords: ['set.kw.dataSource'], control: 'segmented' },
  { id: 'readConfiguration', section: 'developer', label: 'set.readConfiguration', sub: 'set.onBandConfig', keywords: ['set.kw.bandConfig'], control: 'link', href: '/band/configuration' },
  { id: 'bandFlags', section: 'developer', label: 'set.bandFlags', sub: 'set.onBandConfig', keywords: ['set.kw.bandConfig'], control: 'link', href: '/band/configuration' },
  { id: 'bandDeviceSettings', section: 'developer', label: 'set.bandDeviceSettings', sub: 'set.onBandConfig', keywords: ['set.kw.bandConfig'], control: 'link', href: '/band/configuration' },
  { id: 'restoreConfiguration', section: 'developer', label: 'set.restoreConfiguration', sub: 'set.onBandConfig', keywords: ['set.kw.bandConfig', 'set.kw.restoreConfiguration'], control: 'link', href: '/band/configuration' },
  { id: 'shareConfiguration', section: 'developer', label: 'set.shareConfiguration', sub: 'set.onBandConfig', keywords: ['set.kw.bandConfig', 'set.kw.shareConfiguration'], control: 'link', href: '/band/configuration' },
  { id: 'rawStreams', section: 'developer', label: 'set.rawStreams', sub: 'set.onBandRaw', keywords: ['set.kw.raw'], control: 'link', href: { pathname: '/band/raw', params: { part: 'live' } } },
  { id: 'rawSessions', section: 'developer', label: 'set.rawSessions', sub: 'set.onBandRaw', keywords: ['set.kw.raw'], control: 'link', href: { pathname: '/band/raw', params: { part: 'data' } } },
  { id: 'selfTest', section: 'developer', label: 'set.selfTest', sub: 'set.onBandDiagnostics', keywords: ['set.kw.selfTest'], control: 'link', href: { pathname: '/band/diagnostics', params: { part: 'selftest' } } },
];

const FILLER: ReadonlySet<string> = new Set([
  'the', 'an', 'as', 'of', 'to', 'for', 'with', 'each', 'every', 'this', 'these', 'you', 'your', 'have', 'and', 'or', 'in', 'on', 'at',
  'what', 'is', 'are', 'how', 'my', 'me', 'much', 'many', 'more', 'show', 'see', 'can', 'do', 'does', 'did',
  'de', 'het', 'een', 'van', 'voor', 'met', 'elke', 'elk', 'deze', 'dit', 'je', 'jouw', 'en', 'op',
  'wat', 'zijn', 'hoe', 'mijn', 'hoeveel', 'ik', 'heb', 'toon', 'laat', 'zien', 'wil', 'meer',
]);

export function foldText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
}

function haystack(setting: SettingDescriptor, t: TFunction): string {
  const parts = [t(setting.label), ...(setting.sub === undefined ? [] : [t(setting.sub)]), ...setting.keywords.map((key) => t(key))];
  return foldText(parts.join(' '));
}

function allWords(query: string): string[] {
  return foldText(query).split(' ').filter((word) => word !== '');
}

export function meaningfulWords(query: string): string[] {
  return allWords(query).filter((word) => word.length > 1 && !FILLER.has(word));
}

function queryWords(query: string): string[] {
  const meaningful = meaningfulWords(query);
  return meaningful.length > 0 ? meaningful : allWords(query);
}

export function searchSettings(query: string, t: TFunction): SettingDescriptor[] {
  if (query.trim() === '') return [...SETTINGS];
  const words = queryWords(query);
  if (words.length === 0) return [];
  return SETTINGS.filter((setting) => {
    const text = haystack(setting, t);
    return words.every((word) => text.includes(word));
  });
}
