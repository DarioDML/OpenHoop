/**
 * How fast stored history is recalculated, on seeded synthetic data:
 *
 *   npx tsx packages/sim/bench/bulkRecompute.ts [--days 30] [--runs 5] [--seed 42] [--db file] [--out file]
 *
 * The readings are generated once, before the clock starts. Every run is a fresh process that recalculates all days and
 * writes them, so its peak memory is its own. `--db` keeps the seeded database, to time two versions on the same input;
 * the seed in the report is then the one it was made with.
 * A year takes a few minutes to generate and 1.9 GB of disk, so 30 days is the default.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Profile } from '@openhoop/analytics';
import { openStore, recomputeDays } from '@openhoop/core';
import type { SampleRow } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { historySample, simulateSecond } from '../src/index';

const DAY_S = 86_400;
const TZ_S = 3_600;
const END_S = 1_781_524_800; // 2026-06-15T12:00:00Z
const SEED_BATCH_S = 21_600;
const DEFAULT_SEED = 42;
const PROFILE: Profile = { maxHr: 190, birthYear: 1995, restingHr: null };

interface RunResult {
  days: number;
  ms: number;
  peakRssMb: number;
}

function isRunResult(value: unknown): value is RunResult {
  return typeof value === 'object' && value !== null && ['days', 'ms', 'peakRssMb'].every((key) => typeof Reflect.get(value, key) === 'number');
}

function positive(name: string, text: string): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} needs a whole number above 0`);
  return value;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const high = sorted[mid] ?? Number.NaN;
  return sorted.length % 2 === 1 ? high : ((sorted[mid - 1] ?? Number.NaN) + high) / 2;
}

async function seedDatabase(file: string, days: number, seed: number): Promise<void> {
  const store = await openStore(openNodeDriver(file));
  try {
    const { id } = await store.upsertDevice({ bleId: `sim:${seed}`, name: 'SIM', model: '5.0', firmware: null, serial: `SIM-${seed}`, ownerSince: null, configSnapshot: null });
    for (let from = END_S - days * DAY_S; from < END_S; from += SEED_BATCH_S) {
      const rows: SampleRow[] = [];
      for (let t = from; t < Math.min(from + SEED_BATCH_S, END_S); t++) rows.push(historySample(id, t, simulateSecond(seed, t)));
      await store.insertSamples(rows);
    }
  } finally {
    await store.driver.close();
  }
}

async function storedSeed(file: string): Promise<number> {
  const store = await openStore(openNodeDriver(file));
  try {
    const seed = /^SIM-(\d+)$/.exec((await store.listDevices())[0]?.serial ?? '')?.[1];
    if (seed === undefined) throw new Error(`${file} was not made by this script`);
    return Number(seed);
  } finally {
    await store.driver.close();
  }
}

async function prepareDatabase(file: string, days: number, asked: number | null): Promise<number> {
  if (!existsSync(file)) {
    const seed = asked ?? DEFAULT_SEED;
    await seedDatabase(file, days, seed);
    return seed;
  }
  const seed = await storedSeed(file);
  if (asked !== null && asked !== seed) throw new Error(`${file} was made with seed ${seed}, not ${asked}`);
  return seed;
}

async function recalculate(file: string): Promise<RunResult> {
  const store = await openStore(openNodeDriver(file));
  try {
    const device = (await store.listDevices())[0];
    const range = device === undefined ? null : await store.sampleBounds(device.id);
    if (device === undefined || range === null) throw new Error('the database holds no readings');
    await store.clearDerived(device.id);
    const startedAt = performance.now();
    const records = await recomputeDays(store, { deviceId: device.id, from: range.first, to: range.last + 1, profile: PROFILE, tzOffsetS: TZ_S });
    const ms = performance.now() - startedAt;
    return { days: records.length, ms, peakRssMb: process.resourceUsage().maxRSS / 1024 };
  } finally {
    await store.driver.close();
  }
}

function recalculateInChild(file: string): RunResult {
  const child = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--child', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const parsed: unknown = child.status === 0 ? JSON.parse(child.stdout) : null;
  if (!isRunResult(parsed)) throw new Error(`a run failed with exit code ${child.status}`);
  return parsed;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      days: { type: 'string', default: '30' },
      runs: { type: 'string', default: '5' },
      seed: { type: 'string' },
      db: { type: 'string' },
      out: { type: 'string' },
      child: { type: 'string' },
    },
  });
  if (values.child !== undefined) {
    process.stdout.write(JSON.stringify(await recalculate(values.child)));
    return;
  }
  const days = positive('days', values.days);
  const runs = positive('runs', values.runs);
  const askedSeed = values.seed === undefined ? null : positive('seed', values.seed);
  const folder = values.db === undefined ? mkdtempSync(join(tmpdir(), 'openhoop-bulk-')) : null;
  const file = values.db ?? join(folder ?? '', 'bulk.db');
  try {
    const seed = await prepareDatabase(file, days, askedSeed);
    const results = Array.from({ length: runs }, () => recalculateInChild(file));
    const ms = median(results.map((r) => r.ms));
    const recalculated = results[0]?.days ?? 0;
    const summary = {
      days: recalculated,
      seed,
      runs,
      medianMs: Math.round(ms),
      minMs: Math.round(Math.min(...results.map((r) => r.ms))),
      maxMs: Math.round(Math.max(...results.map((r) => r.ms))),
      daysPerSecond: Math.round((recalculated / ms) * 1e5) / 100,
      medianPeakRssMb: Math.round(median(results.map((r) => r.peakRssMb))),
      node: process.version,
    };
    const json = `${JSON.stringify(summary, null, 2)}\n`;
    process.stdout.write(json);
    if (values.out !== undefined) writeFileSync(values.out, json);
  } finally {
    if (folder !== null) rmSync(folder, { recursive: true, force: true });
  }
}

await main();
