import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { act, fireEvent, within } from '@testing-library/react-native';
import { router, Stack, useRootNavigationState } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { renderRouter, screen } from 'expo-router/testing-library';
import { BackHandler, Platform, Text } from 'react-native';

import { createFixtureDays } from '@/data/fixtureSource';
import { useSetViewDay, useViewRange } from '@/data/ViewRangeProvider';
import type { RangeKey } from '@/data/viewRange';
import { PageTracker, isTabHref, openTab } from '@/lib/openTab';
import { useRangeParam } from '@/ui/range/useRangeParam';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import TodayScreen from '@/app/(tabs)/index';
import BriefScreen from '@/app/brief';
import VitalScreen from '@/app/health/vital/[vital]';
import LoadTrendsRedirect from '@/app/load/trends';
import ReadinessScreen from '@/app/readiness/index';

const days = createFixtureDays(FIXTURE_NOW);
const latest = days[days.length - 1];
const past = days[days.length - 6];
if (latest === undefined || past === undefined) throw new Error('fixture');
const LATEST = latest.day;
const PAST = past.day;

interface RouteState {
  routes: ReadonlyArray<{ name: string; state?: RouteState }>;
}

let setViewDay: (day: string) => void = () => undefined;
let setViewRange: (range: RangeKey) => void = () => undefined;
let rootState: RouteState | undefined;

function Probe(): null {
  setViewDay = useSetViewDay();
  setViewRange = useViewRange().setRange;
  rootState = useRootNavigationState();
  return null;
}

function tabStub(name: string) {
  return function TabStub() {
    const view = useViewRange();
    const range = useRangeParam(view.range, view.setRange);
    return (
      <Text testID={`stub-${name}`}>
        {name} {view.day} {range}
      </Text>
    );
  };
}

const TREE = {
  _layout: () =>
    withAppData(
      <>
        <PageTracker />
        <Probe />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
        </Stack>
      </>,
      'en',
      { days },
      Math.floor(FIXTURE_NOW.getTime() / 1000),
    ),
  '(tabs)/_layout': () => (
    <Tabs screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="sleep" />
      <Tabs.Screen name="training" />
      <Tabs.Screen name="health" />
    </Tabs>
  ),
  '(tabs)/index': TodayScreen,
  '(tabs)/sleep': tabStub('sleep'),
  '(tabs)/training': tabStub('training'),
  '(tabs)/health': tabStub('health'),
  brief: BriefScreen,
  'readiness/index': ReadinessScreen,
  'health/vital/[vital]': VitalScreen,
  'load/trends': LoadTrendsRedirect,
  'action-center': () => <Text testID="stub-action-center">sheet</Text>,
  'home/date-picker': () => <Text testID="stub-date-picker">sheet</Text>,
};

function routeNames(state: RouteState | undefined): string[] {
  return state === undefined ? [] : state.routes.flatMap((route) => [route.name, ...routeNames(route.state)]);
}

function tabNavigators(): number {
  return routeNames(rootState).filter((name) => name === '(tabs)').length;
}

async function go(step: () => void): Promise<void> {
  await act(async () => step());
}

async function pressOnTop(testID: string): Promise<void> {
  const found = screen.getAllByTestId(testID);
  const target = found[found.length - 1];
  if (target === undefined) throw new Error(testID);
  await act(async () => fireEvent.press(target));
}

async function start(initialUrl = '/'): Promise<void> {
  await renderRouter(TREE, { initialUrl });
  await act(async () => undefined);
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW.getTime());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a page opened from a sheet', () => {
  it('takes the place of the sheet on iOS, which would otherwise cover the page', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    for (const sheet of ['/action-center', '/home/date-picker'] as const) {
      await start();
      await go(() => router.push(sheet));
      await go(() => openTab('/brief?slot=morning'));
      expect(screen).toHavePathname('/brief');
      expect(routeNames(rootState)).not.toContain(sheet.slice(1));
    }
  });

  it('keeps the sheet to come back to on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await start();
    await go(() => router.push('/action-center'));
    await go(() => openTab('/brief?slot=morning'));
    expect(screen).toHavePathname('/brief');
    expect(routeNames(rootState)).toContain('action-center');
  });
});

describe('a link to a tab page keeps one set of tabs', () => {
  it('from a vital page to Today, three times', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await go(() => router.push('/health/vital/hrv'));
      await pressOnTop('vital-also-today');
      expect(screen).toHavePathname('/');
      expect(tabNavigators()).toBe(1);
    }
    expect(router.canGoBack()).toBe(false);
  });

  it('from the brief to Sleep, three times, with the day and range kept', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await go(() => router.push('/brief?slot=morning'));
      await pressOnTop('line-sleep');
      expect(screen).toHavePathname('/sleep');
      expect(screen.getByTestId('stub-sleep')).toHaveTextContent(`sleep ${LATEST} day`);
      expect(tabNavigators()).toBe(1);
    }
  });

  it('from a detail sheet on a page, three times', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await go(() => router.push('/readiness'));
      await pressOnTop('row-sleep');
      await act(async () => fireEvent.press(within(screen.getByTestId('about-sheet')).getByTestId('detail-open')));
      expect(screen).toHavePathname('/sleep');
      expect(screen.getByTestId('stub-sleep')).toHaveTextContent(LATEST, { exact: false });
      expect(tabNavigators()).toBe(1);
    }
  });

  it('from Today itself switches the tab', async () => {
    await start();
    await pressOnTop('ring-sleep');
    expect(screen).toHavePathname('/sleep');
    expect(tabNavigators()).toBe(1);
  });

  it('from an old saved link', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await go(() => router.push('/load/trends'));
      expect(screen).toHavePathname('/training');
      expect(screen.getByTestId('stub-training')).toHaveTextContent('month', { exact: false });
      expect(tabNavigators()).toBe(1);
      await go(() => router.push('/brief'));
    }
  });

  it('from a page opened without any tabs under it', async () => {
    await start('/brief?slot=morning');
    await pressOnTop('line-sleep');
    expect(screen).toHavePathname('/sleep');
    expect(tabNavigators()).toBe(1);
  });

  it('leaves links to other pages on top, so Back returns to the page', async () => {
    await start();
    await go(() => router.push('/readiness'));
    await pressOnTop('row-hrv');
    await act(async () => fireEvent.press(within(screen.getByTestId('about-sheet')).getByTestId('detail-open')));
    expect(screen).toHavePathname('/health/vital/hrv');
    await go(() => router.back());
    expect(screen).toHavePathname('/readiness');
  });
});

describe('hardware Back on a past-day Today', () => {
  it('goes to the latest day, also after coming back from a page', async () => {
    type Handler = Parameters<typeof BackHandler.addEventListener>[1];
    const handlers: Handler[] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      handlers.push(handler);
      return {
        remove: () => {
          handlers.splice(handlers.indexOf(handler), 1);
        },
      };
    });
    await start();
    await go(() => setViewDay(PAST));
    await go(() => router.push('/health/vital/hrv'));
    await pressOnTop('vital-also-today');
    expect(screen.getByTestId('past-day')).toBeTruthy();
    let handled = false;
    await go(() => {
      for (const handler of [...handlers].reverse()) {
        if (handler(new Event('hardwareBackPress') as Parameters<Handler>[0]) === true) {
          handled = true;
          break;
        }
      }
    });
    expect(handled).toBe(true);
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(screen).toHavePathname('/');
  });
});

describe('a repeated link', () => {
  it('opens its day again after the day moved on another tab', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await go(() => router.push('/brief'));
      await go(() => openTab(`/sleep?day=${PAST}`));
      expect(screen.getByTestId('stub-sleep')).toHaveTextContent(PAST, { exact: false });
      await go(() => openTab('/health'));
      await go(() => setViewDay(LATEST));
      expect(screen.getByTestId('stub-health')).toHaveTextContent(LATEST, { exact: false });
    }
  });

  it('opens its range again after another range was chosen', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await go(() => router.push('/brief'));
      await go(() => openTab('/training?range=month'));
      expect(screen.getByTestId('stub-training')).toHaveTextContent('month', { exact: false });
      await go(() => setViewRange('week'));
      expect(screen.getByTestId('stub-training')).toHaveTextContent('week', { exact: false });
    }
  });

  it('opens its day again once a link without a day came between', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await go(() => router.navigate(`/sleep?day=${PAST}`));
      expect(screen.getByTestId('stub-sleep')).toHaveTextContent(PAST, { exact: false });
      await go(() => router.navigate('/sleep'));
      await go(() => setViewDay(LATEST));
    }
  });

  it('ignores a day it cannot read', async () => {
    await start();
    await go(() => router.push('/brief'));
    await go(() => openTab('/sleep?day=nonsense'));
    expect(screen.getByTestId('stub-sleep')).toHaveTextContent(LATEST, { exact: false });
  });
});

describe('tab links', () => {
  it('recognises the four tab pages with or without a query', () => {
    for (const href of ['/', '/?day=2026-11-20', '/sleep', '/sleep?range=week', '/training', '/health'] as const) expect(isTabHref(href)).toBe(true);
    expect(isTabHref({ pathname: '/training', params: { day: '2026-11-20' } })).toBe(true);
    for (const href of ['/sleep/need', '/training/steps', '/health/ecg', '/readiness'] as const) expect(isTabHref(href)).toBe(false);
    expect(isTabHref({ pathname: '/health/vital/[vital]', params: { vital: 'hrv' } })).toBe(false);
  });

  it('no screen pushes or replaces a tab page past openTab', () => {
    const src = join(__dirname, '..', 'src');
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : [];
      });
    const literal = /router\.(?:push|replace|navigate)\(\s*(?:\{\s*pathname:\s*)?['"`]\/(?:sleep|training|health)?(?=['"`?])/;
    const variable = /router\.(?:push|replace|navigate)\(\s*(?:href|to|item\.href|action\.route|targetOf)\b/;
    const offenders = files(src)
      .filter((file) => !file.endsWith(join('lib', 'openTab.ts')))
      .filter((file) => {
        const text = readFileSync(file, 'utf8');
        return literal.test(text) || variable.test(text);
      })
      .map((file) => relative(src, file).replace(/\\/g, '/'));
    expect([...offenders].sort()).toEqual(['app/(tabs)/health.tsx', 'ui/SearchButton.tsx', 'ui/load/LoadEntryRow.tsx']);
  });
});
