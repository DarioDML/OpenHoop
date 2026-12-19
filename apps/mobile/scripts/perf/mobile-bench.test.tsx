import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { SqlDriver, SqlValue } from '@openhoop/core';
import { bindActivityStore, openStore, recomputeDays, saveRoute } from '@openhoop/core';
import { DAY_RECORD_VERSION, SAMPLE_DECODER_VERSION } from '@openhoop/core/versions';
import { openNodeDriver } from '@openhoop/core/node';
import { historySample, simulateSecond } from '@openhoop/sim';
import { act, render } from '@testing-library/react-native';
import React, { useSyncExternalStore } from 'react';

import { AppController } from '@/data/controller';
import { AppDataContext, LiveDataContext, useAppData, useLive } from '@/data/context';
import { loadLookBackInput } from '@/data/lookBack/loader';
import { SETTING_KEYS } from '@/data/settingsCodec';
import type { SmartWakeScheduler } from '@/lib/smartWakeNative';
import StrengthLiveScreen from '@/app/strength/live';
import { fixtureStrengthActions, withAppData } from '../../__tests__/support/appData';

jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('../../__tests__/support/nodeSha256'));
jest.mock('react-native-ble-manager', () => ({ __esModule: true, default: {}, BleScanMode: {}, BleState: {}, ConnectionPriority: {} }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockOpenAppStore = jest.fn();
jest.mock('@/data/appStore', () => ({
  openAppStore: () => mockOpenAppStore() as unknown,
  keptFiles: () => [],
  keptShelf: () => ({ names: () => [], bytes: () => 0, remove: () => undefined, take: async () => undefined }),
}));

const PHONE_WITH_ALARMS: SmartWakeScheduler = {
  available: () => true,
  schedule: () => true,
  rearm: () => undefined,
  cancel: () => undefined,
  batteryOptimised: () => false,
  openBatterySettings: () => true,
};

interface QueryStats {
  exec: number;
  run: number;
  all: number;
  transactions: number;
  total: number;
  reset: () => void;
}

function wrapCountingDriver(inner: SqlDriver): { driver: SqlDriver; stats: QueryStats } {
  const stats: QueryStats = {
    exec: 0,
    run: 0,
    all: 0,
    transactions: 0,
    total: 0,
    reset() {
      this.exec = 0;
      this.run = 0;
      this.all = 0;
      this.transactions = 0;
      this.total = 0;
    },
  };
  const wrapExec = (ex: Pick<SqlDriver, 'exec' | 'run' | 'all'>): Pick<SqlDriver, 'exec' | 'run' | 'all'> => ({
    exec: async (sql: string) => {
      stats.exec += 1;
      stats.total += 1;
      return ex.exec(sql);
    },
    run: async (sql: string, params?: SqlValue[]) => {
      stats.run += 1;
      stats.total += 1;
      return ex.run(sql, params);
    },
    all: async <T extends Record<string, SqlValue> = Record<string, SqlValue>>(sql: string, params?: SqlValue[]) => {
      stats.all += 1;
      stats.total += 1;
      return ex.all<T>(sql, params);
    },
  });
  const driver: SqlDriver = {
    ...wrapExec(inner),
    transaction: async <T,>(fn: (tx: SqlDriver) => Promise<T>) => {
      stats.transactions += 1;
      return inner.transaction((tx) => fn({ ...wrapExec(tx), transaction: tx.transaction, close: tx.close }));
    },
    close: () => inner.close(),
  };
  return { driver, stats };
}

const DAY_S = 86_400;
const END_S = 1_797_600_000;

async function buildMemoryDbWithDays(days: number): Promise<{ driver: SqlDriver; stats: QueryStats; deviceId: number }> {
  const raw = openNodeDriver(':memory:');
  const { driver, stats } = wrapCountingDriver(raw);
  const store = await openStore(driver);
  const startS = END_S - days * DAY_S;
  const device = await store.upsertDevice({
    bleId: 'AA:BB:CC:DD:EE:01',
    name: 'PerfBand',
    model: '5.0',
    firmware: '50.43.2.0',
    serial: 'PERF1',
    ownerSince: startS,
    configSnapshot: null,
  });

  // For fast Jest memory setup: generate 1 real day of samples + clone DayRecords for multi-day controller tests
  const sampleRows = [];
  for (let s = 0; s < DAY_S; s++) {
    const t = END_S - DAY_S + s;
    sampleRows.push(historySample(device.id, t, simulateSecond(20261219, t)));
  }
  await store.insertSamples(sampleRows);
  const [template] = await recomputeDays(store, {
    deviceId: device.id,
    from: END_S - DAY_S,
    to: END_S,
    profile: { maxHr: null, birthYear: 1990, restingHr: null },
    tzOffsetS: 3600,
  });
  if (!template) throw new Error('missing template day');

  // Populate `days` realistic DayRecords and ~days/3 activities with GPS routes
  const actStore = bindActivityStore(driver);
  for (let d = 0; d < days; d++) {
    const dayStart = startS + d * DAY_S;
    const dayStr = new Date((dayStart + 3600) * 1000).toISOString().slice(0, 10);
    await store.replaceDay({
      ...template,
      day: dayStr,
      start: dayStart,
      end: dayStart + DAY_S,
    });
    if (d % 3 === 0) {
      const saved = await actStore.save(
        {
          deviceId: device.id,
          source: 'manual',
          detectedStart: null,
          type: 'run',
          start: dayStart + 36_000,
          end: dayStart + 38_400,
          paused: [],
          note: null,
        },
        {
          activeS: 2_400,
          load: 10,
          loadReason: null,
          zoneSeconds: [200, 500, 900, 600, 200, 0],
          avgHr: 145,
          maxHr: 170,
          hrSeconds: 2_400,
          activeMinutes: null,
        },
        dayStart + 38_400,
      );
      await saveRoute(
        driver,
        saved.id,
        Array.from({ length: 60 }, (_, i) => ({
          tMs: (dayStart + 36_000 + i * 40) * 1000,
          lat: 50.85 + i * 0.0002,
          lon: 4.35 + i * 0.00015,
          altM: 25,
          accuracyM: 6,
          segment: 0,
        })),
      );
    }
  }
  await store.setSetting(SETTING_KEYS.dataSource, 'band');
  await store.setSetting('samples.decoderVersion', String(SAMPLE_DECODER_VERSION));
  await store.setSetting('days.recordVersion', String(DAY_RECORD_VERSION));
  stats.reset();
  return { driver, stats, deviceId: device.id };
}

const realSetInterval = global.setInterval;
const timers: ReturnType<typeof setInterval>[] = [];

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  jest.spyOn(global, 'setInterval').mockImplementation(((run: () => void, ms?: number) => {
    const t = realSetInterval(run, ms);
    timers.push(t);
    return t;
  }) as typeof setInterval);
});

afterEach(() => {
  for (const t of timers.splice(0)) clearInterval(t);
  jest.restoreAllMocks();
});

describe('OpenHoop mobile deterministic perf measurements', () => {
  it('measures startOnce, refreshDays, Looking Back N+1 routes, context fan-out, and StrengthLive timer renders', async () => {
    const metrics: Record<string, { unit: string; historyDays: number | null; lowerIsBetter: boolean; samples: number[]; p50: number }> = {};
    const record = (key: string, values: number[], unit: string, historyDays: number | null = null): void => {
      const sorted = [...values].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const p50 = sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
      metrics[key] = { unit, historyDays, lowerIsBetter: true, samples: values.map((v) => Math.round(v * 1000) / 1000), p50: Math.round(p50 * 1000) / 1000 };
    };

    // 1. Controller startOnce & refreshDays across 1d, 20d, 365d
    for (const days of [1, 20, 365]) {
      const { driver, stats } = await buildMemoryDbWithDays(days);
      const store = await openStore(driver);
      stats.reset();
      mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'perf.db', key: new Uint8Array(32), restoreUndone: false });

      const startTimes: number[] = [];
      let startQueries = 0;
      let lastController: AppController | null = null;
      for (let i = 0; i < 5; i++) {
        stats.reset();
        const ctrl = new AppController(undefined, undefined, undefined, PHONE_WITH_ALARMS);
        const t0 = performance.now();
        await ctrl.start();
        startTimes.push(performance.now() - t0);
        startQueries = stats.total;
        lastController = ctrl;
      }
      record(`mobile.startOnce_ms_${days}d`, startTimes, 'ms', days);
      record(`mobile.startOnce_sql_queries_${days}d`, [startQueries], 'queries', days);

      // Measure Looking Back routeFor query count (cold cache per unique activity id)
      if (lastController) {
        const snap = lastController.getSnapshot();
        const actStore = bindActivityStore(driver);
        const activities = await actStore.list(snap.days[0]?.deviceId ?? 1);
        let routeReads = 0;
        const tLb0 = performance.now();
        await loadLookBackInput(
          {
            days: snap.days,
            activities: activities.map((a, idx) => ({ ...a, updatedAt: a.updatedAt + days * 1000 + idx })),
            strength: snap.strength.sessions,
            vendor: { cycles: [], sleeps: [], workouts: [], journal: [] },
            hcSteps: [],
          },
          async (id) => {
            routeReads += 1;
            return lastController?.getAppData().routeFor(id) ?? [];
          },
        );
        const lbMs = performance.now() - tLb0;
        record(`mobile.lookingBack_route_queries_${days}d`, [routeReads], 'queries', days);
        record(`mobile.lookingBack_load_ms_${days}d`, [lbMs], 'ms', days);
      }
      await driver.close();
    }

    // 2. Context render fan-out: 40 subscribers on useAppData() vs live HR tick
    {
      const { driver } = await buildMemoryDbWithDays(1);
      const store = await openStore(driver);
      mockOpenAppStore.mockResolvedValue({ store, driver, databaseName: 'perf.db', key: new Uint8Array(32), restoreUndone: false });
      const ctrl = new AppController(undefined, undefined, undefined, PHONE_WITH_ALARMS);
      await ctrl.start();

      let appDataRenders = 0;
      let liveRenders = 0;
      function AppSub({ idx }: { idx: number }) {
        useAppData();
        appDataRenders += 1;
        return React.createElement('Text', { key: idx }, String(idx));
      }
      function LiveSub() {
        useLive();
        liveRenders += 1;
        return React.createElement('Text', null, 'live');
      }
      function Harness() {
        const value = useSyncExternalStore(ctrl.subscribe, ctrl.getAppData);
        return React.createElement(
          LiveDataContext.Provider,
          { value: ctrl },
          React.createElement(
            AppDataContext.Provider,
            { value },
            Array.from({ length: 40 }, (_, i) => React.createElement(AppSub, { key: i, idx: i })),
            React.createElement(LiveSub, null),
          ),
        );
      }

      const view = await render(React.createElement(Harness));
      await act(async () => {
        await Promise.resolve();
      });
      appDataRenders = 0;
      liveRenders = 0;

      // Trigger a single non-live snapshot update
      await act(async () => {
        await ctrl.getAppData().updateSettings({ units: 'imperial' });
      });
      record('mobile.context_fanout_renders_per_patch', [appDataRenders], 'renders', null);
      record('mobile.context_live_renders_per_nonlive_patch', [liveRenders], 'renders', null);
      view.unmount();
      await driver.close();
    }

    // 3. StrengthLiveScreen timer renders over 60 simulated seconds
    {
      jest.useFakeTimers();
      let strengthRenders = 0;
      const Wrapped = withAppData(
        React.createElement(
          React.Profiler,
          {
            id: 'strength-live',
            onRender: () => {
              strengthRenders += 1;
            },
          },
          React.createElement(StrengthLiveScreen),
        ),
        'en',
        {
          strengthActions: fixtureStrengthActions(),
          strength: {
            customExercises: [],
            templates: [],
            sessions: [
              {
                id: 1,
                templateId: null,
                name: 'Push',
                day: '2026-12-18',
                startedAt: Math.floor(Date.now() / 1000) - 120,
                endedAt: null,
                sessionRpe: null,
                motionCursor: null,
                tombstones: [],
                exercises: [{ id: 1, sessionId: 1, position: 0, exerciseKey: 'lib:bench_press', exerciseName: 'Bench press', muscle: 'chest', sets: 3, reps: 8, weightKg: 80 }],
                sets: [],
              },
            ],
          },
        },
      );
      const rendered = await render(Wrapped);
      strengthRenders = 0;
      act(() => {
        jest.advanceTimersByTime(60_000);
      });
      record('mobile.strength_live_renders_per_60s', [strengthRenders], 'renders', null);
      rendered.unmount();
      jest.useRealTimers();
    }

    const outFile = process.env.MOBILE_BENCH_OUT;
    if (outFile) {
      const p = resolve(outFile);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, `${JSON.stringify({ at: new Date().toISOString(), metrics }, null, 2)}\n`);
    }
    expect(existsSync(outFile ?? __filename)).toBe(true);
    expect(Object.keys(metrics).length).toBeGreaterThan(5);
  }, 180_000);
});
