import { act, renderHook } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';

import { AppDataContext } from '@/data/context';
import { createFixtureDays } from '@/data/fixtureSource';
import { rangeWindow, resolveViewDay, stepDay, type RangeKey } from '@/data/viewRange';
import { useViewRange, ViewRangeProvider } from '@/data/ViewRangeProvider';

import { fixtureAppData } from './support/appData';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockSetParams = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), setParams: (params: Record<string, string>) => mockSetParams(params) },
  useLocalSearchParams: () => mockParams,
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
    expect(result.current.isToday).toBe(true);
    expect(result.current.window).toEqual({ from: latest, to: latest, days: 1 });
  });

  it('opens on the ?day= param', async () => {
    mockParams = { day: '2026-11-27' };
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    expect(result.current.day).toBe('2026-11-27');
    expect(result.current.isToday).toBe(false);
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
    expect(result.current.isToday).toBe(true);
  });

  it('resets to the new today at local midnight', async () => {
    const { result } = await renderHook(() => useViewRange(), { wrapper });
    await act(async () => result.current.setDay('2026-11-26'));
    await act(async () => jest.advanceTimersByTime(11 * 3_600_000));
    expect(result.current.day).toBe('2026-11-26');
    await act(async () => jest.advanceTimersByTime(3_600_000 + 1_000));
    expect(result.current.day).toBe(latest);
    expect(result.current.isToday).toBe(true);
  });
});
