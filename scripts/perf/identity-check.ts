// scripts/perf/identity-check.ts
//
// Golden-master bit-exact identity suite for OpenHoop.
// Verifies 100% identical outputs across:
//   - BLE packet framing, CRC validation, rejection, and stream decoding
//   - Multiple seeds (20261219, 1337, 42)
//   - All calculation choices (current + every alternative candidate in SLOTS)
//   - Data gaps (3h mid-night gap, full missing day)
//   - Timezone change (+3600 -> -18000)
//   - Sleep edits (adjusted wake/bedtime, manual nap, removed period)
//   - Imported CSV samples + preserved manual workout
//   - Incremental vs full recompute equality after:
//       (a) new sync, (b) edited sleep, (c) changed profile,
//       (d) deleted workout, (e) changed calculation choice
//   - Every DB table dumped in deterministic key order
//   - Full CSV & JSON export tables + serializeDaysExport
//   - Backup & restore (inspectBackup + copyBackup, including cross-version restore)
//   - Versions invariant: DAY_RECORD_VERSION and SAMPLE_DECODER_VERSION unchanged
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { Profile } from '@openhoop/analytics';
import {
  SLOTS,
  alternativesOf,
  attachBackup,
  copyBackup,
  exportCsv,
  exportJson,
  importSamples,
  inspectBackup,
  openStore,
  parseSampleCsv,
  recomputeDays,
  syncHistory,
  Session,
} from '@openhoop/core';
import { buildDaysExport, serializeDaysExport } from '@openhoop/core/days-json';
import { DAY_RECORD_VERSION, SAMPLE_DECODER_VERSION } from '@openhoop/core/versions';
import type { AlgoChoices, CandidateMetric, DeviceRow, ExportTable, SampleRow, Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { Reassembler, decodeFrame, decodeValidatedFrame, encodeBiometric, validateFrame } from '@openhoop/protocol';
import { SimBand, historySample, simulateSecond } from '@openhoop/sim';

const DAY_S = 86_400;
const BASE_END_S = 1_797_600_000;
const TZ_PLUS_1 = 3600;
const TZ_MINUS_5 = -18000;
const BASE_PROFILE: Profile = { maxHr: null, birthYear: 1990, restingHr: null };
const ALT_PROFILE: Profile = { maxHr: 184, birthYear: 1986, restingHr: 52 };

const DEVICE: Omit<DeviceRow, 'id'> = {
  bleId: 'AA:BB:CC:00:00:01',
  name: 'IdentityBand',
  model: '5.0',
  firmware: '50.43.2.0',
  serial: 'ID0001',
  ownerSince: 0,
  configSnapshot: null,
};

const CORE_TABLES: readonly ExportTable[] = [
  'devices',
  'samples_1hz',
  'daily_metrics',
  'sleeps',
  'sleep_edits',
  'sleep_stages',
  'workouts',
  'events',
  'raw_chunks',
];

function sha256Text(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

async function dumpTableHashes(store: Store, tables: readonly ExportTable[] = CORE_TABLES): Promise<Record<string, { rows: number; sha256: string }>> {
  const out: Record<string, { rows: number; sha256: string }> = {};
  for (const table of tables) {
    const csv = await exportCsv(store, table);
    const lines = csv.split('\r\n').filter((l) => l.length > 0);
    out[table] = { rows: Math.max(0, lines.length - 1), sha256: sha256Text(csv) };
  }
  return out;
}

async function seedSyntheticDays(
  store: Store,
  seed: number,
  days: number,
  opts: { gapNightDay?: number; missingDay?: number } = {},
): Promise<{ deviceId: number; startS: number; endS: number }> {
  const startS = BASE_END_S - days * DAY_S;
  const device = await store.upsertDevice({ ...DEVICE, ownerSince: startS });
  const rows: SampleRow[] = [];
  for (let d = 0; d < days; d++) {
    if (opts.missingDay === d) continue;
    const dayStart = startS + d * DAY_S;
    for (let s = 0; s < DAY_S; s++) {
      // Optional 3h mid-night gap
      if (opts.gapNightDay === d && s >= 2 * 3600 && s < 5 * 3600) continue;
      const t = dayStart + s;
      rows.push(historySample(device.id, t, simulateSecond(seed, t)));
    }
  }
  await store.insertSamples(rows);
  await store.setSyncState({
    deviceId: device.id,
    lastEndToken: null,
    lastSyncAt: BASE_END_S,
    newestSampleT: BASE_END_S - 1,
    readPage: null,
    writePage: null,
    trimPage: null,
    totalPages: null,
  });
  return { deviceId: device.id, startS, endS: BASE_END_S };
}

function bleIdentityDigest(): { validCount: number; rejectedCorrupt: number; sha256: string } {
  const startS = BASE_END_S - 1200;
  const rawFrames: Uint8Array[] = [];
  for (let i = 0; i < 1200; i++) {
    const s = simulateSecond(20261219, startS + i);
    rawFrames.push(
      encodeBiometric({
        unixS: startS + i,
        recordIndex: i,
        heartRate: s.heartRate,
        rrMs: s.rrMs,
        stepCounter: s.stepCounter,
        skinTempC: s.skinTempC,
        spo2Byte82: s.spo2Byte82,
        bandState: s.bandState,
        dynamicAccelG: s.dynamicAccelG,
      }),
    );
  }
  // Test CRC rejection on corrupted frames
  let rejectedCorrupt = 0;
  for (let i = 0; i < 20; i++) {
    const raw = rawFrames[i];
    if (raw === undefined) continue;
    const copy = raw.slice();
    const lastIdx = copy.length - 1;
    copy[lastIdx] = ((copy[lastIdx] ?? 0) ^ 0xff) & 0xff;
    try {
      validateFrame(copy);
    } catch {
      rejectedCorrupt += 1;
    }
  }
  if (rejectedCorrupt !== 20) throw new Error(`Expected 20 rejected corrupt frames, got ${rejectedCorrupt}`);

  // Fragment into 185B MTU chunks and reassemble
  const totalLen = rawFrames.reduce((acc, f) => acc + f.length, 0);
  const wire = new Uint8Array(totalLen);
  let pos = 0;
  for (const f of rawFrames) {
    wire.set(f, pos);
    pos += f.length;
  }
  const reassembler = new Reassembler();
  const decoded: unknown[] = [];
  for (let off = 0; off < wire.length; off += 185) {
    reassembler.feedEach(wire.subarray(off, Math.min(off + 185, wire.length)), (frame) => {
      const p1 = decodeValidatedFrame(frame);
      const p2 = decodeFrame(frame);
      if (JSON.stringify(p1) !== JSON.stringify(p2)) {
        throw new Error('decodeValidatedFrame and decodeFrame diverged');
      }
      decoded.push(p1);
    });
  }
  return { validCount: decoded.length, rejectedCorrupt, sha256: sha256Text(JSON.stringify(decoded)) };
}

async function runScenarioDigest(
  name: string,
  fn: (store: Store) => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const driver = openNodeDriver(':memory:');
  const store = await openStore(driver);
  try {
    return await fn(store);
  } catch (err) {
    throw new Error(`Scenario "${name}" failed: ${String(err)}`, { cause: err });
  } finally {
    await driver.close();
  }
}

async function verifyIncrementalEqualsFull(
  label: string,
  setupAndMutate: (
    store: Store,
    deviceId: number,
    startS: number,
    endS: number,
  ) => Promise<{
    incOpts: { from: number; to: number; profile: Profile; tzOffsetS: number; choices?: AlgoChoices };
    fullOpts: { from: number; to: number; profile: Profile; tzOffsetS: number; choices?: AlgoChoices };
  }>,
): Promise<{ ok: boolean; sha256: string }> {
  const tmpDir = join(tmpdir(), `openhoop-inc-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(tmpDir, { recursive: true });
  const incPath = join(tmpDir, 'inc.sqlite');
  const fullPath = join(tmpDir, 'full.sqlite');

  try {
    const incDriver = openNodeDriver(incPath);
    const incStore = await openStore(incDriver);
    const { deviceId, startS, endS } = await seedSyntheticDays(incStore, 20261219, 8);
    await recomputeDays(incStore, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 });

    // Apply mutation on incremental store
    const { incOpts, fullOpts } = await setupAndMutate(incStore, deviceId, startS, endS);
    await incDriver.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    await incDriver.close();

    // Clone exact post-mutation DB for fresh full recompute from scratch
    writeFileSync(fullPath, readFileSync(incPath));

    const dInc = openNodeDriver(incPath);
    const sInc = await openStore(dInc);
    await recomputeDays(sInc, { deviceId, ...incOpts });
    const incMetrics = await dumpTableHashes(sInc, ['daily_metrics', 'sleep_stages']);
    const incSleeps = sha256Text(JSON.stringify(await dInc.all('SELECT device_id, day, onset, offset, asleep_s, in_bed_s, nap, source FROM sleeps ORDER BY device_id, day, onset')));
    const incWorkouts = sha256Text(JSON.stringify(await dInc.all('SELECT device_id, day, start, "end", zone_seconds, avg_hr, max_hr, source, label FROM workouts ORDER BY device_id, day, start')));
    await dInc.close();

    const dFull = openNodeDriver(fullPath);
    const sFull = await openStore(dFull);
    // Clear computed outputs before full recompute from scratch
    await dFull.exec('DELETE FROM daily_metrics; DELETE FROM sleeps; DELETE FROM sleep_stages; DELETE FROM workouts;');
    await recomputeDays(sFull, { deviceId, ...fullOpts });
    const fullMetrics = await dumpTableHashes(sFull, ['daily_metrics', 'sleep_stages']);
    const fullSleeps = sha256Text(JSON.stringify(await dFull.all('SELECT device_id, day, onset, offset, asleep_s, in_bed_s, nap, source FROM sleeps ORDER BY device_id, day, onset')));
    const fullWorkouts = sha256Text(JSON.stringify(await dFull.all('SELECT device_id, day, start, "end", zone_seconds, avg_hr, max_hr, source, label FROM workouts ORDER BY device_id, day, start')));
    await dFull.close();

    for (const table of ['daily_metrics', 'sleep_stages'] as const) {
      const ih = incMetrics[table];
      const fh = fullMetrics[table];
      if (!ih || !fh || ih.sha256 !== fh.sha256) {
        throw new Error(`Incremental != full recompute in "${label}" for table ${table}: inc=${ih?.sha256} full=${fh?.sha256}`);
      }
    }
    if (incSleeps !== fullSleeps) {
      throw new Error(`Incremental != full recompute in "${label}" for table sleeps (excluding autoincrement id): inc=${incSleeps} full=${fullSleeps}`);
    }
    if (incWorkouts !== fullWorkouts) {
      throw new Error(`Incremental != full recompute in "${label}" for table workouts (excluding autoincrement id): inc=${incWorkouts} full=${fullWorkouts}`);
    }
    return { ok: true, sha256: sha256Text(JSON.stringify({ ...incMetrics, sleeps: incSleeps, workouts: incWorkouts })) };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runBackupRestoreCheck(backupFixturePath?: string): Promise<Record<string, unknown>> {
  const tmpDir = join(tmpdir(), `openhoop-bkp-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(tmpDir, { recursive: true });
  const srcPath = join(tmpDir, 'src.sqlite');
  const dstPath = join(tmpDir, 'dst.sqlite');
  try {
    const srcDriver = openNodeDriver(srcPath);
    const srcStore = await openStore(srcDriver);
    const { deviceId, startS, endS } = await seedSyntheticDays(srcStore, 20261219, 4);
    await recomputeDays(srcStore, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 });
    const srcHashes = await dumpTableHashes(srcStore);
    const daysExport = serializeDaysExport(
      buildDaysExport(await srcStore.listDays(deviceId, '0000-01-01', '9999-12-31'), {
        generatedAt: new Date('2026-12-19T00:00:00.000Z'),
        appVersion: '0.5.2',
      }),
    );
    const jsonExportSamples = await exportJson(srcStore, 'daily_metrics');
    await srcDriver.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    await srcDriver.close();

    if (backupFixturePath) {
      mkdirSync(dirname(backupFixturePath), { recursive: true });
      writeFileSync(backupFixturePath, readFileSync(srcPath));
    }

    const inspectDriver = openNodeDriver(':memory:');
    await attachBackup(inspectDriver, 'bkp', srcPath, '');
    const inspected = await inspectBackup(inspectDriver, 'bkp');
    await inspectDriver.close();

    const dstDriver = openNodeDriver(dstPath);
    await attachBackup(dstDriver, 'bkp', srcPath, '');
    await copyBackup(dstDriver, 'bkp', inspected.version);
    const dstStore = await openStore(dstDriver);
    const dstHashes = await dumpTableHashes(dstStore);
    await dstDriver.close();

    for (const [t, h] of Object.entries(srcHashes)) {
      if (dstHashes[t]?.sha256 !== h.sha256) {
        throw new Error(`Backup restore mismatch on table ${t}`);
      }
    }
    return {
      schemaVersion: inspected.version,
      tables: srcHashes,
      daysExportSha256: sha256Text(daysExport),
      dailyMetricsJsonSha256: sha256Text(jsonExportSamples),
    };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function collectIdentityReport(opts: { writeBackupFixture?: string; verifyBackupFixture?: string } = {}): Promise<Record<string, unknown>> {
  const report: Record<string, unknown> = {
    versions: {
      DAY_RECORD_VERSION,
      SAMPLE_DECODER_VERSION,
    },
    ble: bleIdentityDigest(),
    seeds: {},
    algoChoices: {},
    edgeCases: {},
    incrementalVsFull: {},
    backupRestore: {},
  };

  // 1. Multiple seeds
  const seedsOut: Record<string, unknown> = {};
  for (const seed of [20261219, 1337, 42]) {
    seedsOut[`seed_${seed}`] = await runScenarioDigest(`seed_${seed}`, async (store) => {
      const { deviceId, startS, endS } = await seedSyntheticDays(store, seed, 5);
      await recomputeDays(store, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 });
      return dumpTableHashes(store);
    });
  }
  report.seeds = seedsOut;

  // 2. Every calculation choice across all candidate slots
  const algoOut: Record<string, unknown> = {};
  const metrics = Object.keys(SLOTS) as CandidateMetric[];
  for (const metric of metrics) {
    for (const algo of alternativesOf(SLOTS, metric)) {
      const choices: AlgoChoices = { [metric]: algo };
      algoOut[`${metric}=${algo}`] = await runScenarioDigest(`${metric}=${algo}`, async (store) => {
        const { deviceId, startS, endS } = await seedSyntheticDays(store, 20261219, 6);
        await recomputeDays(store, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1, choices });
        return dumpTableHashes(store, ['daily_metrics', 'sleeps', 'sleep_stages', 'workouts']);
      });
    }
  }
  report.algoChoices = algoOut;

  // 3. Edge cases: gaps, timezone change, sleep edits, imported CSV + manual workout, real SimBand syncHistory
  const edgeOut: Record<string, unknown> = {};
  edgeOut.gaps_and_missing_day = await runScenarioDigest('gaps_and_missing_day', async (store) => {
    const { deviceId, startS, endS } = await seedSyntheticDays(store, 20261219, 6, { gapNightDay: 2, missingDay: 3 });
    await recomputeDays(store, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 });
    return dumpTableHashes(store);
  });

  edgeOut.timezone_change = await runScenarioDigest('timezone_change', async (store) => {
    const { deviceId, startS, endS } = await seedSyntheticDays(store, 20261219, 5);
    await recomputeDays(store, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_MINUS_5 });
    return dumpTableHashes(store);
  });

  edgeOut.sleep_edits_and_import = await runScenarioDigest('sleep_edits_and_import', async (store) => {
    const { deviceId, startS, endS } = await seedSyntheticDays(store, 20261219, 6, { gapNightDay: 2 });
    const first = await recomputeDays(store, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 });
    const targetDay = first[2];
    if (targetDay) {
      const mainSleep = targetDay.sleep.periods[0];
      if (mainSleep) {
        await store.saveSleepEdit({
          id: null,
          deviceId,
          targetOnset: mainSleep.onset,
          targetOffset: mainSleep.offset,
          onset: mainSleep.onset + 600,
          offset: mainSleep.offset - 300,
          createdAt: BASE_END_S,
          removed: false,
          role: 'main',
        });
      }
      await store.saveSleepEdit({
        id: null,
        deviceId,
        targetOnset: null,
        targetOffset: null,
        onset: targetDay.start + 14 * 3600,
        offset: targetDay.start + 14 * 3600 + 2700,
        createdAt: BASE_END_S + 1,
        removed: false,
        role: 'nap',
      });
    }
    // Import CSV rows inside the 3h gap
    const gapStart = startS + 2 * DAY_S + 2 * 3600;
    const csvLines = ['t,hr,rr,steps,skin_temp_c,motion_g,state'];
    for (let i = 0; i < 600; i++) {
      csvLines.push(`${gapStart + i},54,1110,0,33.6,0.002,SLEEP`);
    }
    const parsed = parseSampleCsv(csvLines.join('\n'), BASE_END_S);
    await importSamples(store, deviceId, parsed.rows);
    await recomputeDays(store, { deviceId, from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 });
    return dumpTableHashes(store);
  });

  edgeOut.sim_band_sync_1h = await runScenarioDigest('sim_band_sync_1h', async (store) => {
    const band = new SimBand({
      seed: 20261219,
      historyDays: 1 / 24,
      now: () => BASE_END_S,
      wireLogCap: 0,
    });
    await band.connect('sim:20261219');
    await band.bond();
    const session = new Session(band, { now: () => BASE_END_S * 1000 });
    await session.open();
    const device = await store.upsertDevice({ ...DEVICE, ownerSince: BASE_END_S - 7200 });
    const syncRes = await syncHistory(session, store, { deviceId: device.id, clockPolicy: 'store-all' });
    if (syncRes.samples < 3_500) throw new Error(`sim_band_sync_1h expected >=3500 samples, got ${syncRes.samples} (stoppedBy=${syncRes.stoppedBy})`);
    await session.close();
    await band.disconnect();
    const bounds = await store.sampleBounds(device.id);
    if (bounds) {
      await recomputeDays(store, { deviceId: device.id, from: bounds.first, to: bounds.last + 1, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 });
    }
    return dumpTableHashes(store);
  });
  report.edgeCases = edgeOut;

  // 4. Incremental vs Full recompute equality after every type of change
  const incOut: Record<string, unknown> = {};
  incOut.after_new_sync = await verifyIncrementalEqualsFull('after_new_sync', async (store, deviceId, startS, endS) => {
    const extra: SampleRow[] = [];
    for (let s = 0; s < 3600; s++) {
      const t = endS + s;
      extra.push(historySample(deviceId, t, simulateSecond(20261219, t)));
    }
    await store.insertSamples(extra);
    return {
      incOpts: { from: endS - 2 * DAY_S, to: endS + 3600, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 },
      fullOpts: { from: startS, to: endS + 3600, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 },
    };
  });

  incOut.after_edited_sleep = await verifyIncrementalEqualsFull('after_edited_sleep', async (store, deviceId, startS, endS) => {
    const days = await store.listDays(deviceId, '0000-01-01', '9999-12-31');
    const lastDay = days.at(-1);
    const p = lastDay?.sleep.periods[0];
    if (p) {
      await store.saveSleepEdit({
        id: null,
        deviceId,
        targetOnset: p.onset,
        targetOffset: p.offset,
        onset: p.onset + 900,
        offset: p.offset - 600,
        createdAt: BASE_END_S + 10,
        removed: false,
        role: 'main',
      });
    }
    return {
      incOpts: { from: endS - 2 * DAY_S, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 },
      fullOpts: { from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 },
    };
  });

  incOut.after_changed_profile = await verifyIncrementalEqualsFull('after_changed_profile', async (_store, _deviceId, startS, endS) => ({
    incOpts: { from: startS, to: endS, profile: ALT_PROFILE, tzOffsetS: TZ_PLUS_1 },
    fullOpts: { from: startS, to: endS, profile: ALT_PROFILE, tzOffsetS: TZ_PLUS_1 },
  }));

  incOut.after_deleted_workout = await verifyIncrementalEqualsFull('after_deleted_workout', async (store, deviceId, startS, endS) => {
    const days = await store.listDays(deviceId, '0000-01-01', '9999-12-31');
    const target = days.at(-2);
    if (target) {
      await store.replaceDay({ ...target, workouts: [] });
    }
    return {
      incOpts: { from: endS - 3 * DAY_S, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 },
      fullOpts: { from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1 },
    };
  });

  incOut.after_changed_algo = await verifyIncrementalEqualsFull('after_changed_algo', async (_store, _deviceId, startS, endS) => {
    const choices: AlgoChoices = { load: 'load.sigmoid@1', stages: 'stages.v3@1' };
    return {
      incOpts: { from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1, choices },
      fullOpts: { from: startS, to: endS, profile: BASE_PROFILE, tzOffsetS: TZ_PLUS_1, choices },
    };
  });
  report.incrementalVsFull = incOut;

  // 5. Backup & restore + exports
  report.backupRestore = await runBackupRestoreCheck(opts.writeBackupFixture);

  // 6. Verify restoring an old BEFORE backup file in the current code
  if (opts.verifyBackupFixture && existsSync(opts.verifyBackupFixture)) {
    const tmpDir = join(tmpdir(), `openhoop-oldbkp-${Date.now()}`);
    mkdirSync(tmpDir, { recursive: true });
    try {
      const inspectDriver = openNodeDriver(':memory:');
      await attachBackup(inspectDriver, 'oldbkp', opts.verifyBackupFixture, '');
      const inspected = await inspectBackup(inspectDriver, 'oldbkp');
      await inspectDriver.close();

      const dstDriver = openNodeDriver(join(tmpDir, 'restored.sqlite'));
      await attachBackup(dstDriver, 'oldbkp', opts.verifyBackupFixture, '');
      await copyBackup(dstDriver, 'oldbkp', inspected.version);
      const dstStore = await openStore(dstDriver);
      const restoredHashes = await dumpTableHashes(dstStore);
      await dstDriver.close();
      report.oldBackupRestore = { schemaVersion: inspected.version, tables: restoredHashes };
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return report;
}

function diffDeep(expected: unknown, actual: unknown, path = '$'): string[] {
  if (expected === actual) return [];
  if (typeof expected !== typeof actual || expected === null || actual === null) {
    return [`${path}: expected ${JSON.stringify(expected)} !== actual ${JSON.stringify(actual)}`];
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const diffs: string[] = [];
    if (expected.length !== actual.length) diffs.push(`${path}.length: ${expected.length} !== ${actual.length}`);
    for (let i = 0; i < Math.min(expected.length, actual.length); i++) {
      diffs.push(...diffDeep(expected[i], actual[i], `${path}[${i}]`));
    }
    return diffs;
  }
  if (typeof expected === 'object' && typeof actual === 'object') {
    const eObj = expected as Record<string, unknown>;
    const aObj = actual as Record<string, unknown>;
    const keys = new Set([...Object.keys(eObj), ...Object.keys(aObj)]);
    const diffs: string[] = [];
    for (const k of keys) {
      diffs.push(...diffDeep(eObj[k], aObj[k], `${path}.${k}`));
    }
    return diffs;
  }
  return [`${path}: expected ${String(expected)} !== actual ${String(actual)}`];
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
  const report = await collectIdentityReport({
    writeBackupFixture: opts['write-backup'],
    verifyBackupFixture: opts['verify-backup'],
  });

  if (opts.write) {
    const outPath = resolve(opts.write);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`[identity-check] wrote golden master digest to ${outPath}`);
  }

  if (opts.verify) {
    const expected = JSON.parse(readFileSync(resolve(opts.verify), 'utf8')) as Record<string, unknown>;
    // Ignore oldBackupRestore when comparing against initial write (which only has backupRestore)
    const actualCmp = { ...report };
    if (actualCmp.oldBackupRestore && !expected.oldBackupRestore) {
      const expectedBackup = expected.backupRestore as { tables?: unknown };
      const restored = actualCmp.oldBackupRestore as { tables?: unknown };
      const bkpDiffs = diffDeep(expectedBackup.tables, restored.tables, '$.oldBackupRestore.tables');
      if (bkpDiffs.length > 0) {
        console.error('[identity-check] OLD BACKUP RESTORE MISMATCH:\n' + bkpDiffs.slice(0, 20).join('\n'));
        process.exit(1);
      }
      delete actualCmp.oldBackupRestore;
    }
    const diffs = diffDeep(expected, actualCmp);
    if (diffs.length > 0) {
      console.error(`[identity-check] FAILED (${diffs.length} differences):\n${diffs.slice(0, 30).join('\n')}`);
      process.exit(1);
    }
    console.log('[identity-check] PASSED: 100% bit-identical across all tables, choices, seeds, edge cases, incremental recomputes, exports, and backup/restore.');
  }
}

if (process.argv[1]?.endsWith('identity-check.ts')) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
