import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import type { Href } from 'expo-router';
import type { ComponentType, ReactElement, ReactNode } from 'react';

import { defaultUserData } from '@/data/userData';
import { SETTINGS, settingHref } from '@/ui/settings/settingsIndex';

import { fixtureAppData, withAppData, type AppDataOverrides } from './support/appData';
import { CoachHost, makeController } from './support/coach';
import { COVERAGE_NOW_S, coverageData, coverageLatest } from './support/coverageData';
import { SETTINGS_CHECKLIST } from './support/settingsChecklist';

type Params = Readonly<Record<string, string>>;

let mockParams: Params = {};
const mockPush = jest.fn();
const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (href: unknown) => mockPush(href), back: jest.fn(), replace: (href: unknown) => mockPush(href), setParams: jest.fn(), dismissTo: (href: unknown) => mockRedirect(href), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (effect: () => void) => effect(),
  Redirect: ({ href }: { href: unknown }) => {
    mockRedirect(href);
    return null;
  },
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-speech-recognition', () => jest.requireActual<{ speechRecognitionMock: object }>('./support/speech').speechRecognitionMock);
jest.mock('@/lib/platform', () => ({ isIos: () => false }));
jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' } } }));
jest.mock('@/selftest/runSelfTest', () => ({ runSelfTest: jest.fn(async () => []) }));
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: async () => ({ granted: false, canAskAgain: true, status: 'undetermined' }),
  requestForegroundPermissionsAsync: async () => ({ granted: false, canAskAgain: true, status: 'denied' }),
}));

import TodayScreen from '@/app/(tabs)/index';
import HealthScreen from '@/app/(tabs)/health';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import ActionCenterScreen from '@/app/action-center';
import ActivityDetailsScreen from '@/app/activity/details';
import ActivityStartScreen from '@/app/activity/start';
import BandScreen from '@/app/band/index';
import BatteryPackScreen from '@/app/band/battery-pack';
import BandConfigurationScreen from '@/app/band/configuration';
import BandDiagnosticsScreen from '@/app/band/diagnostics';
import BandRawScreen from '@/app/band/raw';
import BriefScreen from '@/app/brief';
import StoodOutScreen from '@/app/stood-out';
import HelpScreen from '@/app/help/index';
import CoachScreen from '@/app/coach/index';
import CoachCheckInScreen from '@/app/coach/check-in';
import CoachHistoryScreen from '@/app/coach/history';
import CoachMemoryScreen from '@/app/coach/memory';
import CoachSettingsScreen from '@/app/coach/settings';
import FindScreen from '@/app/find';
import BiomarkerScreen from '@/app/health/biomarker';
import BloodPressureScreen from '@/app/health/blood-pressure';
import BodyAgeScreen from '@/app/health/body-age';
import BodyCompositionScreen from '@/app/health/body-composition';
import CycleScreen from '@/app/health/cycle';
import EcgScreen from '@/app/health/ecg';
import EcgResultScreen from '@/app/health/ecg-result';
import HeartRateScreen from '@/app/health/heart-rate';
import LabsScreen from '@/app/health/labs';
import LabsUploadScreen from '@/app/health/labs-upload';
import HealthReportScreen from '@/app/health/report';
import StressScreen from '@/app/health/stress';
import VitalScreen from '@/app/health/vital/[vital]';
import Vo2MaxScreen from '@/app/health/vo2max';
import JournalScreen from '@/app/journal/index';
import NotificationsScreen from '@/app/notifications';
import ReadinessScreen from '@/app/readiness/index';
import BandReadingsScreen from '@/app/band/readings';
import BandStatesScreen from '@/app/band/states';
import CoachAccessScreen from '@/app/coach/access';
import HelpAboutScreen from '@/app/help/about';
import HelpAnswersScreen from '@/app/help/answers';
import HelpLevelsScreen from '@/app/help/levels';
import HelpSupportScreen from '@/app/help/support';
import HelpToursScreen from '@/app/help/tours';
import CustomizeScreen from '@/app/home/customize';
import WidgetsScreen from '@/app/home/widgets';
import DonateDataScreen from '@/app/settings/donate-data';
import StealthScreen from '@/app/settings/stealth';
import StravaScreen from '@/app/settings/strava';
import TermsScreen from '@/app/settings/terms';
import SleepEditScreen from '@/app/sleep/edit';
import SleepNeedScreen from '@/app/sleep/need';
import TonightScreen from '@/app/sleep/tonight';
import StrengthExerciseScreen from '@/app/strength/exercise';
import StrengthScreen from '@/app/strength/index';
import StrengthSummaryScreen from '@/app/strength/summary';
import StrengthTrendsScreen from '@/app/strength/trends';
import CaloriesScreen from '@/app/training/calories';
import RecoveryScreen from '@/app/training/recovery';
import StepsScreen from '@/app/training/steps';
import LoadTargetScreen from '@/app/training/target';
import WeekReviewScreen from '@/app/week/index';
import AccuracyScreen from '@/app/you/accuracy';
import AchievementsScreen from '@/app/you/achievements';
import DataScreen from '@/app/you/data';
import HistoryScreen from '@/app/you/history';
import EditProfileScreen from '@/app/you/edit';
import YouBackupScreen from '@/app/you/backup';
import YouConnectionsScreen from '@/app/you/connections';
import YouDeveloperScreen from '@/app/you/developer';
import YouDisplayScreen from '@/app/you/display';
import YouExportScreen from '@/app/you/export';
import YouHealthStoreScreen from '@/app/you/health-store';
import YouScreen from '@/app/you/index';
import YouNotYetScreen from '@/app/you/not-yet';
import YouNotificationsScreen from '@/app/you/notifications';
import YouPrivacyFeatureScreen from '@/app/you/privacy/[feature]';
import YouPrivacyScreen from '@/app/you/privacy/index';
import YouProgressScreen from '@/app/you/progress';
import SetAsideScreen from '@/app/you/set-aside';

interface View {
  route: string;
  Screen: ComponentType;
  params?: Params;
  press?: readonly string[];
  hour?: number;
  data?: AppDataOverrides;
}

const vital = (slug: string): View => ({ route: `/health/vital/${slug}`, Screen: VitalScreen, params: { vital: slug } });

const VIEWS: Readonly<Record<string, View>> = {
  '/': { route: '/', Screen: TodayScreen },
  '/@evening': { route: '/', Screen: TodayScreen, hour: 19 },
  '/@quick-add': { route: '/', Screen: ActionCenterScreen },
  '/@tiles': { route: '/', Screen: TodayScreen, data: { userData: { ...defaultUserData(), onboardingDone: true, dashboardTiles: ['wearTime'] } } },
  '/sleep': { route: '/sleep', Screen: SleepScreen },
  '/sleep/need': { route: '/sleep/need', Screen: SleepNeedScreen },
  '/sleep/tonight': { route: '/sleep/tonight', Screen: TonightScreen },
  '/sleep/tonight@alarm': { route: '/sleep/tonight', Screen: TonightScreen, params: { section: 'alarm' } },
  '/sleep/tonight@trip': { route: '/sleep/tonight', Screen: TonightScreen, params: { section: 'trip' } },
  '/sleep/edit': { route: '/sleep/edit', Screen: SleepEditScreen },
  '/readiness': { route: '/readiness', Screen: ReadinessScreen },
  '/journal': { route: '/journal', Screen: JournalScreen },
  '/journal@impacts': { route: '/journal', Screen: JournalScreen, params: { tab: 'impacts' } },
  '/journal@history': { route: '/journal', Screen: JournalScreen, params: { tab: 'history' } },
  '/brief': { route: '/brief', Screen: BriefScreen, hour: 8 },
  '/stood-out': { route: '/stood-out', Screen: StoodOutScreen },
  '/help': { route: '/help', Screen: HelpScreen },
  '/brief@evening': { route: '/brief', Screen: BriefScreen, hour: 19 },
  '/notifications': { route: '/notifications', Screen: NotificationsScreen },
  '/week': { route: '/week', Screen: WeekReviewScreen, params: { range: 'week' } },
  '/week@month': { route: '/week', Screen: WeekReviewScreen, params: { range: 'month' } },
  '/training': { route: '/training', Screen: TrainingScreen },
  '/training/target': { route: '/training/target', Screen: LoadTargetScreen },
  '/training/steps': { route: '/training/steps', Screen: StepsScreen },
  '/training/calories': { route: '/training/calories', Screen: CaloriesScreen },
  '/training/recovery': { route: '/training/recovery', Screen: RecoveryScreen },
  '/activity/start': { route: '/activity/start', Screen: ActivityStartScreen },
  '/activity/details': { route: '/activity/details', Screen: ActivityDetailsScreen, params: { id: '7' } },
  '/activity/details@detected': { route: '/activity/details', Screen: ActivityDetailsScreen, params: { day: coverageLatest.day, index: '0' } },
  '/strength': { route: '/strength', Screen: StrengthScreen },
  '/strength/summary': { route: '/strength/summary', Screen: StrengthSummaryScreen, params: { id: '2' } },
  '/strength/trends': { route: '/strength/trends', Screen: StrengthTrendsScreen },
  '/strength/exercise': { route: '/strength/exercise', Screen: StrengthExerciseScreen, params: { key: 'lib:bench_press' } },
  '/health': { route: '/health', Screen: HealthScreen },
  '/health/vital/hrv': vital('hrv'),
  '/health/vital/hrv@made': { ...vital('hrv'), press: ['metric-made'] },
  '/health/vital/resting-heart-rate': vital('resting-heart-rate'),
  '/health/vital/respiratory-rate': vital('respiratory-rate'),
  '/health/vital/respiratory-rate@made': { ...vital('respiratory-rate'), press: ['metric-made'] },
  '/health/vital/blood-oxygen': vital('blood-oxygen'),
  '/health/vital/skin-temperature': vital('skin-temperature'),
  '/health/heart-rate': { route: '/health/heart-rate', Screen: HeartRateScreen },
  '/health/heart-rate@sleep': { route: '/health/heart-rate', Screen: HeartRateScreen, press: ['hr-tab-sleep'] },
  '/health/ecg': { route: '/health/ecg', Screen: EcgScreen },
  '/health/ecg-result': { route: '/health/ecg-result', Screen: EcgResultScreen, params: { id: '4' } },
  '/health/blood-pressure': { route: '/health/blood-pressure', Screen: BloodPressureScreen },
  '/health/blood-pressure@log': { route: '/health/blood-pressure', Screen: BloodPressureScreen, data: { userData: { ...defaultUserData(), onboardingDone: true, cuffLog: true } } },
  '/health/labs-upload': { route: '/health/labs-upload', Screen: LabsUploadScreen },
  '/health/stress': { route: '/health/stress', Screen: StressScreen },
  '/health/vo2max': { route: '/health/vo2max', Screen: Vo2MaxScreen },
  '/health/body-age': { route: '/health/body-age', Screen: BodyAgeScreen },
  '/health/body-composition': { route: '/health/body-composition', Screen: BodyCompositionScreen },
  '/health/labs': { route: '/health/labs', Screen: LabsScreen },
  '/health/biomarker': { route: '/health/biomarker', Screen: BiomarkerScreen, params: { id: 'glucose' } },
  '/health/cycle': { route: '/health/cycle', Screen: CycleScreen },
  '/health/report': { route: '/health/report', Screen: HealthReportScreen },
  '/health/report@all': { route: '/health/report', Screen: HealthReportScreen, press: ['report-toggle-ecg', 'report-toggle-cycle'] },
  '/band': { route: '/band', Screen: BandScreen },
  '/band@paired': { route: '/band', Screen: BandScreen, data: { settings: { ...fixtureAppData().settings, dataSource: 'band' } } },
  '/band/battery-pack': { route: '/band/battery-pack', Screen: BatteryPackScreen },
  '/band/configuration': { route: '/band/configuration', Screen: BandConfigurationScreen },
  '/band/readings': { route: '/band/readings', Screen: BandReadingsScreen },
  '/band/states': { route: '/band/states', Screen: BandStatesScreen },
  '/band/raw': { route: '/band/raw', Screen: BandRawScreen },
  '/band/raw@live': { route: '/band/raw', Screen: BandRawScreen, params: { part: 'live' } },
  '/band/raw@data': { route: '/band/raw', Screen: BandRawScreen, params: { part: 'data' } },
  '/band/diagnostics': { route: '/band/diagnostics', Screen: BandDiagnosticsScreen },
  '/band/diagnostics@connection': { route: '/band/diagnostics', Screen: BandDiagnosticsScreen, params: { part: 'connection' } },
  '/band/diagnostics@sync': { route: '/band/diagnostics', Screen: BandDiagnosticsScreen, params: { part: 'sync' } },
  '/band/diagnostics@console': { route: '/band/diagnostics', Screen: BandDiagnosticsScreen, params: { part: 'console' } },
  '/band/diagnostics@restarts': { route: '/band/diagnostics', Screen: BandDiagnosticsScreen, params: { part: 'restarts' } },
  '/band/diagnostics@selftest': { route: '/band/diagnostics', Screen: BandDiagnosticsScreen, params: { part: 'selftest' } },
  '/you': { route: '/you', Screen: YouScreen },
  '/you/progress': { route: '/you/progress', Screen: YouProgressScreen },
  '/you/display': { route: '/you/display', Screen: YouDisplayScreen },
  '/you/notifications': { route: '/you/notifications', Screen: YouNotificationsScreen },
  '/you/connections': { route: '/you/connections', Screen: YouConnectionsScreen },
  '/you/health-store': { route: '/you/health-store', Screen: YouHealthStoreScreen },
  '/you/not-yet': { route: '/you/not-yet', Screen: YouNotYetScreen },
  '/you/privacy': { route: '/you/privacy', Screen: YouPrivacyScreen },
  '/you/privacy/coach': { route: '/you/privacy/coach', Screen: YouPrivacyFeatureScreen, params: { feature: 'coach' } },
  '/you/privacy/maps': { route: '/you/privacy/maps', Screen: YouPrivacyFeatureScreen, params: { feature: 'maps' } },
  '/you/privacy/labs': { route: '/you/privacy/labs', Screen: YouPrivacyFeatureScreen, params: { feature: 'labs' } },
  '/you/privacy/strava': { route: '/you/privacy/strava', Screen: YouPrivacyFeatureScreen, params: { feature: 'strava' } },
  '/you/backup': { route: '/you/backup', Screen: YouBackupScreen },
  '/you/export': { route: '/you/export', Screen: YouExportScreen },
  '/you/developer': { route: '/you/developer', Screen: YouDeveloperScreen },
  '/help/about': { route: '/help/about', Screen: HelpAboutScreen },
  '/help/support': { route: '/help/support', Screen: HelpSupportScreen },
  '/help/answers': { route: '/help/answers', Screen: HelpAnswersScreen },
  '/help/tours': { route: '/help/tours', Screen: HelpToursScreen },
  '/help/levels': { route: '/help/levels', Screen: HelpLevelsScreen },
  '/coach/access': { route: '/coach/access', Screen: CoachAccessScreen },
  '/you/edit': { route: '/you/edit', Screen: EditProfileScreen },
  '/you/achievements': { route: '/you/achievements', Screen: AchievementsScreen },
  '/you/accuracy': { route: '/you/accuracy', Screen: AccuracyScreen },
  '/you/data': { route: '/you/data', Screen: DataScreen },
  '/you/history': { route: '/you/history', Screen: HistoryScreen },
  '/you/set-aside': { route: '/you/set-aside', Screen: SetAsideScreen },
  '/settings/donate-data': { route: '/settings/donate-data', Screen: DonateDataScreen },
  '/settings/terms': { route: '/settings/terms', Screen: TermsScreen },
  '/settings/stealth': { route: '/settings/stealth', Screen: StealthScreen },
  '/settings/strava': { route: '/settings/strava', Screen: StravaScreen },
  '/home/customize': { route: '/home/customize', Screen: CustomizeScreen },
  '/home/widgets': { route: '/home/widgets', Screen: WidgetsScreen },
  '/coach': { route: '/coach', Screen: CoachScreen },
  '/coach/settings': { route: '/coach/settings', Screen: CoachSettingsScreen },
  '/coach/settings@key': { route: '/coach/settings', Screen: CoachSettingsScreen, params: { open: 'key' } },
  '/coach/settings@model': { route: '/coach/settings', Screen: CoachSettingsScreen, params: { open: 'model' } },
  '/coach/settings@tone': { route: '/coach/settings', Screen: CoachSettingsScreen, params: { open: 'tone' } },
  '/coach/memory': { route: '/coach/memory', Screen: CoachMemoryScreen },
  '/coach/check-in': { route: '/coach/check-in', Screen: CoachCheckInScreen },
  '/coach/history': { route: '/coach/history', Screen: CoachHistoryScreen },
  '/find': { route: '/find', Screen: FindScreen },
};

/** Each data point of the checklist: where it must show, and the testIDs that prove it. `view>id` picks another view of that page. */
type Places = Readonly<Record<string, readonly string[]>>;

const CONTRIBUTORS = ['sleepConsistency', 'sleepHours', 'moderateVigorous', 'zones45', 'strength', 'steps', 'vo2max', 'restingHr', 'leanMass'].map((id) => `body-age-contrib-${id}`);
const PILLARS = ['sleep', 'recovery', 'activity', 'fitness'].map((id) => `body-age-pillar-${id}`);

const DATA: Readonly<Record<number, Places>> = {
  1: { '/readiness': ['ring-readiness-detail', 'readiness-verdict'], '/': ['ring-readiness'], '/week': ['report-readiness-value'], '/health/report': ['report-average-readiness'], '/coach': ['coach-chip-readiness'] },
  2: { '/sleep': ['ring-sleep-score'], '/': ['ring-sleep'], '/readiness': ['row-sleep-value'], '/week': ['plan-goal-sleepScore', '/week@month>report-sleepscore-value'], '/health/report': ['report-average-sleepScore'] },
  3: { '/training': ['ring-load-detail'], '/': ['ring-load'], '/readiness': ['card-load-target'], '/week': ['report-load-value'], '/health/report': ['report-average-load'] },
  4: { '/readiness': ['card-contributions'] },
  5: { '/readiness': ['card-unusual-night'] },
  6: { '/health/vital/hrv': ['card-hrv-trend'], '/readiness': ['card-hrv-trend'] },
  7: { '/journal': ['/journal@impacts>impacts-ranked', '/journal@impacts>behaviour-caffeine-late'], '/readiness': ['link-impacts'], '/brief': ['line-habit'] },
  8: { '/journal': ['/journal@impacts>impact-load', '/journal@impacts>impact-sleep'] },
  9: { '/brief': ['morning-brief', 'brief-plan', 'line-readiness'], '/': ['card-brief'] },
  10: { '/brief': ['/brief@evening>evening-review', '/brief@evening>card-behaviours', '/brief@evening>card-wind-down'], '/': ['/@evening>card-brief-evening'] },
  11: { '/sleep': ['night-asleep', 'slept'], '/': ['row-last-sleep'], '/week': ['report-sleep-value', 'report-row-sleep'], '/health/body-age': ['body-age-contrib-sleepHours'], '/health/report': ['report-average-asleep'] },
  12: { '/sleep': ['night-in-bed'] },
  13: { '/sleep': ['night-span', 'night-milestones'], '/': ['row-last-sleep-span'], '/week': ['report-bedtimes'] },
  14: { '/sleep': ['hypnogram', 'card-time-in-stage', 'time-in-stage-wake', 'time-in-stage-light', 'time-in-stage-deep', 'time-in-stage-rem'] },
  15: { '/sleep': ['kpi-restorative-value'] },
  16: { '/sleep': ['contrib-efficiency-value'] },
  17: { '/sleep': ['kpi-latency-value'] },
  18: { '/sleep': ['kpi-disturbances-value'] },
  19: { '/sleep': ['contrib-hours-value', 'contrib-consistency-value', 'contrib-efficiency-value', 'contrib-stress-value'] },
  20: { '/sleep/need': ['need-value', 'need-bar'], '/sleep': ['need-total', 'needed'], '/': ['tonight-note'] },
  21: { '/sleep/need': ['debt'], '/sleep': ['need-debt'] },
  22: { '/sleep/need': ['row-sleep-bank'] },
  23: { '/sleep': ['contrib-consistency-value'], '/week': ['report-spread'], '/health/body-age': ['body-age-contrib-sleepConsistency'] },
  24: { '/sleep': ['card-regularity', 'regularity-value'] },
  25: { '/sleep': ['card-hr', 'chart-sleep-hr'], '/health/heart-rate': ['/health/heart-rate@sleep>hr-chart'] },
  26: { '/sleep': ['hr-stat-dip-value'] },
  27: { '/sleep': ['sleep-timeline-nap-1', 'nap-sources'] },
  28: { '/sleep': ['sleep-timeline'] },
  29: { '/sleep/tonight': ['plan-bed', 'plan-wake'], '/': ['tonight-bed'], '/sleep': ['planner-bed', 'planner-wake'] },
  30: { '/sleep/tonight': ['/sleep/tonight@alarm>alarm-time', '/sleep/tonight@alarm>alarm-status', '/sleep/tonight@alarm>alarm-smart'], '/': ['tonight-alarm', 'tonight-alarm-state'], '/sleep': ['planner-alarm-line'] },
  31: { '/sleep/tonight': ['planner-wind-down'] },
  32: { '/sleep/tonight': ['/sleep/tonight@trip>sleep-jet-lag', '/sleep/tonight@trip>jetlag-save'] },
  33: { '/sleep/edit': ['edit-list', 'edit-timeline'] },
  34: { '/health/vital/hrv': ['metric-value'], '/': ['tile-hrv-value'], '/readiness': ['row-hrv-value'], '/sleep': ['vital-hrv'], '/health': ['health-vital-hrv'], '/week': ['report-row-hrv-value'], '/health/report': ['report-average-hrv'] },
  35: { '/health/vital/hrv': ['/health/vital/hrv@made>row-beats-set-aside'] },
  36: { '/health/vital/resting-heart-rate': ['metric-value'], '/': ['tile-restingHr-value'], '/readiness': ['row-rhr-value'], '/sleep': ['vital-rhr'], '/health': ['health-vital-resting-heart-rate'], '/week': ['report-row-restingHr-value'], '/health/report': ['report-average-rhr'] },
  37: { '/health/vital/respiratory-rate': ['metric-value'], '/': ['tile-respiratoryRate-value'], '/readiness': ['row-resp-value'], '/sleep': ['kpi-resp-value'], '/health': ['health-vital-respiratory-rate'], '/health/report': ['report-average-resp'] },
  38: { '/health/vital/blood-oxygen': ['metric-value', 'night-curve-chart'], '/readiness': ['row-spo2-value'], '/sleep': ['vital-spo2'], '/health': ['health-vital-blood-oxygen'], '/health/report': ['report-average-spo2'] },
  39: { '/health/vital/skin-temperature': ['metric-absolute'], '/sleep': ['vital-skin-temp'], '/health': ['health-vital-skin-temperature'] },
  40: { '/health/vital/skin-temperature': ['metric-value'], '/readiness': ['row-temp-value'], '/health/cycle': ['cycle-tile-temp'], '/health/report': ['report-average-tempDeviation'] },
  41: { '/health': ['health-vitals-title'], '/': ['vitals-count'] },
  42: { '/health/heart-rate': ['hr-min', 'hr-avg', 'hr-max', 'hr-chart'], '/training': ['training-hr-link', 'hr-min', 'hr-avg', 'hr-max'], '/health': ['health-row-heart-rate'] },
  43: { '/health/heart-rate': ['hr-live'], '/': ['card-live', 'live-open'], '/activity/start': ['start-band-status'], '/band/raw': ['/band/raw@live>stream-hr'] },
  44: { '/health/ecg': ['ecg-history', 'ecg-start'], '/health': ['health-row-ecg', 'health-row-ecg-chip'], '/health/report': ['/health/report@all>report-section-ecg'] },
  45: { '/health/blood-pressure': ['cuff-log-card', 'cuff-no-estimate'], '/health': ['health-row-blood-pressure'] },
  46: { '/health/ecg': ['ecg-rhythm', 'ecg-rhythm-chip'] },
  47: { '/health/stress': ['stress-score', 'stress-gauge', 'stress-levels'], '/': ['stress-tile-score', 'stress-tile-level'], '/health': ['health-row-stress'] },
  48: { '/health/stress': ['stress-breathing'] },
  49: { '/training/target': ['target-ring', 'target-pill', 'target-usual'], '/training': ['load-target-pill', 'load-usual-range'], '/readiness': ['card-load-target-range'], '/': ['ring-load-target'] },
  50: { '/training': ['card-load-trend', 'load-trend-state'] },
  51: { '/training': ['load-zones', 'load-zone-5', 'load-zone-1'], '/activity/details': ['detail-zones'], '/health/body-age': ['body-age-contrib-zones45'] },
  52: { '/training': ['entry-a:7'], '/': ['row-entry-a:7'] },
  53: { '/activity/details': ['detail-load', 'detail-duration', 'detail-avg', 'detail-max', 'detail-hr-chart', 'detail-note'], '/training': ['entry-a:7-load'], '/': ['row-entry-a:7-span'] },
  54: { '/activity/details': ['detail-route', 'route-map', 'route-distance', 'route-pace', 'route-elevation', 'route-splits'] },
  55: { '/training/recovery': ['card-hr-recovery', 'hrr-after1', 'hrr-after2', 'hrr-history'], '/training': ['hrr-summary'], '/activity/details': ['detail-hrr'] },
  56: { '/training/steps': ['steps-ring', 'steps-goal-card', 'steps-by-hour', 'steps-best'], '/training': ['steps-card-value'], '/': ['tile-steps-value'], '/week': ['plan-goal-steps'] },
  57: { '/training/steps': ['steps-cadence-brisk', 'steps-cadence-vigorous', 'steps-moving-minutes'] },
  58: { '/training/calories': ['calories-total'], '/training': ['calories-tile'], '/activity/details': ['detail-calories'], '/health/report': ['report-average-calories'] },
  59: { '/training': ['training-active-minutes'], '/health/body-age': ['body-age-contrib-moderateVigorous'] },
  60: { '/band/readings': ['band-status-worn'], '/': ['/@tiles>tile-wearTime-value'] },
  61: { '/you/progress': ['profile-streak'], '/': ['streak-chip'] },
  62: { '/week': ['plan-goals', 'plan-goal-loadDays'], '/': ['card-week', 'week-load'] },
  63: { '/week': ['weekly-report', 'report-verdict', 'report-balance-chart', 'report-row-readiness'] },
  64: { '/week': ['/week@month>monthly-report', '/week@month>report-page-5', '/week@month>report-best-day', '/week@month>report-focus'] },
  65: { '/strength': ['session-2', 'strength-week-count', '/strength/trends>trends-minutes'], '/training': ['training-strength-text'], '/week': ['plan-goal-strength'] },
  66: { '/strength': ['/strength/summary>summary-volume', '/strength/trends>trends-volume-tile'] },
  67: { '/strength': ['/strength/summary>summary-sets', '/strength/summary>summary-reps', '/strength/summary>summary-exercise-lib:bench_press'] },
  68: { '/strength': ['/strength/summary>summary-load', '/strength/summary>summary-load-rows', '/strength/summary>summary-rpe', '/strength/summary>summary-session-load-row'] },
  69: { '/strength/exercise': ['exercise-best', 'exercise-rm', 'exercise-pr-reps', 'exercise-pr-volume'], '/strength': ['/strength/summary>summary-records'] },
  70: { '/strength': ['/strength/summary>summary-load-rows-chest-motion'] },
  71: { '/strength': ['/strength/summary>summary-hr-avg', '/strength/summary>summary-hr-max'] },
  72: { '/strength': ['template-edit-7', 'template-start-7'] },
  73: { '/health/vo2max': ['vo2-card', 'vo2-scale'], '/health': ['health-row-vo2max'], '/health/body-age': ['body-age-contrib-vo2max'] },
  74: { '/health/body-age': ['body-age-cloud', 'body-age-trail', 'body-age-fitness', 'body-age-pheno'], '/health': ['health-row-body-age'], '/you/progress': ['profile-body-age'] },
  75: { '/health/body-age': CONTRIBUTORS },
  76: { '/health/body-age': PILLARS },
  77: { '/health/body-composition': ['body-latest', 'body-chart'], '/health': ['health-row-body'], '/you/edit': ['profile-weight-input'], '/health/report': ['report-average-weight'] },
  78: { '/health/body-composition': ['body-fat', 'body-lean', 'body-bmi', 'body-goal'], '/health/body-age': ['body-age-contrib-leanMass'], '/health/report': ['report-average-bodyFat'] },
  79: { '/you/edit': ['profile-height-input', 'profile-sex', 'profile-birth-input', 'profile-maxhr-input', 'profile-resthr-input', 'zone-table', 'profile-observed-max'] },
  80: { '/health/labs': ['labs-row-glucose', 'labs-status-glucose'], '/health': ['health-row-labs'], '/health/body-age': ['body-age-pheno-glucose'], '/health/report': ['report-lab-glucose'] },
  81: { '/health/biomarker': ['biomarker-chart', 'biomarker-range-card', 'biomarker-linked'], '/health/labs': ['labs-row-glucose'] },
  82: { '/health/labs': ['labs-add'] },
  83: { '/health/cycle': ['cycle-wheel', 'cycle-next-day', 'cycle-average', 'cycle-timeline'], '/health': ['health-row-cycle'], '/health/report': ['/health/report@all>report-section-cycle'] },
  84: { '/health/cycle': ['cycle-link-symptoms'] },
  85: { '/health/cycle': ['cycle-link-pregnancy'] },
  86: { '/journal': ['journal-questions', '/journal@history>trend-calendar'], '/': ['/@quick-add>action-journal'] },
  87: { '/journal': ['journal-add-note', 'journal-voice', '/journal@impacts>journal-note-1'] },
  88: { '/band/readings': ['band-status-battery'], '/': ['battery-percent'] },
  89: { '/band/readings': ['band-status-charging'] },
  90: { '/band/readings': ['band-status-battery-health'] },
  91: { '/band/readings': ['band-status-connection'], '/': ['battery-chip'] },
  92: { '/band/readings': ['band-status-last-sync', 'band-status-waiting'], '/': ['synced-line'] },
  93: { '/band': ['band-hero', '/band/readings>band-status-firmware', '/band/diagnostics@restarts>version-signal'] },
  94: { '/band/readings': ['band-status-wear'] },
  95: { '/band/diagnostics': ['/band/diagnostics@restarts>band-info-restarts', '/band/diagnostics@restarts>band-info-last', '/band/diagnostics@restarts>band-info-reason'], '/band/readings': ['band-status-restarts'] },
  96: { '/band/readings': ['band-status-history'] },
  97: { '/band/readings': ['band-status-signal'] },
  98: { '/band/battery-pack': ['pack-hero', 'pack-charges'], '/band': ['pack-row'] },
  99: { '/band/configuration': ['config-flags', 'config-device', 'snapshot-read'], '/you/developer': ['config-row'] },
  100: { '/band': ['hr-broadcast-status', 'wear-row', 'motion-row'] },
  101: { '/band': ['buzz-find', 'buzz-test'] },
  102: { '/band/raw': ['/band/raw@live>stream-ppg'] },
  103: { '/band/raw': ['/band/raw@live>stream-imu'] },
  104: { '/band/raw': ['/band/raw@data>packet-log', '/band/raw@data>record-raw'] },
  105: { '/band/diagnostics': ['/band/diagnostics@restarts>algo-hrv', '/band/diagnostics@restarts>version-decoder', '/band/diagnostics@restarts>version-schema'] },
  106: { '/band/diagnostics': ['/band/diagnostics@selftest>selftest-run'] },
  107: { '/band/states': ['states-gallery'] },
  108: { '/you/backup': ['privacy-database', 'privacy-raw'] },
  109: { '/you/accuracy': ['accuracy-hero', 'accuracy-result-readiness'] },
  110: { '/you/accuracy': ['accuracy-calculations', 'accuracy-calculation-hrv'] },
  111: { '/you/data': ['import-how', 'import-stored', 'import-stored-counts'] },
  112: { '/you/accuracy': ['accuracy-glossary', 'accuracy-hrv'] },
  113: { '/you/backup': ['data-donate'] },
  114: { '/you/progress': ['profile-level', 'profile-level-chip', 'profile-achievements'] },
  115: { '/you/progress': ['life-nights', 'life-workouts', 'life-steps', 'life-worn'] },
  116: { '/notifications': ['inbox-list', 'inbox-sync:1'], '/': ['bell'] },
  117: { '/you/display': ['setting-row-widgets', 'setting-row-widgetValues'] },
  118: { '/you/connections': ['setting-row-healthConnect', 'setting-row-strava'], '/activity/details': ['strava-upload-card'] },
  119: { '/you/privacy': ['setting-row-localOnly', '/you/privacy/coach>network-feature-coach', '/you/privacy/maps>network-feature-maps', '/you/privacy/labs>network-feature-labs', '/you/privacy/strava>network-feature-strava'] },
  120: { '/coach': ['coach-composer', 'coach-link-history', 'coach-link-memory', 'coach-link-check-in', 'coach-link-settings'], '/': ['coach-pill'] },
  121: {
    '/you/set-aside': ['set-aside-count', 'set-aside-activity-99', 'set-aside-checks'],
    '/training': ['aside-activity-99'],
    '/sleep': ['aside-sleep-1000'],
    '/week': [`week-aside-${coverageLatest.day}`],
  },
  122: { '/you/history': ['history-days', 'history-asleep-count', 'history-readiness-strip', 'history-steps-count'] },
};

/** Section 2: data that had no place before. */
const NEVER_SHOWN: Readonly<Record<number, Places>> = {
  1: { '/health/heart-rate': ['hr-motion-trace'], '/band/raw': ['/band/raw@data>history-movement'] },
  2: { '/health/vital/skin-temperature': ['night-curve-chart'] },
  3: { '/health/vital/hrv': ['night-curve-chart', '/health/vital/hrv@made>method-export'], '/band/raw': ['/band/raw@data>history-rr'] },
  4: { '/band/readings': ['band-events', 'band-event-0'] },
  5: { '/band/raw': ['/band/raw@data>wear-detect-optical-near', '/band/raw@data>wear-detect-optical-ratio', '/band/raw@data>wear-detect-ambient', '/band/raw@data>wear-detect-skin-temp'] },
  6: { '/band/diagnostics': ['/band/diagnostics@console>console-log', '/band/diagnostics@console>console-line-0'] },
  7: { '/health/heart-rate': ['hr-awake'] },
  8: { '/training/target': ['counted-max-hr-value', 'counted-dose-value', 'counted-valid-value'] },
  9: { '/activity/details': ['/activity/details@detected>detail-trigger'] },
  10: { '/band/diagnostics': ['/band/diagnostics@sync>sync-unknown-frames', '/band/diagnostics@sync>sync-clock-offset', '/band/diagnostics@sync>sync-read-page', '/band/diagnostics@sync>sync-write-page', '/band/diagnostics@sync>sync-trim-page'] },
  11: { '/band/raw': ['/band/raw@data>decoded-unused'] },
  12: { '/band/readings': ['band-status-signal'] },
  13: { '/training/calories': ['calories-resting', 'calories-active', 'calories-active-time'] },
  14: { '/stood-out': ['stood-out-headline', 'stood-out-decided'], '/': ['card-stood-out'], '/brief': ['brief-stood-out'] },
  15: { '/band/readings': ['hello-wrist', 'hello-charging', 'hello-broadcast', 'hello-sigproc', 'hello-pcba', 'hello-read'] },
  16: { '/band/readings': ['battery-temp-ambient', 'battery-temp-cell', 'battery-temp-read'] },
  17: { '/health/heart-rate': ['hr-signal-trace', 'hr-signal-share'] },
  18: { '/health/vital/respiratory-rate': ['/health/vital/respiratory-rate@made>certain-breathing'] },
};

/** Section 4: a setting is its row on the page `settingHref` names, unless its control lives on another page. */
const SETTING_PLACES: Readonly<Record<string, string>> = {
  todayLayout: '/you/display>setting-row-todayLayout',
  stealthMode: '/you/display>setting-row-stealthMode',
  testHaptics: '/band>buzz-test',
  findBand: '/band>buzz-find',
  broadcastHeartRate: '/band>hr-on',
  highRateMotion: '/band>motion-toggle',
  syncNow: '/band>sync-button',
  pairBand: '/band>pair-link',
  unpairBand: '/band>danger-entry',
  readConfiguration: '/band/configuration>read-config-button',
  bandFlags: '/band/configuration>config-flags',
  bandDeviceSettings: '/band/configuration>config-device',
  restoreConfiguration: '/band/configuration>snapshot-read',
  shareConfiguration: '/band/configuration>config-share',
  rawSessions: '/band/raw@data>record-raw',
  rawStreams: '/band/raw@live>record-streams',
  selfTest: '/band/diagnostics@selftest>selftest-run',
  importExport: '/you/backup>backup-import',
  importForAccuracy: '/you/data>use-accuracy',
  importForHistory: '/you/data>use-history',
  importFiles: '/you/data>import-choose',
  exportData: '/you/export>export-button',
  donateData: '/you/backup>data-donate',
  networkCoach: '/you/privacy/coach>network-feature-coach',
  networkMaps: '/you/privacy/maps>network-feature-maps',
  networkLabs: '/you/privacy/labs>network-feature-labs',
  networkStrava: '/you/privacy/strava>network-feature-strava',
  healthConnect: '/you/connections>setting-row-healthConnect',
  healthConnectWrite: '/you/health-store>hc-toggle-heartRate',
  healthConnectRead: '/you/health-store>hc-toggle-weight',
  strava: '/you/connections>setting-row-strava',
  calculation: '/help>setting-row-calculation',
  calculationPreview: '/you/accuracy>accuracy-calculation-hrv',
  accuracyReport: '/help>setting-row-accuracyReport',
  glossary: '/help>setting-row-glossary',
  support: '/help>setting-row-support',
  wearLocation: '/band>wear-row',
  name: '/you/edit>profile-name-input',
  sex: '/you/edit>profile-sex',
  height: '/you/edit>profile-height-input',
  weight: '/you/edit>profile-weight-input',
  stepsGoal: '/you/edit>profile-steps-input',
  birthDate: '/you/edit>profile-birth-input',
  maxHeartRate: '/you/edit>profile-maxhr-input',
  restingHeartRate: '/you/edit>profile-resthr-input',
  heartRateZones: '/you/edit>zone-table',
  goals: '/you/edit>profile-goal-health',
  achievements: '/you/achievements>achievements-screen',
  coachEnabled: '/coach/settings>coach-enabled',
  coachSource: '/coach/settings@key>coach-source-key',
  coachApiKey: '/coach/settings@key>coach-key-status',
  coachModel: '/coach/settings@model>coach-model-claude-sonnet-5-5',
  coachTone: '/coach/settings@tone>coach-tone-neutral',
  coachAccess: '/coach/access>coach-access-scores',
  coachDeleteAll: '/coach/settings>coach-delete-all',
  coachMemory: '/coach/memory>coach-memory-toggle',
  coachCheckIn: '/coach/check-in>coach-check-in-toggle',
  coachHistory: '/coach/history>coach-history',
};

/** Old routes that are still the page itself: a sheet, a flow or a record. Each opens from the page the checklist names for it. */
const KEPT: Readonly<Record<string, readonly [from: string, ...press: string[]]>> = {
  '/home/date-picker': ['/', 'day-label'],
  '/home/widgets': ['/you/display', 'setting-row-widgets'],
  '/home/customize': ['/you/display', 'setting-row-todayLayout'],
  '/action-center': ['/', 'btn-add-activity'],
  '/activity/gps': ['/activity/start', 'start-gps=on', 'start-begin'],
  '/activity/live': ['/activity/start', 'start-gps=off', 'start-begin'],
  '/activity/add': ['/training', 'training-add-activity'],
  '/activity/edit': ['/activity/details', 'detail-edit'],
  '/activity/share': ['/activity/details', 'detail-share'],
  '/strength/builder': ['/strength', 'strength-new-template'],
  '/strength/live': ['/strength', 'template-start-7'],
  '/strength/summary': ['/strength', 'session-2'],
  '/strength/trends': ['/strength', 'strength-trends-link'],
  '/health/breathing': ['/health/stress', 'stress-breathing'],
  '/health/irregular-rhythm': ['/health/ecg', 'ecg-rhythm'],
  '/health/bp-calibration': ['/health/blood-pressure@log', 'cuff-add'],
  '/health/symptoms': ['/health/cycle', 'cycle-link-symptoms'],
  '/health/pregnancy': ['/health/cycle', 'cycle-link-pregnancy'],
  '/health/labs-upload': ['/health/labs', 'labs-add'],
  '/health/labs-import': ['/health/labs-upload', 'labs-import-open'],
  '/journal/log': ['/journal', 'journal-add-note'],
  '/journal/customize': ['/journal', 'journal-customize'],
  '/settings/safety-lock': ['/band@paired', 'danger-entry'],
  '/settings/strava': ['/you/connections', 'setting-row-strava'],
  '/settings/calculation': ['/you/accuracy', 'accuracy-calculation-hrv'],
  '/settings/donate-data': ['/you/backup', 'data-donate'],
  '/coach/check-in': ['/coach', 'coach-link-check-in'],
  '/coach/history': ['/coach', 'coach-link-history'],
  '/coach/memory': ['/coach', 'coach-link-memory'],
  '/coach/settings': ['/coach', 'coach-link-settings'],
  '/onboarding/pair': ['/band', 'pair-link'],
};

/** The checklist names the parent; the redirect lands on the sub-page that does the same job. */
const LANDS_ON: Readonly<Record<string, string>> = {
  '/plan/setup': '/week/setup',
};

/** How each destination is reached: the page before it and what is pressed there. Tabs and the bar count as one tap from Today. */
const TABS = ['/sleep', '/training', '/health'];
const REACH: Readonly<Record<string, readonly [from: string, ...press: string[]]>> = {
  '/readiness': ['/', 'ring-readiness'],
  '/brief': ['/', 'card-brief'],
  '/stood-out': ['/', 'card-stood-out'],
  '/help': ['/you', 'you-help'],
  '/notifications': ['/', 'bell'],
  '/week': ['/', 'card-week'],
  '/find': ['/', 'link-all-metrics'],
  '/band': ['/', 'battery-chip'],
  '/you': ['/', 'avatar'],
  '/coach': ['/', 'coach-pill'],
  '/sleep/tonight': ['/', 'tonight-planner'],
  '/sleep/need': ['/sleep', 'link-need'],
  '/sleep/edit': ['/sleep', 'link-edit-sleep'],
  '/journal': ['/readiness', 'link-impacts'],
  '/training/target': ['/training', 'load-target-card'],
  '/training/steps': ['/training', 'steps-card', 'detail-open'],
  '/training/calories': ['/training', 'calories-tile', 'detail-open'],
  '/training/recovery': ['/training', 'hrr-summary'],
  '/activity/details': ['/training', 'entry-a:7'],
  '/activity/start': ['/training', 'load-start'],
  '/strength': ['/training', 'training-strength'],
  '/strength/exercise': ['/strength', 'exercise-lib:bench_press'],
  '/strength/summary': ['/strength', 'session-2'],
  '/strength/trends': ['/strength', 'strength-trends-link'],
  '/health/vital/hrv': ['/health', 'health-vital-hrv'],
  '/health/vital/resting-heart-rate': ['/health', 'health-vital-resting-heart-rate'],
  '/health/vital/respiratory-rate': ['/health', 'health-vital-respiratory-rate'],
  '/health/vital/blood-oxygen': ['/health', 'health-vital-blood-oxygen'],
  '/health/vital/skin-temperature': ['/health', 'health-vital-skin-temperature'],
  '/health/heart-rate': ['/health', 'health-row-heart-rate'],
  '/health/ecg': ['/health', 'health-row-ecg'],
  '/health/blood-pressure': ['/health', 'health-row-blood-pressure'],
  '/health/stress': ['/health', 'health-row-stress'],
  '/health/vo2max': ['/health', 'health-row-vo2max'],
  '/health/body-age': ['/health', 'health-row-body-age'],
  '/health/body-composition': ['/health', 'health-row-body'],
  '/health/labs': ['/health', 'health-row-labs'],
  '/health/cycle': ['/health', 'health-row-cycle'],
  '/health/report': ['/health', 'health-row-report'],
  '/health/biomarker': ['/health/labs', 'labs-row-glucose'],
  '/health/ecg-result': ['/health/ecg', 'ecg-history'],
  '/band/battery-pack': ['/band', 'pack-row'],
  '/band/readings': ['/band', 'readings-row'],
  '/band/diagnostics': ['/band', 'diagnostics-row'],
  '/band/configuration': ['/you/developer', 'config-row'],
  '/band/raw': ['/you/developer', 'raw-row'],
  '/band/states': ['/you/developer', 'states-row'],
  '/you/edit': ['/you', 'profile-edit'],
  '/you/progress': ['/you', 'you-row-progress'],
  '/you/display': ['/you', 'you-row-display'],
  '/you/notifications': ['/you', 'you-row-notifications'],
  '/you/connections': ['/you', 'you-row-connections'],
  '/you/add-ons': ['/you', 'you-row-addons'],
  '/you/privacy': ['/you', 'you-row-privacy'],
  '/you/backup': ['/you', 'you-row-backup'],
  '/you/developer': ['/you', 'you-row-developer'],
  '/coach/settings': ['/you', 'you-row-coach'],
  '/coach/access': ['/coach/settings', 'coach-settings-access'],
  '/you/achievements': ['/you/progress', 'profile-achievements'],
  '/you/accuracy': ['/help', 'setting-row-accuracyReport'],
  '/you/data': ['/you/backup', 'backup-import'],
  '/you/export': ['/you/backup', 'backup-export'],
  '/you/history': ['/you/privacy', 'setting-row-history'],
  '/you/set-aside': ['/you/privacy', 'setting-row-setAside'],
  '/you/health-store': ['/you/connections', 'setting-row-healthConnect'],
  '/settings/terms': ['/help', 'setting-row-glossary'],
};
const THIRD_TAP = [
  '/health/biomarker',
  '/health/ecg-result',
  '/strength/exercise',
  '/strength/summary',
  '/strength/trends',
  '/band/configuration',
  '/band/raw',
  '/band/states',
  '/coach/access',
  '/you/achievements',
  '/you/accuracy',
  '/you/data',
  '/you/export',
  '/you/history',
  '/you/set-aside',
  '/you/health-store',
  '/settings/terms',
];

const DOC = readFileSync(join(__dirname, '..', '..', '..', 'docs', 'coverage.md'), 'utf8').replace(/\r\n/g, '\n');
const APP_DIR = join(__dirname, '..', 'src', 'app');

function section(number: number): string[][] {
  const start = DOC.indexOf(`\n## ${number}. `);
  const end = DOC.indexOf(`\n## ${number + 1}. `);
  return DOC.slice(start, end === -1 ? undefined : end)
    .split('\n')
    .filter((line) => /^\| (\d+|`\/)/.test(line))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
}

function routesIn(cell: string | undefined): string[] {
  return [...(cell ?? '').matchAll(/`(\/[^`]*)`/g)].map((match) => match[1] ?? '');
}

function viewOf(name: string): View {
  const view = VIEWS[name];
  if (view === undefined) throw new Error(`no view ${name}`);
  return view;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await act(async () => new Promise<void>((resolve) => setImmediate(resolve)));
};

function host(view: View): ReactElement {
  const { Screen } = view;
  return withAppData(
    <CoachHost controller={makeController().controller}>
      <Screen />
    </CoachHost>,
    'en',
    { ...coverageData(), ...view.data },
    COVERAGE_NOW_S,
  );
}

function setClock(view: View): void {
  const now = new Date(COVERAGE_NOW_S * 1000);
  if (view.hour !== undefined) now.setHours(view.hour, 0, 0, 0);
  jest.useFakeTimers({ now, doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance', 'hrtime', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'] });
}

async function openView(name: string): Promise<void> {
  const view = viewOf(name);
  setClock(view);
  mockParams = view.params ?? {};
  await render(host(view));
  await settle();
  for (const id of view.press ?? []) {
    await fireEvent.press(screen.getByTestId(id));
    await settle();
  }
}

interface Node {
  props?: { testID?: string };
  children?: readonly (Node | string)[] | null;
}

function collect(node: Node | string | null, ids: Set<string>): void {
  if (node === null || typeof node === 'string') return;
  if (node.props?.testID !== undefined) ids.add(node.props.testID);
  for (const child of node.children ?? []) collect(child, ids);
}

const seen = new Map<string, ReadonlySet<string>>();

async function idsOn(name: string): Promise<ReadonlySet<string>> {
  const known = seen.get(name);
  if (known !== undefined) return known;
  await openView(name);
  const ids = new Set<string>();
  const tree = screen.toJSON() as Node | readonly Node[] | null;
  for (const node of Array.isArray(tree) ? (tree as readonly Node[]) : [tree as Node | null]) collect(node, ids);
  seen.set(name, ids);
  await screen.unmount();
  return ids;
}

interface Place {
  view: string;
  id: string;
}

function placeOf(route: string, entry: string): Place {
  const cut = entry.indexOf('>');
  return cut === -1 ? { view: route, id: entry } : { view: entry.slice(0, cut), id: entry.slice(cut + 1) };
}

async function missingFrom(places: Places): Promise<string[]> {
  const missing: string[] = [];
  for (const [route, entries] of Object.entries(places)) {
    for (const entry of entries) {
      const place = placeOf(route, entry);
      const shown = viewOf(place.view).route;
      if (shown !== route && !shown.startsWith(`${route}/`)) missing.push(`${entry} is on ${shown}, not on ${route}`);
      else if (!(await idsOn(place.view)).has(place.id)) missing.push(`${route}: ${place.id}`);
    }
  }
  return missing;
}

beforeEach(() => {
  mockParams = {};
  mockPush.mockClear();
  mockRedirect.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('section 1: every data point is on its new page and its summaries', () => {
  const rows = section(1);

  it('covers all 122 rows of the checklist', () => {
    expect(rows.map((row) => Number(row[0]))).toEqual(Array.from({ length: 122 }, (_, i) => i + 1));
    expect(Object.keys(DATA).map(Number)).toEqual(rows.map((row) => Number(row[0])));
  });

  it.each(rows.map((row) => [Number(row[0]), row[2] ?? '', routesIn(row[4]), routesIn(row[5])] as const))('%i %s', async (row, _name, homes, also) => {
    const places = DATA[row] ?? {};
    expect(homes.length).toBeGreaterThan(0);
    expect(Object.keys(places).sort()).toEqual([...homes, ...also].sort());
    expect(Object.values(places).every((ids) => ids.length > 0)).toBe(true);
    expect(await missingFrom(places)).toEqual([]);
  }, 20_000);
});

describe('section 2: data that was never shown has a place', () => {
  const rows = section(2);

  it('covers all 16 rows', () => {
    expect(Object.keys(NEVER_SHOWN).map(Number)).toEqual(rows.map((row) => Number(row[0])));
  });

  it.each(rows.map((row) => [Number(row[0]), row[1] ?? ''] as const))('%i %s', async (row) => {
    expect(await missingFrom(NEVER_SHOWN[row] ?? {})).toEqual([]);
  }, 20_000);
});

function routeFile(route: string): string | null {
  const base = route === '/' ? 'index' : route.slice(1);
  return [`${base}.tsx`, `${base}/index.tsx`, `(tabs)/${base}.tsx`].map((file) => join(APP_DIR, file)).find((file) => existsSync(file)) ?? null;
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? routeFiles(full) : [full];
  });
}

const isRedirectFile = (file: string): boolean => /RedirectWithParams|<Redirect\b/.test(readFileSync(file, 'utf8')) && !file.includes(`(tabs)`);

function pathOf(href: Href): string {
  return typeof href === 'string' ? (href.split('?')[0] ?? '') : href.pathname;
}

function targetOf(href: unknown): { pathname: string; params: Record<string, unknown> } {
  if (typeof href === 'object' && href !== null && 'pathname' in href && typeof href.pathname === 'string') {
    const params = 'params' in href && typeof href.params === 'object' && href.params !== null ? { ...href.params } : {};
    return { pathname: href.pathname, params };
  }
  throw new Error(`redirect without a pathname: ${String(href)}`);
}

async function pressThrough(from: string, press: readonly string[]): Promise<string> {
  await openView(from);
  for (const step of press) {
    const [id = '', action] = step.split('=');
    if (action === undefined) await fireEvent.press(screen.getByTestId(id));
    else await fireEvent(screen.getByTestId(id), 'valueChange', action === 'on');
    await settle();
  }
  const pushed: unknown = mockPush.mock.calls[mockPush.mock.calls.length - 1]?.[0];
  const path = typeof pushed === 'string' ? (pushed.split('?')[0] ?? '') : targetOf(pushed).pathname;
  const params = typeof pushed === 'string' ? {} : targetOf(pushed).params;
  return path === '/health/vital/[vital]' ? `/health/vital/${String(params.vital)}` : path;
}

describe('section 3: every old route still opens', () => {
  const rows = section(3).map((row) => ({ old: routesIn(row[0])[0] ?? '', target: routesIn(row[4])[0] ?? '' }));

  it('names a file for every old and new route', () => {
    for (const { old, target } of rows) {
      expect([old, routeFile(old)]).not.toEqual([old, null]);
      expect([target, routeFile(target)]).not.toEqual([target, null]);
    }
  });

  const retired = rows.filter(({ old, target }) => old !== target && KEPT[old] === undefined);
  const kept = rows.filter(({ old }) => KEPT[old] !== undefined);

  it.each(retired)('$old redirects to $target and keeps the query', async ({ old, target }) => {
    const file = routeFile(old) ?? '';
    const { default: Route } = jest.requireActual<{ default: ComponentType }>(file);
    const metric = old.includes('[metric]') ? { metric: 'hrv' } : null;
    mockParams = { day: '2026-11-20', demo: 'kept', ...metric };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledTimes(1);
    const { pathname, params } = targetOf(mockRedirect.mock.calls[0]?.[0]);
    expect(pathname).toBe(LANDS_ON[old] ?? target);
    expect(params).toMatchObject({ day: '2026-11-20', demo: 'kept' });
  });

  it.each(kept)('$old keeps its page inside $target and opens from there', async ({ old }) => {
    const file = routeFile(old) ?? '';
    expect(isRedirectFile(file)).toBe(false);
    const [from, ...press] = KEPT[old] ?? [];
    if (from === undefined) throw new Error(`no way to ${old}`);
    expect(await pressThrough(from, press)).toBe(old);
  }, 20_000);

  it('has no redirect file the checklist does not know', () => {
    const known = new Set(rows.map(({ old }) => routeFile(old)));
    const extra = routeFiles(APP_DIR).filter((file) => file.endsWith('.tsx') && !file.includes('_layout') && isRedirectFile(file) && !known.has(file));
    expect(extra.map((file) => relative(APP_DIR, file))).toEqual([]);
  });
});

describe('section 4: every setting is reachable', () => {
  const rows = section(4);

  it('covers all 79 rows', () => {
    expect([...new Set(SETTINGS_CHECKLIST.map(([row]) => row))]).toEqual(rows.map((row) => Number(row[0])));
  });

  it.each(SETTINGS_CHECKLIST)('%i %s', async (_row, id) => {
    expect(SETTINGS.some((setting) => setting.id === id)).toBe(true);
    const setting = SETTINGS.find((candidate) => candidate.id === id);
    if (setting === undefined) throw new Error(`no setting ${id}`);
    const page = pathOf(settingHref(setting));
    const place = placeOf(page, SETTING_PLACES[id] ?? `${page}>setting-row-${id}`);
    expect([place.id, (await idsOn(place.view)).has(place.id)]).toEqual([place.id, true]);
  }, 20_000);
});

describe('every destination is reached in the stated taps', () => {
  const homes = [...new Set(section(1).flatMap((row) => routesIn(row[4])))].filter((route) => route !== '/' && !TABS.includes(route));

  it('has a way in for every page of the checklist', () => {
    expect(homes.filter((route) => REACH[route] === undefined)).toEqual([]);
  });

  it.each(Object.entries(REACH))('%s', async (route, [from, ...press]) => {
    expect(await pressThrough(from, press)).toBe(route);
  });

  function depth(route: string): number {
    if (route === '/') return 0;
    if (TABS.includes(route)) return 1;
    const way = REACH[route];
    if (way === undefined) throw new Error(`no way to ${route}`);
    return depth(way[0]) + 1;
  }

  it('keeps every metric within two taps of Today, and one record from a list within three', () => {
    for (const route of Object.keys(REACH)) {
      expect([route, depth(route) <= (THIRD_TAP.includes(route) ? 3 : 2)]).toEqual([route, true]);
    }
  });
});
