/**
 * Runs a deterministic 10-day simulated-band physiological snapshot in memory using
 * `@openhoop/sim` + `@openhoop/core` so PRs touching analytics, core, or sim can be
 * compared day-by-day across every DayRecord metric against the base commit.
 */
import { writeFileSync } from 'node:fs';
import type { Profile } from '@openhoop/analytics';
import { openStore, recomputeDays } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { SimBand, seedHistory } from '@openhoop/sim';

const DAY_S = 86_400;
const TZ_S = 3_600;
const FIXED_NOW_S = 1_781_524_800; // 2026-06-15T12:00:00Z — fixed so base vs head timestamps match identically
const DEFAULT_DAYS = 10;
const DEFAULT_SEED = 42;
const PROFILE: Profile = { maxHr: 190, birthYear: 1995, restingHr: null };

interface DaySnapshot {
  index: number;
  day: string;
  readiness: number | null;
  readinessCalibrating: boolean;
  load: number | null;
  sleepScore: number | null;
  asleepMin: number | null;
  inBedMin: number | null;
  hrv: number | null;
  restingHr: number | null;
  respiratoryRate: number | null;
  spo2: number | null;
  skinTempC: number | null;
  skinTempDevC: number | null;
  sleepNeedMin: number | null;
  sleepDebtMin: number | null;
  sleepConsistency: number | null;
  sleepRegularity: number | null;
  hrDipPct: number | null;
  stageWakeMin: number | null;
  stageLightMin: number | null;
  stageDeepMin: number | null;
  stageRemMin: number | null;
  contribHrv: number | null;
  contribSleep: number | null;
  contribRhr: number | null;
  steps: number | null;
  workoutsCount: number;
  activeMin: number | null;
  stressAvg: number | null;
  wornHours: number | null;
  flags: string[];
}

function round(val: number | null | undefined, digits = 2): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

function secondsToMin(sec: number | null | undefined): number | null {
  return sec === null || sec === undefined || !Number.isFinite(sec) ? null : round(sec / 60, 1);
}

async function run(): Promise<void> {
  const args = process.argv.slice(2);
  let outFile = '';
  let days = DEFAULT_DAYS;
  let seed = DEFAULT_SEED;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--out' && args[i + 1]) outFile = args[++i] ?? '';
    else if (arg === '--days' && args[i + 1]) days = Number(args[++i]) || DEFAULT_DAYS;
    else if (arg === '--seed' && args[i + 1]) seed = Number(args[++i]) || DEFAULT_SEED;
  }

  const startedAt = Date.now();
  const driver = openNodeDriver(':memory:');
  try {
    const store = await openStore(driver);
    const ownerSince = FIXED_NOW_S - (days + 1) * DAY_S;
    const device = await store.upsertDevice({
      bleId: `sim:${seed}`,
      name: 'WHOOP SIM',
      model: '5.0',
      firmware: '50.38.1.0',
      serial: `SIM-${seed}`,
      ownerSince,
      configSnapshot: null,
    });

    const band = new SimBand({
      seed,
      historyDays: days,
      now: () => FIXED_NOW_S,
    });
    const seeded = await seedHistory(band, store, {
      deviceId: device.id,
      keepRecords: 0,
      nowS: FIXED_NOW_S,
    });

    const range = await store.sampleBounds(device.id);
    if (range !== null) {
      await recomputeDays(store, {
        deviceId: device.id,
        from: range.first,
        to: range.last + 1,
        profile: PROFILE,
        tzOffsetS: TZ_S,
      });
    }

    const records = await store.listDays(device.id, '0000-01-01', '9999-12-31');
    const snapshotDays: DaySnapshot[] = records.map((d, index) => {
      const stressScores = (d.stress?.windows ?? [])
        .map((w) => w.score)
        .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
      const stressAvg =
        stressScores.length > 0 ? round(stressScores.reduce((a, b) => a + b, 0) / stressScores.length, 2) : null;
      const stages = d.sleep.stages?.totals ?? null;

      return {
        index: index + 1,
        day: d.day,
        readiness: round(d.readiness.value, 1),
        readinessCalibrating: d.readinessCalibrating,
        load: round(d.load.value, 2),
        sleepScore: round(d.sleep.score.value, 1),
        asleepMin: secondsToMin(d.sleep.asleepS),
        inBedMin: secondsToMin(d.sleep.inBedS),
        hrv: round(d.hrv.value, 2),
        restingHr: round(d.restingHr.value, 2),
        respiratoryRate: round(d.respiratoryRate.value, 2),
        spo2: round(d.spo2.value, 2),
        skinTempC: round(d.skinTempC.value, 2),
        skinTempDevC: round(d.skinTempDeviationC.value, 2),
        sleepNeedMin: secondsToMin(d.sleep.need.value),
        sleepDebtMin: secondsToMin(d.sleep.debt.value),
        sleepConsistency: round(d.sleep.consistency.value, 1),
        sleepRegularity: round(d.sleep.regularity?.value, 1),
        hrDipPct: round(d.sleep.hrDip?.value, 1),
        stageWakeMin: secondsToMin(stages?.wake),
        stageLightMin: secondsToMin(stages?.light),
        stageDeepMin: secondsToMin(stages?.deep),
        stageRemMin: secondsToMin(stages?.rem),
        contribHrv: round(d.readinessContributions?.hrv, 2),
        contribSleep: round(d.readinessContributions?.sleep, 2),
        contribRhr: round(d.readinessContributions?.rhr, 2),
        steps: d.steps === null ? null : Math.round(d.steps),
        workoutsCount: d.workouts.length,
        activeMin: round(d.activeMinutes?.totalMinutes, 1),
        stressAvg,
        wornHours: d.worn?.value === null || d.worn?.value === undefined ? null : round(d.worn.value / 3600, 2),
        flags: [...d.flags].sort(),
      };
    });

    const payload = {
      seed,
      daysRequested: days,
      fixedNowS: FIXED_NOW_S,
      samplesSeeded: seeded.samples,
      elapsedMs: Date.now() - startedAt,
      days: snapshotDays,
    };

    const json = JSON.stringify(payload, null, 2);
    if (outFile) writeFileSync(outFile, json, 'utf8');
    else process.stdout.write(`${json}\n`);
  } finally {
    await driver.close();
  }
}

await run();
