// scripts/perf/bench-suite.ts
//
// Frozen, offline, reproducible benchmark & profiling suite for OpenHoop
// packages (protocol, analytics, core storage, sync, recompute, export, backup).
// Supports Node JIT and `node --jitless`, fixed 1d/20d/365d SQLite fixtures,
// floor measurement, BEFORE-vs-BEFORE noise splits, and V8 CPU/heap profiling.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { Session as InspectorSession } from 'node:inspector/promises';
import { cpus, platform, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  classifyStages,
  classifyStagesV3,
  dayStress,
  detectWorkoutsV2,
  nightlyHrv,
  nightlyHrvV2,
  recoveryEvents,
  respiratoryRate,
  respiratoryRateV2,
  sleepPeriods,
  sortedUnique,
  withStillLeadIn,
  withoutAwakeTails,
  groupNights,
} from '@openhoop/analytics';
import type { Sample } from '@openhoop/analytics';
import {
  Session,
  attachBackup,
  copyBackup,
  exportCsvParts,
  exportJsonParts,
  inspectBackup,
  openStore,
  recomputeDays,
  syncHistory,
} from '@openhoop/core';
import { buildDaysExport, serializeDaysExport } from '@openhoop/core/days-json';
import type { ExportTable } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import {
  Reassembler,
  crc16Modbus,
  crc32,
  decodeFrame,
  decodeValidatedFrame,
  fromHex,
  wrapFrame,
} from '@openhoop/protocol';
import { SimBand, seedHistory, simulateSecond } from '@openhoop/sim';
import { deflateSync, zipSync } from 'fflate';
import { PERF_DEVICE, PERF_END_S, PERF_PROFILE, PERF_SEED, PERF_TZ_OFFSET_S } from './seed-fixtures';
import type { FixtureMeta } from './seed-fixtures';

interface MetricEntry {
  unit: string;
  historyDays: number | null;
  lowerIsBetter: boolean;
  floor?: number | null;
  samples: number[];
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  mean: number;
  heapDeltaKb?: number;
  throughputPerSec?: number;
  extra?: Record<string, unknown>;
}

const DAY_S = 86_400;
const EXPORT_TABLES_CORE: readonly ExportTable[] = [
  'devices',
  'samples_1hz',
  'daily_metrics',
  'sleeps',
  'sleep_edits',
  'sleep_stages',
  'workouts',
  'activities',
  'events',
  'raw_chunks',
  'route_points',
];

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[idx] ?? 0;
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

function makeEntry(
  samples: number[],
  meta: { unit?: string; historyDays?: number | null; lowerIsBetter?: boolean; floor?: number | null; heapDeltaKb?: number; opsPerRun?: number; extra?: Record<string, unknown> } = {},
): MetricEntry {
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = r3(median(sorted));
  const mean = r3(sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length));
  const entry: MetricEntry = {
    unit: meta.unit ?? 'ms',
    historyDays: meta.historyDays ?? null,
    lowerIsBetter: meta.lowerIsBetter ?? true,
    samples: samples.map(r3),
    p50,
    p90: r3(quantile(sorted, 0.9)),
    p95: r3(quantile(sorted, 0.95)),
    p99: r3(quantile(sorted, 0.99)),
    mean,
  };
  if (meta.floor !== undefined) entry.floor = meta.floor;
  if (meta.heapDeltaKb !== undefined) entry.heapDeltaKb = r3(meta.heapDeltaKb);
  if (meta.opsPerRun !== undefined && p50 > 0) entry.throughputPerSec = Math.round((meta.opsPerRun / p50) * 1000);
  if (meta.extra !== undefined) entry.extra = meta.extra;
  return entry;
}

async function timeRuns(
  fn: () => Promise<void> | void,
  { runs, warmup }: { runs: number; warmup: number },
): Promise<{ samples: number[]; heapDeltaKb: number }> {
  for (let w = 0; w < warmup; w++) await fn();
  const heapBefore = process.memoryUsage().heapUsed;
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  const heapAfter = process.memoryUsage().heapUsed;
  return { samples, heapDeltaKb: (heapAfter - heapBefore) / 1024 };
}

async function timeRunsWithSetup<T>(
  setup: () => Promise<T>,
  fn: (ctx: T) => Promise<void> | void,
  teardown: (ctx: T) => Promise<void>,
  { runs, warmup }: { runs: number; warmup: number },
): Promise<{ samples: number[]; heapDeltaKb: number }> {
  for (let w = 0; w < warmup; w++) {
    const ctx = await setup();
    try {
      await fn(ctx);
    } finally {
      await teardown(ctx);
    }
  }
  const heapBefore = process.memoryUsage().heapUsed;
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const ctx = await setup();
    try {
      const t0 = performance.now();
      await fn(ctx);
      samples.push(performance.now() - t0);
    } finally {
      await teardown(ctx);
    }
  }
  const heapAfter = process.memoryUsage().heapUsed;
  return { samples, heapDeltaKb: (heapAfter - heapBefore) / 1024 };
}

function copyDbToTmp(srcPath: string, workDir: string, tag: string): string {
  const dst = join(workDir, `${tag}-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
  copyFileSync(srcPath, dst);
  return dst;
}

function removeDb(path: string): void {
  for (const s of ['', '-wal', '-shm']) {
    const p = `${path}${s}`;
    if (existsSync(p)) rmSync(p, { force: true });
  }
}

async function measureFloors(meta: FixtureMeta, workDir: string): Promise<Record<string, MetricEntry>> {
  const out: Record<string, MetricEntry> = {};

  // 1. SQLite PRAGMA synchronous = FULL empty transaction floor
  const txDb = join(workDir, 'floor-tx.sqlite');
  const dTx = openNodeDriver(txDb);
  await dTx.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v INTEGER)');
  const txRes = await timeRuns(
    async () => {
      await dTx.transaction(async (tx) => {
        await tx.run('INSERT INTO t (v) VALUES (1)');
      });
    },
    { runs: 20, warmup: 3 },
  );
  await dTx.close();
  removeDb(txDb);
  out['floor.sqlite.fsync_tx_ms'] = makeEntry(txRes.samples, { unit: 'ms' });

  // 2. Raw node:sqlite scan of 24h (86,400 rows) with no JS toSample/parseRr overhead
  const db1d = meta.databases['1d'];
  if (db1d) {
    const dScan = openNodeDriver(db1d.path);
    const scanRes = await timeRuns(
      async () => {
        await dScan.all('SELECT device_id, t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, chunk_id FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? ORDER BY t, source', [
          db1d.deviceId,
          db1d.firstT,
          db1d.firstT + DAY_S,
        ]);
      },
      { runs: 20, warmup: 3 },
    );
    await dScan.close();
    out['floor.sqlite.raw_scan_24h_ms'] = makeEntry(scanRes.samples, { unit: 'ms', historyDays: 1 });
  }

  // 3. Raw fflate deflate floor on 1 MB payload
  const payload = new Uint8Array(1_000_000);
  for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + (i >> 8)) & 0xff;
  const defRes = await timeRuns(
    () => {
      deflateSync(payload);
    },
    { runs: 20, warmup: 2 },
  );
  out['floor.fflate.deflate_1mb_ms'] = makeEntry(defRes.samples, { unit: 'ms' });

  // 4. Physical WHOOP 5.0 / MG BLE GATT radio throughput floor (documented from docs/band.md:
  // ~55-90 notifications per 560-sample chunk, ATT MTU 185-244 B, real radio ~20 KB/s)
  const ble1hBytes = meta.streams['ble-1h']?.bytes ?? 446_400;
  const ble8hBytes = meta.streams['ble-8h']?.bytes ?? 3_571_200;
  out['floor.ble.radio_1h_ms'] = makeEntry([(ble1hBytes / 20_000) * 1000], {
    unit: 'ms',
    extra: { bytes: ble1hBytes, assumedRadioBytesPerSec: 20_000, note: 'Physical WHOOP BLE GATT radio floor; strictly separate from local compute' },
  });
  out['floor.ble.radio_8h_ms'] = makeEntry([(ble8hBytes / 20_000) * 1000], {
    unit: 'ms',
    extra: { bytes: ble8hBytes, assumedRadioBytesPerSec: 20_000, note: 'Physical WHOOP BLE GATT radio floor; strictly separate from local compute' },
  });

  return out;
}

async function benchProtocol(meta: FixtureMeta, jitless: boolean): Promise<Record<string, MetricEntry>> {
  const out: Record<string, MetricEntry> = {};
  const golden = JSON.parse(readFileSync(resolve('packages/protocol/test/golden.json'), 'utf8')) as { name: string; hex: string }[];
  const findFrame = (name: string): Uint8Array => {
    const v = golden.find((g) => g.name === name);
    if (!v) throw new Error(`missing golden vector ${name}`);
    return fromHex(v.hex);
  };
  const biometric = findFrame('synthetic_r18');
  const ecg = findFrame('synthetic_ecg_r16');
  const optical = wrapFrame(Uint8Array.from({ length: 2_132 }, (_, i) => (i * 31 + 7) & 0xff));

  const runs = 20;
  const warmup = 3;
  const crcN = jitless ? 2_000 : 10_000;
  const bioN = jitless ? 1_000 : 5_000;
  const bigN = jitless ? 200 : 1_000;

  const rCrc32 = await timeRuns(() => { for (let i = 0; i < crcN; i++) crc32(optical); }, { runs, warmup });
  out['ble.crc32_2140b'] = makeEntry(rCrc32.samples, { opsPerRun: crcN, heapDeltaKb: rCrc32.heapDeltaKb });

  const rCrc16 = await timeRuns(() => { for (let i = 0; i < crcN; i++) crc16Modbus(optical); }, { runs, warmup });
  out['ble.crc16_2140b'] = makeEntry(rCrc16.samples, { opsPerRun: crcN, heapDeltaKb: rCrc16.heapDeltaKb });

  const rBio = await timeRuns(() => { for (let i = 0; i < bioN; i++) decodeFrame(biometric); }, { runs, warmup });
  out['ble.decode_biometric_124b'] = makeEntry(rBio.samples, { opsPerRun: bioN, heapDeltaKb: rBio.heapDeltaKb });

  const rEcg = await timeRuns(() => { for (let i = 0; i < bigN; i++) decodeFrame(ecg); }, { runs, warmup });
  out['ble.decode_ecg_1584b'] = makeEntry(rEcg.samples, { opsPerRun: bigN, heapDeltaKb: rEcg.heapDeltaKb });

  const rOpt = await timeRuns(() => { for (let i = 0; i < bigN; i++) decodeFrame(optical); }, { runs, warmup });
  out['ble.decode_optical_2140b'] = makeEntry(rOpt.samples, { opsPerRun: bigN, heapDeltaKb: rOpt.heapDeltaKb });

  // Pure BLE stream reassembly + decode (NO simulator work!)
  const stream1h = meta.streams['ble-1h'];
  if (stream1h) {
    const wire = readFileSync(stream1h.path);
    const r1h = await timeRuns(
      () => {
        const r = new Reassembler();
        let count = 0;
        for (let off = 0; off < wire.length; off += 185) {
          r.feedEach(wire.subarray(off, Math.min(off + 185, wire.length)), (f) => {
            decodeValidatedFrame(f);
            count += 1;
          });
        }
        if (count !== stream1h.frames) throw new Error(`Expected ${stream1h.frames} frames, got ${count}`);
      },
      { runs, warmup },
    );
    out['ble.stream_reassemble_decode_1h'] = makeEntry(r1h.samples, { opsPerRun: stream1h.frames, heapDeltaKb: r1h.heapDeltaKb });
  }

  const stream8h = meta.streams['ble-8h'];
  if (stream8h) {
    const wire = readFileSync(stream8h.path);
    const r8h = await timeRuns(
      () => {
        const r = new Reassembler();
        let count = 0;
        for (let off = 0; off < wire.length; off += 241) {
          r.feedEach(wire.subarray(off, Math.min(off + 241, wire.length)), (f) => {
            decodeValidatedFrame(f);
            count += 1;
          });
        }
        if (count !== stream8h.frames) throw new Error(`Expected ${stream8h.frames} frames, got ${count}`);
      },
      { runs: jitless ? 10 : 20, warmup: 2 },
    );
    out['ble.stream_reassemble_decode_8h'] = makeEntry(r8h.samples, { opsPerRun: stream8h.frames, heapDeltaKb: r8h.heapDeltaKb });
  }

  return out;
}

async function benchAnalytics(meta: FixtureMeta, jitless: boolean): Promise<Record<string, MetricEntry>> {
  const out: Record<string, MetricEntry> = {};
  const db1d = meta.databases['1d'];
  if (!db1d) return out;

  const driver = openNodeDriver(db1d.path);
  const store = await openStore(driver);
  const rows = await store.samplesBetween(db1d.deviceId, db1d.firstT, db1d.firstT + DAY_S);
  await driver.close();

  const samples: Sample[] = rows.map((r) => ({
    t: r.t,
    hr: r.hr,
    rr: r.rr,
    steps: r.steps,
    skinTempC: r.skinTempC,
    spo2Raw: r.spo2Raw,
    state: r.state,
    motionG: r.motionG,
  }));
  const rawPeriods = sleepPeriods(samples);
  const periods = withStillLeadIn(withoutAwakeTails(rawPeriods, samples), samples);
  const night = groupNights(periods)[0];
  if (!night || night.periods.length === 0) throw new Error('benchAnalytics: no night detected in 1d fixture');
  const nightSpans = night.periods.map((p) => ({ onset: p.onset, offset: p.offset }));
  const sleepSpans = night.periods.map((p) => ({ start: p.onset, end: p.offset }));
  const stressInput = {
    start: db1d.firstT,
    end: db1d.firstT + DAY_S,
    workouts: [],
    sleep: sleepSpans,
    activeThresholdBpm: 110,
  };

  // Sanity-check that analytics benchmarks execute real non-empty signal processing
  if (nightlyHrv(samples, night).value === null) throw new Error('benchAnalytics: nightlyHrv returned null');
  if (nightlyHrvV2(samples, night).value === null) throw new Error('benchAnalytics: nightlyHrvV2 returned null');
  if (respiratoryRate(samples, night).value === null) throw new Error('benchAnalytics: respiratoryRate returned null');
  if (respiratoryRateV2(samples, night).value === null) throw new Error('benchAnalytics: respiratoryRateV2 returned null');

  const runs = jitless ? 10 : 20;
  const warmup = 2;

  const runA = async (key: string, fn: () => void, r = runs): Promise<void> => {
    const res = await timeRuns(fn, { runs: r, warmup });
    out[key] = makeEntry(res.samples, { historyDays: 1, heapDeltaKb: res.heapDeltaKb });
  };

  await runA('analytics.sortedUnique_24h', () => { sortedUnique(samples); });
  await runA('analytics.sleep_detect_and_trim_24h', () => {
    withStillLeadIn(withoutAwakeTails(sleepPeriods(samples), samples), samples);
  });
  await runA('analytics.nightlyHrv_v1_8h', () => { nightlyHrv(samples, night); });
  await runA('analytics.nightlyHrv_v2_8h', () => { nightlyHrvV2(samples, night); });
  await runA('analytics.respiratoryRate_v1_8h', () => { respiratoryRate(samples, night); });
  await runA('analytics.respiratoryRate_v2_8h', () => { respiratoryRateV2(samples, night); });
  await runA('analytics.classifyStages_v2_8h', () => { classifyStages(samples, nightSpans); });
  await runA('analytics.classifyStages_v3_8h', () => { classifyStagesV3(samples, nightSpans); }, jitless ? 6 : 15);
  await runA('analytics.detectWorkouts_v2_24h', () => { detectWorkoutsV2(samples, 55, 190, null, sleepSpans); });
  await runA('analytics.recoveryEvents_24h', () => { recoveryEvents(samples, 55, 190); });
  await runA('analytics.dayStress_24h', () => { dayStress(samples, stressInput, []); });

  return out;
}

async function benchStorageAndSync(meta: FixtureMeta, workDir: string, jitless: boolean, floors: Record<string, MetricEntry>): Promise<Record<string, MetricEntry>> {
  const out: Record<string, MetricEntry> = {};
  const rawScanFloor = floors['floor.sqlite.raw_scan_24h_ms']?.p50 ?? null;
  const fsyncFloor = floors['floor.sqlite.fsync_tx_ms']?.p50 ?? null;

  // 1. Database sizes
  for (const [label, info] of Object.entries(meta.databases)) {
    out[`db.size_bytes_${label}`] = makeEntry([info.sizeBytes], { unit: 'bytes', historyDays: info.days });
  }

  // 2. listDays (refreshDays query) at 1d, 20d, 365d
  for (const [label, info] of Object.entries(meta.databases)) {
    const driver = openNodeDriver(info.path);
    const store = await openStore(driver);
    const res = await timeRuns(
      async () => {
        const days = await store.listDays(info.deviceId, '0000-01-01', '9999-12-31');
        if (days.length === 0) throw new Error('no days');
      },
      { runs: 20, warmup: 3 },
    );
    await driver.close();
    out[`store.listDays_${label}`] = makeEntry(res.samples, { historyDays: info.days, heapDeltaKb: res.heapDeltaKb });
  }

  // 3. samplesBetween 24h & 8h, heartRateBuckets, sampleBounds
  const db365 = meta.databases['365d'] ?? meta.databases['20d'] ?? meta.databases['1d'];
  if (db365) {
    const driver = openNodeDriver(db365.path);
    const store = await openStore(driver);
    const from24 = db365.lastT - DAY_S + 1;
    const from8 = db365.lastT - 28_800 + 1;

    const r24 = await timeRuns(async () => { await store.samplesBetween(db365.deviceId, from24, db365.lastT + 1); }, { runs: jitless ? 10 : 20, warmup: 2 });
    out['store.samplesBetween_24h'] = makeEntry(r24.samples, { historyDays: db365.days, floor: rawScanFloor, heapDeltaKb: r24.heapDeltaKb, opsPerRun: DAY_S });

    const r8 = await timeRuns(async () => { await store.samplesBetween(db365.deviceId, from8, db365.lastT + 1); }, { runs: jitless ? 10 : 20, warmup: 2 });
    out['store.samplesBetween_8h'] = makeEntry(r8.samples, { historyDays: db365.days, heapDeltaKb: r8.heapDeltaKb, opsPerRun: 28_800 });

    const rHr = await timeRuns(async () => { await store.heartRateBuckets(db365.deviceId, from24, db365.lastT + 1, 300); }, { runs: 20, warmup: 3 });
    out['store.heartRateBuckets_24h'] = makeEntry(rHr.samples, { historyDays: db365.days, heapDeltaKb: rHr.heapDeltaKb });

    const rBnd = await timeRuns(async () => { await store.sampleBounds(db365.deviceId); }, { runs: 20, warmup: 3 });
    out[`store.sampleBounds_${db365.days}d`] = makeEntry(rBnd.samples, { historyDays: db365.days });
    await driver.close();
  }

  // 4. Bulk insert 24h (86,400 rows) on fresh file DB (real PRAGMA synchronous = FULL!)
  const db1d = meta.databases['1d'];
  if (db1d) {
    const dRead = openNodeDriver(db1d.path);
    const sRead = await openStore(dRead);
    const sample24h = await sRead.samplesBetween(db1d.deviceId, db1d.firstT, db1d.firstT + DAY_S);
    await dRead.close();

    const rIns = await timeRunsWithSetup(
      async () => {
        const tmpDb = join(workDir, `bulk-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
        const d = openNodeDriver(tmpDb);
        const s = await openStore(d);
        const dev = await s.upsertDevice(PERF_DEVICE);
        const rows = sample24h.map((r) => ({ ...r, deviceId: dev.id }));
        return { tmpDb, d, s, rows };
      },
      async ({ s, rows }) => {
        await s.insertSamples(rows);
      },
      async ({ tmpDb, d }) => {
        await d.close();
        removeDb(tmpDb);
      },
      { runs: jitless ? 5 : 10, warmup: 1 },
    );
    out['ingest.bulk_insert_24h'] = makeEntry(rIns.samples, { historyDays: 1, floor: fsyncFloor, opsPerRun: DAY_S });
  }

  // 5a. Pure simulator physiology generation time (strictly separated from local ingest/compute)
  if (!meta.databases['1d']) return out;
  const rSim1h = await timeRuns(() => {
    for (let s = 0; s < 3_600; s++) simulateSecond(PERF_SEED, PERF_END_S - 3_600 + s);
  }, { runs: 20, warmup: 2 });
  out['sim.physiology_only_1h'] = makeEntry(rSim1h.samples, { historyDays: 1, opsPerRun: 3_600 });

  const rSim8h = await timeRuns(() => {
    for (let s = 0; s < 28_800; s++) simulateSecond(PERF_SEED, PERF_END_S - 28_800 + s);
  }, { runs: jitless ? 5 : 10, warmup: 1 });
  out['sim.physiology_only_8h'] = makeEntry(rSim8h.samples, { historyDays: 1, opsPerRun: 28_800 });

  // 5b. Sync 1h and 8h via SimBand + syncHistory (file-backed DB with PRAGMA synchronous = FULL)
  const syncRuns = jitless ? 5 : 10;
  const rSync1h = await timeRunsWithSetup(
    async () => {
      const tmpDb = join(workDir, `sync1h-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
      const d = openNodeDriver(tmpDb);
      const s = await openStore(d);
      const dev = await s.upsertDevice({ ...PERF_DEVICE, ownerSince: PERF_END_S - 7200 });
      const band = new SimBand({ seed: PERF_SEED, historyDays: 1 / 24, now: () => PERF_END_S, wireLogCap: 0 });
      await band.connect(`sim:${PERF_SEED}`);
      await band.bond();
      const session = new Session(band);
      await session.open();
      return { tmpDb, d, s, dev, band, session };
    },
    async ({ s, dev, session }) => {
      const res = await syncHistory(session, s, { deviceId: dev.id, clockPolicy: 'store-all' });
      if (res.samples < 3_500) throw new Error(`sync.1h expected >=3500 samples, got ${res.samples} (stoppedBy=${res.stoppedBy})`);
    },
    async ({ tmpDb, d, band, session }) => {
      await session.close();
      await band.disconnect();
      await d.close();
      removeDb(tmpDb);
    },
    { runs: syncRuns, warmup: 1 },
  );
  out['sync.1h_transfer_and_commit'] = makeEntry(rSync1h.samples, {
    historyDays: 1,
    opsPerRun: 3_600,
    extra: { simPhysiologyOnlyP50Ms: out['sim.physiology_only_1h']?.p50 ?? 0 },
  });

  if (!jitless) {
    const rSync8h = await timeRunsWithSetup(
      async () => {
        const tmpDb = join(workDir, `sync8h-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
        const d = openNodeDriver(tmpDb);
        const s = await openStore(d);
        const dev = await s.upsertDevice({ ...PERF_DEVICE, ownerSince: PERF_END_S - 36_000 });
        const band = new SimBand({ seed: PERF_SEED, historyDays: 8 / 24, now: () => PERF_END_S, wireLogCap: 0 });
        await band.connect(`sim:${PERF_SEED}`);
        await band.bond();
        const session = new Session(band);
        await session.open();
        return { tmpDb, d, s, dev, band, session };
      },
      async ({ s, dev, session }) => {
        const res = await syncHistory(session, s, { deviceId: dev.id, clockPolicy: 'store-all' });
        if (res.samples < 28_000) throw new Error(`sync.8h expected >=28000 samples, got ${res.samples} (stoppedBy=${res.stoppedBy})`);
      },
      async ({ tmpDb, d, band, session }) => {
        await session.close();
        await band.disconnect();
        await d.close();
        removeDb(tmpDb);
      },
      { runs: 5, warmup: 1 },
    );
    out['sync.8h_transfer_and_commit'] = makeEntry(rSync8h.samples, {
      historyDays: 1,
      opsPerRun: 28_800,
      extra: { simPhysiologyOnlyP50Ms: out['sim.physiology_only_8h']?.p50 ?? 0 },
    });

    // 6. First load of 20 days (seedHistory backlog + 1h sync + recomputeDays)
    const firstLoadSeedMs: number[] = [];
    const firstLoadSyncMs: number[] = [];
    const firstLoadComputeMs: number[] = [];
    const firstLoadTotalMs: number[] = [];
    for (let i = 0; i < 5; i++) {
      const tmpDb = join(workDir, `firstload20d-${Date.now()}-${i}.sqlite`);
      const d = openNodeDriver(tmpDb);
      const s = await openStore(d);
      const dev = await s.upsertDevice({ ...PERF_DEVICE, ownerSince: PERF_END_S - 21 * DAY_S });
      const band = new SimBand({ seed: PERF_SEED, historyDays: 20, now: () => PERF_END_S, wireLogCap: 0 });
      await band.connect(`sim:${PERF_SEED}`);
      await band.bond();
      const t0 = performance.now();
      await seedHistory(band, s, { deviceId: dev.id, keepRecords: 3_600, nowS: PERF_END_S });
      const t1 = performance.now();
      const session = new Session(band);
      await session.open();
      const syncRes = await syncHistory(session, s, { deviceId: dev.id, clockPolicy: 'store-all' });
      if (syncRes.samples < 3_500) throw new Error(`first_load.20d sync1h expected >=3500 samples, got ${syncRes.samples}`);
      await session.close();
      await band.disconnect();
      const t2 = performance.now();
      const bounds = await s.sampleBounds(dev.id);
      if (bounds) {
        await recomputeDays(s, { deviceId: dev.id, from: bounds.first, to: bounds.last + 1, profile: PERF_PROFILE, tzOffsetS: PERF_TZ_OFFSET_S });
      }
      const t3 = performance.now();
      await d.close();
      removeDb(tmpDb);
      firstLoadSeedMs.push(t1 - t0);
      firstLoadSyncMs.push(t2 - t1);
      firstLoadComputeMs.push(t3 - t2);
      firstLoadTotalMs.push(t3 - t0);
    }
    out['first_load.20d_total'] = makeEntry(firstLoadTotalMs, {
      historyDays: 20,
      extra: {
        seedP50Ms: r3(median(firstLoadSeedMs)),
        sync1hP50Ms: r3(median(firstLoadSyncMs)),
        recomputeP50Ms: r3(median(firstLoadComputeMs)),
      },
    });
  }

  return out;
}

async function benchRecompute(meta: FixtureMeta, workDir: string, jitless: boolean): Promise<Record<string, MetricEntry>> {
  const out: Record<string, MetricEntry> = {};

  // Recompute 1 newest day on 1d, 20d, and 365d DBs (DB copied & opened OUTSIDE timer)
  for (const [label, info] of Object.entries(meta.databases)) {
    const runs = jitless ? (info.days >= 365 ? 5 : 8) : info.days >= 365 ? 10 : 20;
    const warmup = info.days >= 365 ? 1 : 2;
    const tmp = copyDbToTmp(info.path, workDir, `rec1-${label}`);
    const d = openNodeDriver(tmp);
    const s = await openStore(d);
    try {
      const res = await timeRuns(
        async () => {
          await recomputeDays(s, {
            deviceId: info.deviceId,
            from: info.lastT - DAY_S + 1,
            to: info.lastT + 1,
            profile: PERF_PROFILE,
            tzOffsetS: PERF_TZ_OFFSET_S,
          });
        },
        { runs, warmup },
      );
      out[`recompute.1d_on_${label}_db`] = makeEntry(res.samples, { historyDays: info.days, heapDeltaKb: res.heapDeltaKb });
    } finally {
      await d.close();
      removeDb(tmp);
    }
  }

  // Incremental 3d window (matches mobile INCREMENTAL_RECOMPUTE_BACK_S = 2d) on 20d and 365d
  for (const label of ['20d', '365d']) {
    const info = meta.databases[label];
    if (!info) continue;
    if (jitless && info.days >= 365) continue;
    const runs = jitless ? 5 : 10;
    const tmp = copyDbToTmp(info.path, workDir, `rec3-${label}`);
    const d = openNodeDriver(tmp);
    const s = await openStore(d);
    try {
      const res = await timeRuns(
        async () => {
          await recomputeDays(s, {
            deviceId: info.deviceId,
            from: info.lastT - 2 * DAY_S,
            to: info.lastT + 1,
            profile: PERF_PROFILE,
            tzOffsetS: PERF_TZ_OFFSET_S,
          });
        },
        { runs, warmup: 1 },
      );
      out[`recompute.incremental_3d_on_${label}_db`] = makeEntry(res.samples, { historyDays: info.days, heapDeltaKb: res.heapDeltaKb });
    } finally {
      await d.close();
      removeDb(tmp);
    }
  }

  // Recompute ALL days: 1d, 20d (JIT + jitless), 365d (JIT, 5 runs)
  for (const label of ['1d', '20d', '365d']) {
    const info = meta.databases[label];
    if (!info) continue;
    if (jitless && info.days >= 365) continue;
    const runs = info.days >= 365 ? 5 : info.days >= 20 ? (jitless ? 5 : 8) : jitless ? 10 : 20;
    const warmup = info.days >= 365 ? 0 : info.days >= 20 ? 1 : 2;
    const tmp = copyDbToTmp(info.path, workDir, `recall-${label}`);
    const d = openNodeDriver(tmp);
    const s = await openStore(d);
    try {
      const res = await timeRuns(
        async () => {
          await recomputeDays(s, {
            deviceId: info.deviceId,
            from: info.firstT,
            to: info.lastT + 1,
            profile: PERF_PROFILE,
            tzOffsetS: PERF_TZ_OFFSET_S,
          });
        },
        { runs, warmup },
      );
      out[`recompute.all_${label}`] = makeEntry(res.samples, { historyDays: info.days, heapDeltaKb: res.heapDeltaKb });
    } finally {
      await d.close();
      removeDb(tmp);
    }
  }

  return out;
}

async function benchExportsAndBackup(meta: FixtureMeta, workDir: string, jitless: boolean): Promise<Record<string, MetricEntry>> {
  const out: Record<string, MetricEntry> = {};

  for (const [label, info] of Object.entries(meta.databases)) {
    if (jitless && info.days >= 365) continue;
    const driver = openNodeDriver(info.path);
    const store = await openStore(driver);
    const runs = info.days >= 365 ? 5 : info.days >= 20 ? (jitless ? 5 : 10) : 15;
    const warmup = info.days >= 20 ? 1 : 2;

    // CSV export across core tables
    const rCsv = await timeRuns(
      async () => {
        let bytes = 0;
        for (const table of EXPORT_TABLES_CORE) {
          await exportCsvParts(store, table, async (part) => {
            bytes += part.length;
          });
        }
        if (bytes === 0) throw new Error('empty csv');
      },
      { runs, warmup },
    );
    out[`export.csv_all_${label}`] = makeEntry(rCsv.samples, { historyDays: info.days, heapDeltaKb: rCsv.heapDeltaKb });

    // JSON export (1d, 20d)
    if (info.days <= 20) {
      const rJson = await timeRuns(
        async () => {
          let bytes = 0;
          for (const table of EXPORT_TABLES_CORE) {
            await exportJsonParts(store, table, async (part) => {
              bytes += part.length;
            });
          }
          if (bytes === 0) throw new Error('empty json');
        },
        { runs: info.days >= 20 ? 5 : 10, warmup: 1 },
      );
      out[`export.json_all_${label}`] = makeEntry(rJson.samples, { historyDays: info.days, heapDeltaKb: rJson.heapDeltaKb });

      // Full ZIP export (CSV + days JSON zipped with fflate)
      const rZip = await timeRuns(
        async () => {
          const files: Record<string, Uint8Array> = {};
          const enc = new TextEncoder();
          for (const table of EXPORT_TABLES_CORE) {
            const parts: string[] = [];
            await exportCsvParts(store, table, async (p) => { parts.push(p); });
            files[`${table}.csv`] = enc.encode(parts.join(''));
          }
          const days = await store.listDays(info.deviceId, '0000-01-01', '9999-12-31');
          files['openhoop_days.json'] = enc.encode(
            serializeDaysExport(buildDaysExport(days, { generatedAt: new Date('2026-12-19T00:00:00Z'), appVersion: '0.5.2' })),
          );
          const zipped = zipSync(files, { level: 6 });
          if (zipped.length === 0) throw new Error('empty zip');
        },
        { runs: info.days >= 20 ? 5 : 10, warmup: 1 },
      );
      out[`export.zip_full_${label}`] = makeEntry(rZip.samples, { historyDays: info.days, heapDeltaKb: rZip.heapDeltaKb });
    }

    // Days JSON export
    const days = await store.listDays(info.deviceId, '0000-01-01', '9999-12-31');
    const rDaysJson = await timeRuns(
      () => {
        serializeDaysExport(buildDaysExport(days, { generatedAt: new Date('2026-12-19T00:00:00Z'), appVersion: '0.5.2' }));
      },
      { runs: 20, warmup: 3 },
    );
    out[`export.days_json_${label}`] = makeEntry(rDaysJson.samples, { historyDays: info.days });
    await driver.close();

    // Backup inspect + copyBackup (restore)
    const bkpRuns = info.days >= 365 ? 3 : info.days >= 20 ? (jitless ? 5 : 8) : 10;
    const rBkp = await timeRunsWithSetup(
      async () => ({ dst: join(workDir, `restore-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`) }),
      async ({ dst }) => {
        const inspectD = openNodeDriver(':memory:');
        await attachBackup(inspectD, 'bkp', info.path, '');
        const contents = await inspectBackup(inspectD, 'bkp');
        await inspectD.close();

        const dstD = openNodeDriver(dst);
        await attachBackup(dstD, 'bkp', info.path, '');
        await copyBackup(dstD, 'bkp', contents.version);
        await dstD.close();
      },
      async ({ dst }) => {
        removeDb(dst);
      },
      { runs: bkpRuns, warmup: info.days >= 365 ? 0 : 1 },
    );
    out[`backup.inspect_and_restore_${label}`] = makeEntry(rBkp.samples, { historyDays: info.days });
  }

  return out;
}

async function captureCpuProfile(name: string, fn: () => Promise<void>): Promise<{ name: string; totalSamples: number; topSelf: { fn: string; file: string; line: number; hits: number; pct: number }[] }> {
  const session = new InspectorSession();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.setSamplingInterval', { interval: 200 });
  await session.post('Profiler.start');
  await fn();
  const { profile } = await session.post('Profiler.stop');
  await session.post('Profiler.disable');
  session.disconnect();

  const byNode = new Map<number, { fn: string; file: string; line: number; hits: number }>();
  for (const node of profile.nodes) {
    byNode.set(node.id, {
      fn: node.callFrame.functionName || '(anonymous)',
      file: node.callFrame.url.replace(/^.*\/OpenHoop\//, '').replace(/^file:\/\/\//, ''),
      line: node.callFrame.lineNumber + 1,
      hits: 0,
    });
  }
  const samples = profile.samples ?? [];
  for (const id of samples) {
    const entry = byNode.get(id);
    if (entry) entry.hits += 1;
  }
  const totalSamples = samples.length;
  const topSelf = [...byNode.values()]
    .filter((n) => n.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 25)
    .map((n) => ({ ...n, pct: r3((n.hits / Math.max(1, totalSamples)) * 100) }));
  return { name, totalSamples, topSelf };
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
  const fixturesDir = resolve(opts.fixtures ?? '.perf-fixtures');
  const manifestPath = join(fixturesDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Missing fixtures manifest at ${manifestPath}. Run seed-fixtures.ts first.`);
  }
  const meta = JSON.parse(readFileSync(manifestPath, 'utf8')) as FixtureMeta;
  const jitless = process.execArgv.includes('--jitless') || opts.jitless === 'true';
  const mode = opts.mode ?? 'baseline';
  const only365 = opts['only-365d'] === 'true';
  const workDir = join(fixturesDir, `work-${Date.now()}`);
  mkdirSync(workDir, { recursive: true });

  try {
    console.log(`[bench-suite] mode=${mode} jitless=${jitless} only365=${only365} node=${process.version} cpus=${cpus().length}`);
    const floors = only365 ? {} : await measureFloors(meta, workDir);
    const protocol = only365 ? {} : await benchProtocol(meta, jitless);
    const analytics = only365 ? {} : await benchAnalytics(meta, jitless);
    const storageSync = await benchStorageAndSync(meta, workDir, jitless, floors);
    const recompute = await benchRecompute(meta, workDir, jitless);
    const exportsBackup = await benchExportsAndBackup(meta, workDir, jitless);

    const metrics: Record<string, MetricEntry> = {
      ...floors,
      ...protocol,
      ...analytics,
      ...storageSync,
      ...recompute,
      ...exportsBackup,
    };

    const profiles: unknown[] = [];
    if (opts.profile === 'true' && !jitless) {
      const db20 = meta.databases['20d'];
      if (db20) {
        profiles.push(
          await captureCpuProfile('recompute_all_20d', async () => {
            const tmp = copyDbToTmp(db20.path, workDir, 'prof-rec20');
            const d = openNodeDriver(tmp);
            const s = await openStore(d);
            await recomputeDays(s, { deviceId: db20.deviceId, from: db20.firstT, to: db20.lastT + 1, profile: PERF_PROFILE, tzOffsetS: PERF_TZ_OFFSET_S });
            await d.close();
            removeDb(tmp);
          }),
        );
      }
      const db365 = meta.databases['365d'];
      if (db365) {
        profiles.push(
          await captureCpuProfile('recompute_1d_on_365d', async () => {
            const tmp = copyDbToTmp(db365.path, workDir, 'prof-rec1-365');
            const d = openNodeDriver(tmp);
            const s = await openStore(d);
            await recomputeDays(s, { deviceId: db365.deviceId, from: db365.lastT - DAY_S + 1, to: db365.lastT + 1, profile: PERF_PROFILE, tzOffsetS: PERF_TZ_OFFSET_S });
            await d.close();
            removeDb(tmp);
          }),
        );
        profiles.push(
          await captureCpuProfile('listDays_365d_x20', async () => {
            const d = openNodeDriver(db365.path);
            const s = await openStore(d);
            for (let i = 0; i < 20; i++) await s.listDays(db365.deviceId, '0000-01-01', '9999-12-31');
            await d.close();
          }),
        );
      }
      const s8h = meta.streams['ble-8h'];
      if (s8h) {
        const wire = readFileSync(s8h.path);
        profiles.push(
          await captureCpuProfile('ble_stream_8h_x5', async () => {
            for (let k = 0; k < 5; k++) {
              const r = new Reassembler();
              for (let off = 0; off < wire.length; off += 241) {
                r.feedEach(wire.subarray(off, Math.min(off + 241, wire.length)), (f) => {
                  decodeValidatedFrame(f);
                });
              }
            }
          }),
        );
      }
    }

    const doc = {
      label: opts.label ?? (jitless ? 'jitless' : 'jit'),
      mode,
      jitless,
      at: new Date().toISOString(),
      env: {
        node: process.version,
        platform: platform(),
        release: release(),
        cpuModel: cpus()[0]?.model ?? 'unknown',
        cpuCount: cpus().length,
        totalMemMb: Math.round(totalmem() / 1e6),
        execArgv: process.execArgv,
      },
      memoryEndMb: {
        rss: r3(process.memoryUsage().rss / 1e6),
        heapUsed: r3(process.memoryUsage().heapUsed / 1e6),
        heapTotal: r3(process.memoryUsage().heapTotal / 1e6),
      },
      metrics,
    };

    for (const [k, v] of Object.entries(metrics)) {
      const tp = v.throughputPerSec ? ` (${v.throughputPerSec.toLocaleString()}/s)` : '';
      console.log(`  ${k.padEnd(40)} p50=${String(v.p50).padStart(10)} p90=${String(v.p90).padStart(10)} ${v.unit}${tp}`);
    }

    if (opts.out) {
      const outPath = resolve(opts.out);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
      console.log(`[bench-suite] wrote ${outPath} (${statSync(outPath).size} B)`);
    }
    if (opts['profile-out'] && profiles.length > 0) {
      const pPath = resolve(opts['profile-out']);
      mkdirSync(dirname(pPath), { recursive: true });
      writeFileSync(pPath, `${JSON.stringify({ at: new Date().toISOString(), profiles }, null, 2)}\n`);
      console.log(`[bench-suite] wrote CPU profiles to ${pPath}`);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

if (process.argv[1]?.endsWith('bench-suite.ts')) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
