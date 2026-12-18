// scripts/perf/seed-fixtures.ts
//
// Deterministically builds fixed SQLite databases (1, 20, and 365 days of
// synthetic band history using invented values only, fixed seed 20261219) plus
// deterministic raw BLE wire-frame byte streams for 1h and 8h.
// Both BEFORE and AFTER benchmark runs use copies of these exact files.
import { mkdirSync, statSync, unlinkSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Profile } from '@openhoop/analytics';
import {
  bindActivityStore,
  openStore,
  recomputeDays,
  saveRoute,
} from '@openhoop/core';
import type { DeviceRow, SampleRow, SyncStateRow } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { encodeBiometric } from '@openhoop/protocol';
import { historySample, simulateSecond } from '@openhoop/sim';

export const PERF_SEED = 20261219;
export const PERF_TZ_OFFSET_S = 3600;
export const PERF_END_S = 1_797_600_000; // Fixed deterministic epoch (2026-12-18T13:20:00Z)
export const PERF_PROFILE: Profile = { maxHr: null, birthYear: 1990, restingHr: null };

export const PERF_DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC:DD:EE:01',
  name: 'PerfBand 5.0',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'PERF0001',
  ownerSince: 0,
  configSnapshot: null,
};

const DAY_S = 86_400;
const BATCH_S = 21_600; // 6 hours per commit batch

function removeIfExists(path: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${path}${suffix}`;
    if (existsSync(p)) unlinkSync(p);
  }
}

export interface FixtureMeta {
  seed: number;
  endS: number;
  tzOffsetS: number;
  databases: Record<string, { days: number; path: string; sizeBytes: number; deviceId: number; firstT: number; lastT: number; dayCount: number; activityCount: number }>;
  streams: Record<string, { frames: number; bytes: number; path: string }>;
}

async function buildDatabase(outPath: string, days: number): Promise<FixtureMeta['databases'][string]> {
  removeIfExists(outPath);
  const startS = PERF_END_S - days * DAY_S;
  const driver = openNodeDriver(outPath);
  const store = await openStore(driver);
  try {
    const device = await store.upsertDevice({ ...PERF_DEVICE, ownerSince: startS });
    const deviceId = device.id;

    // Seed 1Hz samples in 6h batches using @openhoop/sim deterministic physiology.
    for (let t0 = startS; t0 < PERF_END_S; t0 += BATCH_S) {
      const t1 = Math.min(t0 + BATCH_S, PERF_END_S);
      const rows: SampleRow[] = new Array(t1 - t0);
      for (let t = t0; t < t1; t++) {
        rows[t - t0] = historySample(deviceId, t, simulateSecond(PERF_SEED, t));
      }
      const syncState: SyncStateRow = {
        deviceId,
        lastEndToken: null,
        lastSyncAt: PERF_END_S,
        newestSampleT: t1 - 1,
        readPage: null,
        writePage: null,
        trimPage: null,
        totalPages: null,
      };
      await store.commitHistory(rows, { events: [], console: [], syncState });
    }

    // Add deterministic synthetic activities + GPS routes (~1 every 3 days) to exercise Looking Back & exports.
    const actStore = bindActivityStore(driver);
    let activityCount = 0;
    const stepDays = days <= 1 ? 1 : 3;
    for (let d = 0; d < days; d += stepDays) {
      const actStart = startS + d * DAY_S + 11 * 3600;
      const actEnd = actStart + 2_400;
      const saved = await actStore.save(
        {
          deviceId,
          source: 'manual',
          detectedStart: null,
          type: d % 2 === 0 ? 'run' : 'cycle',
          start: actStart,
          end: actEnd,
          paused: [],
          note: `Synthetic workout ${d + 1}`,
        },
        {
          activeS: 2_400,
          load: 10.5,
          loadReason: null,
          zoneSeconds: [200, 500, 900, 600, 200, 0],
          avgHr: 145,
          maxHr: 172,
          hrSeconds: 2_400,
          activeMinutes: null,
        },
        actEnd,
      );
      const points = Array.from({ length: 120 }, (_, i) => ({
        tMs: (actStart + i * 20) * 1000,
        lat: 50.85 + i * 0.0002,
        lon: 4.35 + i * 0.00015,
        altM: 25 + (i % 5),
        accuracyM: 6,
        segment: 0,
      }));
      await saveRoute(driver, saved.id, points);
      activityCount += 1;
    }

    // Recompute all days so daily_metrics, sleeps, sleep_stages, workouts are populated.
    const computed = await recomputeDays(store, {
      deviceId,
      from: startS,
      to: PERF_END_S,
      profile: PERF_PROFILE,
      tzOffsetS: PERF_TZ_OFFSET_S,
    });

    // Checkpoint WAL so the single .db file holds everything cleanly for copy-per-run benchmarks.
    await driver.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    await driver.close();

    const sizeBytes = statSync(outPath).size;
    return {
      days,
      path: outPath,
      sizeBytes,
      deviceId,
      firstT: startS,
      lastT: PERF_END_S - 1,
      dayCount: computed.length,
      activityCount,
    };
  } catch (err) {
    await driver.close();
    throw err;
  }
}

function buildBleStream(outPath: string, seconds: number): { frames: number; bytes: number; path: string } {
  const startS = PERF_END_S - seconds;
  const frames: Uint8Array[] = new Array(seconds);
  let totalBytes = 0;
  for (let i = 0; i < seconds; i++) {
    const unixS = startS + i;
    const sim = simulateSecond(PERF_SEED, unixS);
    const frame = encodeBiometric({
      unixS,
      recordIndex: i,
      heartRate: sim.heartRate,
      rrMs: sim.rrMs,
      stepCounter: sim.stepCounter,
      skinTempC: sim.skinTempC,
      spo2Byte82: sim.spo2Byte82,
      bandState: sim.bandState,
      dynamicAccelG: sim.dynamicAccelG,
    });
    frames[i] = frame;
    totalBytes += frame.length;
  }
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const frame of frames) {
    combined.set(frame, offset);
    offset += frame.length;
  }
  writeFileSync(outPath, combined);
  return { frames: seconds, bytes: totalBytes, path: outPath };
}

function parseArgs(argv: string[]): Record<string, string> {
  const opts: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg?.startsWith('--')) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        opts[arg.slice(2)] = next;
        i += 1;
      } else {
        opts[arg.slice(2)] = 'true';
      }
    }
  }
  return opts;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = resolve(opts['out-dir'] ?? '.perf-fixtures');
  const dayList = (opts['days'] ?? '1,20,365')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  mkdirSync(outDir, { recursive: true });

  const meta: FixtureMeta = {
    seed: PERF_SEED,
    endS: PERF_END_S,
    tzOffsetS: PERF_TZ_OFFSET_S,
    databases: {},
    streams: {},
  };

  for (const days of dayList) {
    const dbPath = join(outDir, `db-${days}d.sqlite`);
    const t0 = performance.now();
    console.log(`[seed-fixtures] generating ${days}d database -> ${dbPath}`);
    const info = await buildDatabase(dbPath, days);
    console.log(
      `[seed-fixtures] ${days}d done in ${((performance.now() - t0) / 1000).toFixed(1)}s: ${(info.sizeBytes / 1e6).toFixed(2)} MB, ${info.dayCount} days, ${info.activityCount} activities`,
    );
    meta.databases[`${days}d`] = info;
  }

  for (const [label, secs] of [
    ['ble-1h', 3_600],
    ['ble-8h', 28_800],
  ] as const) {
    const binPath = join(outDir, `${label}.bin`);
    const info = buildBleStream(binPath, secs);
    console.log(`[seed-fixtures] ${label}: ${info.frames} frames, ${(info.bytes / 1e6).toFixed(2)} MB`);
    meta.streams[label] = info;
  }

  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(meta, null, 2));
  console.log(`[seed-fixtures] manifest written to ${join(outDir, 'manifest.json')}`);
}

if (process.argv[1]?.endsWith('seed-fixtures.ts')) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
