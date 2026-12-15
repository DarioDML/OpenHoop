import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentType, ReactElement, ReactNode } from 'react';

import { fixtureAppData } from './support/appData';
import { makeController, withCoach } from './support/coach';
import BASELINE from './support/noLossBaseline.json';
import { CLIENT, StravaHost, makeStrava, memoryVault, tokens } from './support/strava';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  usePathname: () => '/you',
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
  Redirect: () => null,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' } } }));
jest.mock('@/lib/platform', () => ({ isIos: jest.fn(() => false) }));
jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));
jest.mock('@/selftest/runSelfTest', () => ({ runSelfTest: async () => [] }));
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
}));
jest.mock('@/data/rawSessions', () => ({ ...jest.requireActual<object>('@/data/rawSessions'), listRawSessions: jest.fn(() => []) }));

import BandScreen from '@/app/band/index';
import DiagnosticsScreen from '@/app/band/diagnostics';
import RawScreen from '@/app/band/raw';
import ReadingsScreen from '@/app/band/readings';
import StatesScreen from '@/app/band/states';
import CoachAccessScreen from '@/app/coach/access';
import CoachSettingsScreen from '@/app/coach/settings';
import HelpAboutScreen from '@/app/help/about';
import HelpAnswersScreen from '@/app/help/answers';
import HelpScreen from '@/app/help/index';
import HelpLevelsScreen from '@/app/help/levels';
import HelpSupportScreen from '@/app/help/support';
import HelpToursScreen from '@/app/help/tours';
import StravaScreen from '@/app/settings/strava';
import BackupScreen from '@/app/you/backup';
import ConnectionsScreen from '@/app/you/connections';
import CopyContentsScreen from '@/app/you/copy/contents';
import DataScreen from '@/app/you/data';
import DeveloperScreen from '@/app/you/developer';
import DisplayScreen from '@/app/you/display';
import EditScreen from '@/app/you/edit';
import ExportScreen from '@/app/you/export';
import HealthStoreScreen from '@/app/you/health-store';
import YouScreen from '@/app/you/index';
import NotYetScreen from '@/app/you/not-yet';
import NotificationSettingsScreen from '@/app/you/notifications';
import PrivacyFeatureScreen from '@/app/you/privacy/[feature]';
import PrivacyScreen from '@/app/you/privacy/index';
import ProgressScreen from '@/app/you/progress';
import { isIos } from '@/lib/platform';

type Scenario = 'local' | 'online' | 'ios';
type Rendered = ReturnType<typeof screen.toJSON>;

interface NewPage {
  name: string;
  Screen: ComponentType;
  params?: Record<string, string>;
  taps?: readonly string[];
}

const PAGES: readonly NewPage[] = [
  { name: 'you', Screen: YouScreen },
  { name: 'progress', Screen: ProgressScreen },
  { name: 'display', Screen: DisplayScreen },
  { name: 'notifications', Screen: NotificationSettingsScreen, taps: ['setting-row-quietHours'] },
  { name: 'edit', Screen: EditScreen },
  { name: 'band', Screen: BandScreen, taps: ['wear-row', 'setting-row-wornSince'] },
  { name: 'readings', Screen: ReadingsScreen },
  { name: 'diagnostics', Screen: DiagnosticsScreen },
  ...['connection', 'sync', 'console', 'restarts', 'selftest'].map((part) => ({ name: `diagnostics ${part}`, Screen: DiagnosticsScreen, params: { part } })),
  { name: 'raw', Screen: RawScreen },
  ...['live', 'data'].map((part) => ({ name: `raw ${part}`, Screen: RawScreen, params: { part } })),
  { name: 'states', Screen: StatesScreen },
  { name: 'developer', Screen: DeveloperScreen },
  { name: 'backup', Screen: BackupScreen },
  { name: 'copy contents', Screen: CopyContentsScreen },
  { name: 'import', Screen: DataScreen },
  { name: 'export', Screen: ExportScreen, taps: ['export-days'] },
  { name: 'help', Screen: HelpScreen },
  { name: 'answers', Screen: HelpAnswersScreen },
  { name: 'tours', Screen: HelpToursScreen },
  { name: 'levels', Screen: HelpLevelsScreen },
  { name: 'about', Screen: HelpAboutScreen },
  { name: 'support', Screen: HelpSupportScreen },
  { name: 'privacy', Screen: PrivacyScreen, taps: ['setting-row-deleteAll'] },
  ...['coach', 'maps', 'labs', 'strava', 'updates'].map((feature) => ({ name: `privacy ${feature}`, Screen: PrivacyFeatureScreen, params: { feature } })),
  { name: 'connections', Screen: ConnectionsScreen },
  { name: 'health store', Screen: HealthStoreScreen },
  { name: 'not yet', Screen: NotYetScreen, taps: ['setting-row-teams', 'setting-row-providerPlugin'] },
  { name: 'coach settings', Screen: CoachSettingsScreen },
  ...['key', 'model', 'tone', 'checkins'].map((open) => ({ name: `coach ${open}`, Screen: CoachSettingsScreen, params: { open } })),
  { name: 'coach access', Screen: CoachAccessScreen },
  { name: 'strava', Screen: StravaScreen },
];

function row(old: string, now: string, value?: string): Record<string, string> {
  return { [old]: now, [`${old}-text`]: now, ...(value === undefined ? {} : { [`${old}-value`]: value }) };
}

/** An old testID whose element still exists under another id. */
const RENAMED: Readonly<Record<string, string>> = {
  'profile-name': 'profile-edit-text',
  'profile-level-badge': 'profile-level',
  'settings-section-profile': 'edit-profile',
  ...row('setting-row-height', 'profile-height-input', 'profile-height-input'),
  ...row('setting-row-weight', 'profile-weight-input', 'profile-weight-input'),
  ...row('setting-row-sex', 'profile-sex', 'profile-sex'),
  ...row('setting-row-birthDate', 'profile-birth-input', 'profile-birth-input'),
  ...row('setting-row-maxHeartRate', 'profile-maxhr-input', 'profile-maxhr-input'),
  ...row('setting-row-restingHeartRate', 'profile-resthr-input', 'profile-resthr-input'),
  ...row('setting-row-heartRateZones', 'zone-table', 'zone-mode'),
  ...row('setting-row-stepsGoal', 'profile-steps-input', 'profile-steps-input'),
  ...row('setting-row-wearLocation', 'wear-row', 'wear-row-value'),
  ...row('setting-row-encryptedBackup', 'copy-make', 'copy-age'),
  ...row('setting-row-importExport', 'backup-import'),
  ...row('copy-other', 'backup-import'),
  'settings-section-coach': 'you-row-coach',
  'you-coach-enabled': 'coach-settings-enabled',
  ...row('setting-row-coachEnabled', 'coach-settings-enabled'),
  ...row('setting-row-coachSettings', 'you-row-coach'),
  ...row('setting-row-coachMemory', 'coach-settings-memory', 'coach-settings-memory-value'),
  'help-look-up': 'settings-section-accuracy',
  ...row('help-row-terms', 'setting-row-glossary'),
  ...row('help-row-accuracy', 'setting-row-accuracyReport'),
  ...row('help-row-about', 'setting-row-about'),
  ...row('help-row-support', 'setting-row-support'),
  'about-sheet': 'help-about',
  'support-sheet': 'help-support',
};

/** An old testID with no counterpart on these pages, and why nothing was lost with it. */
const GONE: Readonly<Record<string, string>> = {
  'about-sheet-backdrop': 'About is a page now, with a back arrow instead of a backdrop',
  'about-sheet-close': 'About is a page now, with a back arrow instead of a close button',
  'support-sheet-backdrop': 'Support is a page now, with a back arrow instead of a backdrop',
  'support-sheet-close': 'Support is a page now, with a back arrow instead of a close button',
  'you-sleep-planner': 'the planner lives on the Sleep tab as planner-open, checked in sleepScreens.test',
  'you-sleep-planner-text': 'the planner lives on the Sleep tab as planner-open, checked in sleepScreens.test',
};

function walk(node: Rendered | string, ids: Set<string>): void {
  if (node === null || typeof node === 'string') return;
  if (Array.isArray(node)) return node.forEach((child) => walk(child, ids));
  if (typeof node.props.testID === 'string') ids.add(node.props.testID);
  (node.children ?? []).forEach((child) => walk(child as Rendered | string, ids));
}

async function host(page: ReactElement, scenario: Scenario): Promise<ReactElement> {
  jest.mocked(isIos).mockReturnValue(scenario === 'ios');
  const online = scenario === 'online';
  const base = fixtureAppData('en');
  const network = { enabled: online, features: { coach: online, maps: online, labs: online, strava: online, updates: online } };
  const { controller } = makeController({ key: online ? 'sk-ant-api03-TESTKEYabcdefghijklmnopqrstuvwxyz0123456789' : null });
  await controller.load();
  const strava = makeStrava({ vault: online ? memoryVault(CLIENT, tokens()) : memoryVault() }).controller;
  await strava.load();
  return withCoach(<StravaHost controller={strava}>{page}</StravaHost>, controller, {
    userData: {
      ...base.userData,
      name: 'Robin',
      goals: ['sleep', 'fitness'],
      network,
      coach: { ...base.userData.coach, enabled: online },
      stravaAutoShare: { ...base.userData.stravaAutoShare, mode: online ? 'byType' : 'manual' },
    },
    settings: { ...base.settings, dataSource: scenario === 'local' ? 'demo' : 'band' },
    notificationPermission: 'granted',
  });
}

async function idsOf(page: NewPage, scenario: Scenario): Promise<Set<string>> {
  mockParams = page.params ?? {};
  const ids = new Set<string>();
  const { Screen } = page;
  const view = await render(await host(<Screen />, scenario));
  await act(async () => undefined);
  walk(screen.toJSON(), ids);
  for (const id of page.taps ?? []) {
    if (screen.queryByTestId(id) === null) continue;
    await fireEvent.press(screen.getByTestId(id));
    await act(async () => undefined);
    walk(screen.toJSON(), ids);
    const close = screen.queryByLabelText('Close');
    if (close !== null) await fireEvent.press(close);
  }
  view.unmount();
  return ids;
}

const baseline = BASELINE as Readonly<Record<string, readonly string[]>>;

function oldIds(scenario: Scenario): Set<string> {
  return new Set(Object.entries(baseline).flatMap(([key, ids]) => (key.startsWith(`${scenario}/`) ? ids : [])));
}

describe('nothing the old You pages showed is lost', () => {
  it.each(['local', 'online', 'ios'] as const)('every old testID has a home in the %s case', async (scenario) => {
    const found = new Set<string>();
    for (const page of PAGES) for (const id of await idsOf(page, scenario)) found.add(id);
    const missing = [...oldIds(scenario)].filter((id) => !found.has(id) && GONE[id] === undefined && !(RENAMED[id] !== undefined && found.has(RENAMED[id])));
    expect(missing).toEqual([]);
  }, 120000);

  it('keeps the exceptions honest', () => {
    const all = new Set(Object.values(baseline).flat());
    for (const id of [...Object.keys(RENAMED), ...Object.keys(GONE)]) expect(all.has(id)).toBe(true);
  });
});
