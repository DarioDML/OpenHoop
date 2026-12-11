import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openStore } from '@openhoop/core';
import type { DayRecord, Derived } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const MAIN = join(ROOT, 'apps', 'cli', 'src', 'main.ts');
const APP_JSON = join(ROOT, 'apps', 'mobile', 'app.json');

const given = (value: number): Derived => ({ value, reason: null, coverage: 1, algo: 'test@1' });
const gone = (reason: string | null): Derived => ({ value: null, reason, coverage: null, algo: 'test@1' });

function syntheticDay(deviceId: number, day: string, start: number, overrides: Partial<DayRecord> = {}): DayRecord {
  return {
    deviceId,
    day,
    start,
    end: start + 86_400,
    tzOffsetS: 3_600,
    flags: [],
    sleep: { periods: [], asleepS: 27_000, inBedS: 30_000, need: given(28_500), debt: given(1_500), consistency: given(75), score: given(85) },
    hrv: given(55.4),
    restingHr: given(52.6),
    respiratoryRate: given(14.25),
    spo2: given(96.5),
    skinTempC: given(33.85),
    skinTempDeviationC: given(0.15),
    readiness: given(66.6),
    readinessCalibrating: false,
    readinessContributions: null,
    load: given(12.5),
    zoneSeconds: [],
    steps: 10_000,
    heartRate: { min: 45, avg: 65, max: 165 },
    workouts: [],
    ...overrides,
  };
}

function cli(...args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((done) => {
    execFile(process.execPath, ['--import', 'tsx', MAIN, ...args], { cwd: ROOT, env: { ...process.env, NO_COLOR: '1' } }, (error, _stdout, stderr) => {
      done({ code: error === null ? 0 : typeof error.code === 'number' ? error.code : 1, stderr });
    });
  });
}

let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'openhoop-days-file-'));
  const store = await openStore(openNodeDriver(join(dir, 'synthetic.db')));
  const device = await store.upsertDevice({ bleId: 'AA', name: null, model: null, firmware: null, serial: null, ownerSince: null, configSnapshot: null });
  const base = Date.UTC(2030, 0, 1) / 1000;
  await store.replaceDay(syntheticDay(device.id, '2030-01-03', base + 2 * 86_400, { readinessCalibrating: true, flags: ['clock-wrong'] }));
  await store.replaceDay(syntheticDay(device.id, '2030-01-01', base));
  await store.replaceDay(
    syntheticDay(device.id, '2030-01-02', base + 86_400, {
      sleep: { periods: [], asleepS: null, inBedS: null, need: gone('no-sleep'), debt: gone('no-sleep'), consistency: gone('no-sleep'), score: gone('no-sleep') },
      load: gone('insufficient-data'),
      hrv: gone(null),
      spo2: gone('no-data'),
      steps: null,
      flags: ['partial-day'],
    }),
  );
  await store.driver.close();
}, 120_000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('export --days on a synthetic database', () => {
  it('writes the same file, byte for byte', async () => {
    const target = join(dir, 'out');
    const run = await cli('export', '--days', '--dir', target, '--db', join(dir, 'synthetic.db'));
    expect(run.code, run.stderr).toBe(0);
    const text = readFileSync(join(target, 'openhoop_days.json'), 'utf8');
    const version = (JSON.parse(readFileSync(APP_JSON, 'utf8')) as { expo: { version: string } }).expo.version;
    expect(text).toMatch(/^\{\n {2}"generated_at": "\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z",\n/);
    expect(text).toContain(`\n  "app_version": ${JSON.stringify(version)},\n`);
    const stable = text
      .replace(/"generated_at": "[^"]+"/, '"generated_at": "<now>"')
      .replace(`"app_version": ${JSON.stringify(version)}`, '"app_version": "<app version>"');
    await expect(stable).toMatchFileSnapshot('./__snapshots__/openhoop_days.json');
  });
});
