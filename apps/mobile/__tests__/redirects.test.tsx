import { render } from '@testing-library/react-native';
import type { ComponentType } from 'react';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  router: { dismissTo: (href: unknown) => mockRedirect(href) },
  useFocusEffect: (effect: () => void) => effect(),
  useLocalSearchParams: () => mockParams,
  Redirect: ({ href }: { href: unknown }) => {
    mockRedirect(href);
    return null;
  },
}));

import CommunityRedirect from '@/app/community';
import PastDayRedirect from '@/app/day/[day]';
import EveningReviewRedirect from '@/app/home/evening-review';
import MorningBriefRedirect from '@/app/home/morning-brief';
import NotificationsRedirect from '@/app/home/notifications';
import MetricsRedirect from '@/app/health/metrics';
import LoadRedirect from '@/app/load/index';
import LoadTargetRedirect from '@/app/load/target';
import LoadTrendsRedirect from '@/app/load/trends';
import LoadWeekRedirect from '@/app/load/week';
import StepsRedirect from '@/app/steps';
import MoreRedirect from '@/app/more';
import PlanRedirect from '@/app/plan/index';
import PlanMonthlyRedirect from '@/app/plan/monthly-report';
import PlanSetupRedirect from '@/app/plan/setup';
import PlanWeeklyRedirect from '@/app/plan/weekly-report';
import RecoveryRedirect from '@/app/recovery/index';
import RecoveryImpactsRedirect from '@/app/recovery/impacts';
import RecoveryTrendsRedirect from '@/app/recovery/trends';
import JournalInsightsRedirect from '@/app/journal/insights';
import JournalTrendsRedirect from '@/app/journal/trends';
import BandConfigRedirect from '@/app/settings/band-config';
import BatteryPackRedirect from '@/app/settings/battery-pack';
import DeveloperRedirect from '@/app/settings/developer';
import DeviceRedirect from '@/app/settings/device';
import ProfileRedirect from '@/app/profile/index';
import EditProfileRedirect from '@/app/profile/edit';
import AchievementsRedirect from '@/app/profile/achievements';
import AppSettingsRedirect from '@/app/settings/app';
import PrivacyRedirect from '@/app/settings/privacy';
import IntegrationsRedirect from '@/app/settings/integrations';
import ConnectProviderRedirect from '@/app/settings/connect-provider';
import AccuracyRedirect from '@/app/settings/accuracy';
import ImportRedirect from '@/app/settings/import';
import AboutRedirect from '@/app/settings/about';
import SupportRedirect from '@/app/settings/support';
import SelfTestRedirect from '@/app/settings/selftest';
import StatesRedirect from '@/app/settings/states';
import VitalsRedirect from '@/app/health/vitals';
import PillarRedirect from '@/app/health/pillar';
import MetricRedirect from '@/app/recovery/metric/[metric]';
import SleepAlarmRedirect from '@/app/sleep/alarm';
import SleepJetLagRedirect from '@/app/sleep/jet-lag';
import SleepLastNightRedirect from '@/app/sleep/last-night';
import SleepPlannerRedirect from '@/app/sleep/planner';
import SleepTrendsRedirect from '@/app/sleep/trends';

beforeEach(() => {
  mockRedirect.mockClear();
  mockParams = {};
});

describe('retired routes', () => {
  const cases: [string, ComponentType, string][] = [
    ['/load', LoadRedirect, '/training'],
    ['/load/target', LoadTargetRedirect, '/training/target'],
    ['/steps', StepsRedirect, '/training/steps'],
    ['/recovery', RecoveryRedirect, '/readiness'],
    ['/home/notifications', NotificationsRedirect, '/notifications'],
    ['/day/[day]', PastDayRedirect, '/'],
    ['/more', MoreRedirect, '/you'],
    ['/community', CommunityRedirect, '/you'],
    ['/settings/device', DeviceRedirect, '/band'],
    ['/settings/band-config', BandConfigRedirect, '/band/configuration'],
    ['/settings/battery-pack', BatteryPackRedirect, '/band/battery-pack'],
    ['/settings/developer', DeveloperRedirect, '/band/raw'],
    ['/settings/selftest', SelfTestRedirect, '/band/diagnostics'],
    ['/settings/states', StatesRedirect, '/band/diagnostics'],
    ['/health/metrics', MetricsRedirect, '/find'],
    ['/profile', ProfileRedirect, '/you'],
    ['/profile/edit', EditProfileRedirect, '/you/edit'],
    ['/profile/achievements', AchievementsRedirect, '/you/achievements'],
    ['/settings/accuracy', AccuracyRedirect, '/you/accuracy'],
    ['/settings/import', ImportRedirect, '/you/data'],
    ['/plan/setup', PlanSetupRedirect, '/week/setup'],
    ['/health/vitals', VitalsRedirect, '/health'],
  ];

  it.each(cases)('%s redirects and keeps the day', async (_old, Route, target) => {
    mockParams = { day: '2026-11-28' };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: { day: '2026-11-28' } });
  });

  it.each(cases)('%s redirects without a query', async (_old, Route, target) => {
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: {} });
  });
});

describe('the retired metric list', () => {
  it('keeps a search query for Find', async () => {
    mockParams = { q: 'hrv', day: '2026-11-28' };
    await render(<MetricsRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/find', params: { q: 'hrv', day: '2026-11-28' } });
  });
});

describe('retired Readiness and Journal routes that open one range or segment', () => {
  const cases: [string, ComponentType, string, Readonly<Record<string, string>>][] = [
    ['/recovery/trends', RecoveryTrendsRedirect, '/readiness', { range: 'week' }],
    ['/recovery/impacts', RecoveryImpactsRedirect, '/journal', { tab: 'impacts' }],
    ['/journal/insights', JournalInsightsRedirect, '/journal', { tab: 'impacts' }],
    ['/journal/trends', JournalTrendsRedirect, '/journal', { tab: 'history' }],
  ];

  it.each(cases)('%s lands there and keeps the day', async (_old, Route, target, extra) => {
    mockParams = { day: '2026-11-28' };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: { day: '2026-11-28', ...extra } });
  });

  it.each(cases)('%s lands there without a query', async (_old, Route, target, extra) => {
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: { ...extra } });
  });

  it('keeps the behaviour a trends link pointed at', async () => {
    mockParams = { q: 'sauna' };
    await render(<JournalTrendsRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/journal', params: { q: 'sauna', tab: 'history' } });
  });
});

describe('retired settings routes that open one section of You', () => {
  const cases: [string, ComponentType, Readonly<Record<string, string>>][] = [
    ['/settings/app', AppSettingsRedirect, { section: 'general' }],
    ['/settings/privacy', PrivacyRedirect, { section: 'privacy' }],
    ['/settings/integrations', IntegrationsRedirect, { section: 'connections' }],
    ['/settings/connect-provider', ConnectProviderRedirect, { section: 'connections' }],
    ['/settings/about', AboutRedirect, { section: 'about', open: 'about' }],
    ['/settings/support', SupportRedirect, { section: 'about', open: 'support' }],
  ];

  it.each(cases)('%s lands on that section and keeps the query', async (_old, Route, extra) => {
    mockParams = { day: '2026-11-28' };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/you', params: { day: '2026-11-28', ...extra } });
  });

  it.each(cases)('%s lands on that section without a query', async (_old, Route, extra) => {
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/you', params: { ...extra } });
  });
});

describe('retired metric pages open the vital page for the same day', () => {
  const cases: [string, string][] = [
    ['hrv', 'hrv'],
    ['rhr', 'resting-heart-rate'],
    ['resp', 'respiratory-rate'],
    ['spo2', 'blood-oxygen'],
    ['temp', 'skin-temperature'],
  ];

  it.each(cases)('/recovery/metric/%s?day= lands on /health/vital/%s for that day', async (metric, vital) => {
    mockParams = { metric, day: '2026-11-28' };
    await render(<MetricRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/health/vital/[vital]', params: { day: '2026-11-28', vital } });
  });

  it.each(cases)('/recovery/metric/%s without a query lands on /health/vital/%s', async (metric, vital) => {
    mockParams = { metric };
    await render(<MetricRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/health/vital/[vital]', params: { vital } });
  });

  it('an unknown metric lands on Health and keeps the day', async () => {
    mockParams = { metric: 'mood', day: '2026-11-28' };
    await render(<MetricRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/health', params: { day: '2026-11-28' } });
  });
});

describe('the retired pillar screen opens its sheet on Body age', () => {
  const cases: [string, Record<string, string>, Record<string, string>][] = [
    ['/health/pillar', {}, { sheet: 'pillars' }],
    ['/health/pillar?id=recovery', { id: 'recovery' }, { id: 'recovery', sheet: 'pillar' }],
    ['/health/pillar?contributor=zones45', { contributor: 'zones45' }, { contributor: 'zones45', sheet: 'contributor' }],
    ['/health/pillar?id=age', { id: 'age' }, { id: 'age', sheet: 'pillars' }],
  ];

  it.each(cases)('%s keeps its query', async (_old, params, expected) => {
    mockParams = { ...params, day: '2026-11-28' };
    await render(<PillarRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/health/body-age', params: { day: '2026-11-28', ...expected } });
  });

  it.each(cases)('%s without a day', async (_old, params, expected) => {
    mockParams = { ...params };
    await render(<PillarRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/health/body-age', params: expected });
  });
});

describe('retired Load routes that open one range of Training', () => {
  const cases: [string, ComponentType, string][] = [
    ['/load/week', LoadWeekRedirect, 'week'],
    ['/load/trends', LoadTrendsRedirect, 'month'],
  ];

  it.each(cases)('%s opens Training on its range and keeps the day', async (_old, Route, range) => {
    mockParams = { day: '2026-11-28' };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/training', params: { day: '2026-11-28', range } });
  });

  it.each(cases)('%s opens Training on its range without a query', async (_old, Route, range) => {
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/training', params: { range } });
  });
});

describe('retired routes that open a section', () => {
  const cases: [string, ComponentType, string, Record<string, string>][] = [
    ['/sleep/planner', SleepPlannerRedirect, '/sleep/tonight', { section: 'planner' }],
    ['/sleep/alarm', SleepAlarmRedirect, '/sleep/tonight', { section: 'alarm' }],
    ['/sleep/jet-lag', SleepJetLagRedirect, '/sleep/tonight', { section: 'trip' }],
    ['/sleep/last-night', SleepLastNightRedirect, '/sleep', { range: 'day' }],
    ['/sleep/trends', SleepTrendsRedirect, '/sleep', { range: 'week' }],
    ['/home/morning-brief', MorningBriefRedirect, '/brief', { slot: 'morning' }],
    ['/home/evening-review', EveningReviewRedirect, '/brief', { slot: 'evening' }],
    ['/plan', PlanRedirect, '/week', { range: 'week' }],
    ['/plan/weekly-report', PlanWeeklyRedirect, '/week', { range: 'week' }],
    ['/plan/monthly-report', PlanMonthlyRedirect, '/week', { range: 'month' }],
  ];

  it.each(cases)('%s redirects and keeps its query', async (_old, Route, target, extra) => {
    mockParams = { day: '2026-11-28', minutes: '405' };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: { day: '2026-11-28', minutes: '405', ...extra } });
  });

  it.each(cases)('%s redirects without a query', async (_old, Route, target, extra) => {
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: extra });
  });
});
