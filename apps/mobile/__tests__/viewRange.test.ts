import { act, render, renderHook } from '@testing-library/react-native';
import { createContext, createElement, Profiler, useContext, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { AppDataContext } from '@/data/context';
import { createFixtureDays } from '@/data/fixtureSource';
import { effectiveRange, hasPreviousRange, RANGE_KEYS, rangeLabel, rangeWindow, resolveViewDay, stepDay, type RangeKey } from '@/data/viewRange';
import { useViewRange, ViewRangeProvider, type ViewRange } from '@/data/ViewRangeProvider';

import { fixtureAppData } from './support/appData';

type Params = Record<string, string | string[] | undefined>;

let mockParams: Params = {};
const mockSetParams = jest.fn();
const MockTabParams = createContext<Params | null>(null);
const mockRouter = { useTabParams: (): Params => useContext(MockTabParams) ?? mockParams };

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: (params: Record<string, string>) => mockSetParams(params) },
  useLocalSearchParams: () => mockRouter.useTabParams(),
}));

describe('rangeWindow', () => {
  it.each<[RangeKey, string, string, string, number]>([
    ['day', '2026-11-27', '2026-11-27', '2026-11-27', 1],
    ['week', '2026-11-27', '2026-11-23', '2026-11-29', 7],
    ['week', '2026-11-23', '2026-11-23', '2026-11-29', 7],
    ['week', '2026-11-29', '2026-11-23', '2026-11-29', 7],
    ['week', '2026-12-31', '2026-12-28', '2027-01-03', 7],
    ['month', '2026-11-27', '2026-11-01', '2026-11-30', 30],
    ['month', '2026-12-31', '2026-12-01', '2026-12-31', 31],
    ['month', '2027-02-14', '2027-02-01', '2027-02-28', 28],
    ['month', '2028-02-14', '2028-02-01', '2028-02-29', 29],
    ['6m', '2026-11-27', '2026-06-01', '2026-11-30', 183],
    ['6m', '2026-03-31', '2025-10-01', '2026-03-31', 182],
    ['6m', '2028-03-01', '2027-10-01', '2028-03-31', 183],
    ['year', '2026-11-27', '2025-12-01', '2026-11-30', 365],
    ['year', '2028-12-01', '2028-01-01', '2028-12-31', 366],
  ])('%s around %s runs %s to %s', (range, day, from, to, days) => {
    expect(rangeWindow(day, range)).toEqual({ from, to, days });
  });
});

describe('stepDay', () => {
  it.each<[RangeKey, string, -1 | 1, string]>([
    ['day', '2026-11-27', -1, '2026-11-26'],
    ['day', '2026-12-31', 1, '2027-01-01'],
    ['week', '2026-11-27', -1, '2026-11-20'],
    ['week', '2026-11-27', 1, '2026-12-04'],
    ['month', '2026-11-27', -1, '2026-10-27'],
    ['month', '2026-03-31', -1, '2026-02-28'],
    ['month', '2028-03-31', -1, '2028-02-29'],
    ['month', '2026-12-15', 1, '2027-01-15'],
    ['6m', '2026-11-27', -1, '2026-05-27'],
    ['6m', '2026-08-31', 1, '2027-02-28'],
    ['year', '2028-02-29', -1, '2027-02-28'],
    ['year', '2026-11-27', 1, '2027-11-27'],
  ])('%s from %s by %i lands on %s', (range, day, direction, expected) => {
    expect(stepDay(day, range, direction)).toBe(expected);
  });
});

describe('the All range', () => {
  it('runs from the first recorded day to the chosen day and never steps', () => {
    expect(rangeWindow('2026-03-10', 'all', '2026-01-01')).toEqual({ from: '2026-01-01', to: '2026-03-10', days: 69 });
    expect(rangeWindow('2026-03-10', 'all')).toEqual({ from: '2026-03-10', to: '2026-03-10', days: 1 });
    expect(rangeWindow('2026-03-10', 'all', '2026-04-01')).toEqual({ from: '2026-03-10', to: '2026-03-10', days: 1 });
    expect(stepDay('2026-03-10', 'all', -1)).toBe('2026-03-10');
    expect(hasPreviousRange('all')).toBe(false);
    expect(hasPreviousRange('6m')).toBe(true);
    expect(rangeLabel(rangeWindow('2026-03-10', 'all', '2025-11-01'), 'all', 'en')).toBe('Nov 2025 – Mar 2026');
  });
});

describe('effectiveRange', () => {
  it.each<[readonly RangeKey[], RangeKey | null, RangeKey, RangeKey]>([
    [RANGE_KEYS, null, 'day', 'day'],
    [RANGE_KEYS, 'year', 'day', 'year'],
    [RANGE_KEYS, null, 'month', 'month'],
    [RANGE_KEYS, 'week', 'month', 'week'],
    [['week', 'month'], null, 'day', 'week'],
    [['week', 'month'], 'year', 'day', 'week'],
    [['week', 'month'], 'year', 'month', 'month'],
    [['week', 'month'], 'month', 'week', 'month'],
    [['day'], 'year', 'day', 'day'],
    [['day'], 'week', 'month', 'day'],
  ])('offered %j, chosen %s, default %s gives %s', (ranges, chosen, defaultRange, expected) => {
    expect(effectiveRange(ranges, chosen, defaultRange)).toBe(expected);
  });
});

describe('resolveViewDay', () => {
  const days = ['2026-11-20', '2026-11-21', '2026-11-23'];

  it('keeps a known day', () => {
    expect(resolveViewDay('2026-11-21', days, '2026-11-29')).toBe('2026-11-21');
  });

  it('keeps a gap day inside the recorded span', () => {
    expect(resolveViewDay('2026-11-22', days, '2026-11-29')).toBe('2026-11-22');
  });

  it.each(['nonsense', '2026-02-30', '2031-01-01', '2020-01-01'])('falls back to the latest day with data for %s', (requested) => {
    expect(resolveViewDay(requested, days, '2026-11-29')).toBe('2026-11-23');
  });

  it('falls back to the calendar day when there is no data', () => {
    expect(resolveViewDay(null, [], '2026-11-29')).toBe('2026-11-29');
    expect(resolveViewDay('2026-11-20', [], '2026-11-29')).toBe('2026-11-29');
  });
});

describe('useViewRange', () => {
  const NOW = new Date('2026-11-29T12:00:00');
  const fixtureDays = createFixtureDays(new Date('2026-11-29T12:00:00Z'));
  const latest = fixtureDays[fixtureDays.length - 1]?.day ?? '';
  const appData = fixtureAppData('en', { days: fixtureDays });

  function wrapper({ children }: { children: ReactNode }) {
    return createElement(AppDataContext.Provider, { value: appData }, createElement(ViewRangeProvider, null, children));
  }

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    mockParams = {};
    mockSetParams.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('defaults to the latest day with data on the Day range', async () => {
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    expect(latest).toBe('2026-11-29');
    expect(result.current.day).toBe(latest);
    expect(result.current.range).toBe('day');
    expect(result.current.isLatest).toBe(true);
    expect(result.current.window).toEqual({ from: latest, to: latest, days: 1 });
  });

  it('opens on the ?day= param', async () => {
    mockParams = { day: '2026-11-27' };
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    expect(result.current.day).toBe('2026-11-27');
    expect(result.current.isLatest).toBe(false);
  });

  it('falls back to the latest day with data for an unknown ?day=', async () => {
    mockParams = { day: '2031-04-01' };
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    expect(result.current.day).toBe(latest);
    mockParams = { day: '../../etc' };
    const second = await renderHook(() => useViewRange(), { wrapper });
    expect(second.result.current.day).toBe(latest);
  });

  it('carries the day and range across a tab switch', async () => {
    const hook = await renderHook(({ tab }: { tab: string }) => ({ tab, view: useViewRange() }), { wrapper, initialProps: { tab: 'sleep' } });
    mockParams = { day: '2026-11-27' };
    await hook.rerender({ tab: 'sleep' });
    expect(hook.result.current.view.day).toBe('2026-11-27');
    await act(async () => hook.result.current.view.setRange('week'));

    mockParams = {};
    await hook.rerender({ tab: 'training' });
    expect(hook.result.current.view.day).toBe('2026-11-27');
    expect(hook.result.current.view.range).toBe('week');
    expect(hook.result.current.view.window).toEqual({ from: '2026-11-23', to: '2026-11-29', days: 7 });
  });

  it('lets a later step win over the param that opened the screen', async () => {
    mockParams = { day: '2026-11-27' };
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    await act(async () => result.current.setDay('2026-11-25'));
    expect(result.current.day).toBe('2026-11-25');
    expect(mockSetParams).toHaveBeenCalledWith({ day: '2026-11-25' });
  });

  it('leaves the params alone on a screen opened without ?day=', async () => {
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    await act(async () => result.current.setDay('2026-11-25'));
    expect(result.current.day).toBe('2026-11-25');
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it('never moves past the latest day with data', async () => {
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    await act(async () => result.current.setDay('2026-12-04'));
    expect(result.current.day).toBe(latest);
    expect(result.current.isLatest).toBe(true);
  });

  it('resets to the new today at local midnight', async () => {
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    await act(async () => result.current.setDay('2026-11-26'));
    await act(async () => jest.advanceTimersByTime(11 * 3_600_000));
    expect(result.current.day).toBe('2026-11-26');
    await act(async () => jest.advanceTimersByTime(3_600_000 + 1_000));
    expect(result.current.day).toBe(latest);
    expect(result.current.isLatest).toBe(true);
  });
});

describe('the effective range of a screen', () => {
  const appData = fixtureAppData('en', { days: createFixtureDays(new Date('2026-11-29T12:00:00Z')) });

  function wrapper({ children }: { children: ReactNode }) {
    return createElement(AppDataContext.Provider, { value: appData }, createElement(ViewRangeProvider, null, children));
  }

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-11-29T12:00:00') });
    mockParams = {};
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('uses the first offered range when nothing is chosen', async () => {
    const { result } = await renderHook(() => useViewRange({ ranges: ['week', 'month'] }), { wrapper });
    expect(result.current.range).toBe('week');
    expect(result.current.window).toEqual({ from: '2026-11-23', to: '2026-11-29', days: 7 });
  });

  it('falls back where the chosen range is not offered and keeps the choice on a full screen', async () => {
    const { result } = await renderHook(
      () => ({
        full: useViewRange(),
        subset: useViewRange({ ranges: ['week', 'month'] }),
        subsetWithDefault: useViewRange({ ranges: ['week', 'month'], defaultRange: 'month' }),
      }),
      { wrapper },
    );
    await act(async () => result.current.full.setRange('year'));
    expect(result.current.subset.range).toBe('week');
    expect(result.current.subset.window.days).toBe(7);
    expect(result.current.subsetWithDefault.range).toBe('month');
    expect(result.current.subsetWithDefault.window.days).toBe(30);
    expect(result.current.full.range).toBe('year');
    expect(result.current.full.window.days).toBe(365);
  });

  it('opens on the screen default until the user picks, then follows the pick on every screen', async () => {
    const { result } = await renderHook(() => ({ health: useViewRange({ defaultRange: 'month' }), other: useViewRange() }), { wrapper });
    expect(result.current.health.range).toBe('month');
    expect(result.current.health.window).toEqual({ from: '2026-11-01', to: '2026-11-30', days: 30 });
    expect(result.current.other.range).toBe('day');
    await act(async () => result.current.health.setRange('week'));
    expect(result.current.health.range).toBe('week');
    expect(result.current.other.range).toBe('week');
  });

  it('reports day on a single-range screen whatever is chosen', async () => {
    const { result } = await renderHook(() => ({ full: useViewRange(), today: useViewRange({ ranges: ['day'] }) }), { wrapper });
    for (const range of RANGE_KEYS) {
      await act(async () => result.current.full.setRange(range));
      expect(result.current.today.range).toBe('day');
      expect(result.current.today.window.days).toBe(1);
    }
  });
});

describe('syncing the view day', () => {
  const appData = fixtureAppData('en', { days: createFixtureDays(new Date('2026-11-29T12:00:00Z')) });
  const seen: Record<string, ViewRange> = {};

  function Tab({ params, children }: { params: Params; children?: ReactNode }) {
    return createElement(MockTabParams.Provider, { value: params }, children);
  }

  function Probe({ name }: { name: string }) {
    seen[name] = useViewRange();
    return null;
  }

  function PathDay() {
    useViewRange();
    return null;
  }

  function App({ children }: { children: ReactNode }) {
    return createElement(AppDataContext.Provider, { value: appData }, createElement(ViewRangeProvider, null, children));
  }

  function view(name: string): ViewRange {
    const found = seen[name];
    if (found === undefined) throw new Error(`no view for ${name}`);
    return found;
  }

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-11-29T12:00:00') });
    mockParams = {};
    mockSetParams.mockClear();
    for (const name of Object.keys(seen)) delete seen[name];
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('applies the path day to the other screens', async () => {
    await render(
      createElement(
        App,
        null,
        createElement(Tab, { params: { day: '2026-11-26' } }, createElement(PathDay)),
        createElement(Tab, { params: {} }, createElement(Probe, { name: 'other' })),
      ),
    );
    expect(view('other').day).toBe('2026-11-26');
  });

  it('keeps a step on the focused tab when a hidden tab still holds a stale ?day=', async () => {
    const tree = (focused: Params) =>
      createElement(
        App,
        null,
        createElement(Tab, { params: { day: '2026-11-20' } }, createElement(Probe, { name: 'hidden' })),
        createElement(Tab, { params: focused }, createElement(Probe, { name: 'focused' })),
      );
    const screen = await render(tree({ day: '2026-11-27' }));
    expect(view('focused').day).toBe('2026-11-27');
    expect(view('hidden').day).toBe('2026-11-27');

    await act(async () => view('focused').setDay('2026-11-25'));
    expect(mockSetParams).toHaveBeenLastCalledWith({ day: '2026-11-25' });
    await screen.rerender(tree({ day: '2026-11-25' }));
    expect(view('focused').day).toBe('2026-11-25');
    expect(view('hidden').day).toBe('2026-11-25');
  });

  it('does not update the store when the same day is applied again', async () => {
    let commits = 0;
    const counted = ({ children }: { children: ReactNode }) =>
      createElement(
        Profiler,
        {
          id: 'view-range',
          onRender: () => {
            commits += 1;
          },
        },
        createElement(App, null, children),
      );
    const { result } = await renderHook(() => useViewRange(), { wrapper: counted });
    await act(async () => result.current.setDay('2026-11-27'));
    await act(async () => result.current.setDay('2026-11-27'));
    const settled = commits;
    await act(async () => result.current.setDay('2026-11-27'));
    await act(async () => result.current.setDay('2026-11-27'));
    expect(result.current.day).toBe('2026-11-27');
    expect(commits).toBe(settled);
  });

  it('goes back to the latest day when the app comes back after midnight', async () => {
    const listeners: Array<(state: AppStateStatus) => void> = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: () => undefined };
    });
    const { result } = await renderHook(() => useViewRange(), { wrapper: App });
    await act(async () => result.current.setDay('2026-11-28'));
    expect(result.current.day).toBe('2026-11-28');

    jest.setSystemTime(new Date('2026-11-30T07:15:00'));
    await act(async () => listeners.forEach((listener) => listener('background')));
    expect(result.current.day).toBe('2026-11-28');
    await act(async () => listeners.forEach((listener) => listener('active')));
    expect(result.current.day).toBe('2026-11-29');
    expect(result.current.isLatest).toBe(true);
  });
});
