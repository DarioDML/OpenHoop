import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openStore } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import type { MetricReport } from '@openhoop/core';
import { encodeBiometric, encodeOptical, toHex } from '@openhoop/protocol';
import { isRecord } from '@openhoop/protocol/guards';
import golden from '../../../packages/protocol/test/golden.json';
import { formatMetric, offNightLine } from '../src/commands/compare';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const MAIN = join(ROOT, 'apps', 'cli', 'src', 'main.ts');

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

function cli(...args: string[]): Promise<Run> {
  return new Promise((resolveRun) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', MAIN, ...args],
      { cwd: ROOT, maxBuffer: 256 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1' } },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolveRun({ code, stdout, stderr });
      },
    );
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error('not an object');
  return value;
}

function asList(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('not a list');
  return value;
}

function parseJson(run: Run): Record<string, unknown> {
  return asRecord(JSON.parse(run.stdout));
}

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'openhoop-cli-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe.concurrent('triage', () => {
  it('reports firmware 50.38.1.0 and an open state, and sends the simulator nothing but reads', async () => {
    const db = join(dir, 'triage-open.db');
    const out = join(dir, 'triage-open.json');
    const run = await cli('triage', '--sim=7', '--json', '--db', db, '--out', out, '--hr-seconds', '1', '--scan-seconds', '1');
    expect(run.code).toBe(0);
    const snapshot = parseJson(run);
    expect(snapshot.firmware).toBe('50.38.1.0');
    expect(snapshot.state).toBe('open');
    expect(asRecord(snapshot.verdict).label).toBe('OPEN');
    expect(snapshot.simulator).toEqual({ forbiddenReceived: 0, writesReceived: 0, dangerousReceived: 0 });
    expect(run.stderr).toContain('[7/7] Lock probe');
    expect(run.stderr).not.toContain('Bluetooth path');
    for (const step of Object.values(asRecord(snapshot.steps))) expect(asRecord(step).status).toBe('ok');

    const saved = asRecord(JSON.parse(readFileSync(out, 'utf8')));
    expect(saved.firmware).toBe('50.38.1.0');
    const store = await openStore(openNodeDriver(db));
    const [device] = await store.listDevices();
    expect(device?.firmware).toBe('50.38.1.0');
    expect(JSON.parse(device?.configSnapshot ?? 'null')).toMatchObject({ state: 'open', firmware: '50.38.1.0' });
    await store.driver.close();
  });

  it('reports locked for firmware 50.43.2.0 that withholds data and starts the verdict with LOCKED', async () => {
    const db = join(dir, 'triage-locked.db');
    const out = join(dir, 'triage-locked.json');
    const run = await cli(
      'triage',
      '--sim=7',
      '--sim-locked',
      '--sim-firmware',
      '50.43.2.0',
      '--db',
      db,
      '--out',
      out,
      '--hr-seconds',
      '1',
      '--scan-seconds',
      '1',
    );
    expect(run.code).toBe(0);
    const verdictLine = run.stdout.split('\n').find((line) => /^(OPEN|LOCKED|NO DATA)/.test(line));
    expect(verdictLine?.startsWith('LOCKED')).toBe(true);
    expect(run.stdout).toContain('REMINDER: never connect this band to the official WHOOP app');
    const saved = asRecord(JSON.parse(readFileSync(out, 'utf8')));
    expect(saved.state).toBe('locked');
    expect(saved.firmware).toBe('50.43.2.0');
    expect(asRecord(saved.verdict).line).toEqual(expect.stringMatching(/^LOCKED/));
    expect(saved.simulator).toEqual({ forbiddenReceived: 0, writesReceived: 0, dangerousReceived: 0 });
  }, 60_000);

  it('reports locked for firmware 50.42.1.0 via GET_HELLO rev 3 lock bit and cert counter', async () => {
    const db = join(dir, 'triage-locked-5042.db');
    const out = join(dir, 'triage-locked-5042.json');
    const run = await cli(
      'triage',
      '--sim=7',
      '--sim-locked',
      '--sim-firmware',
      '50.42.1.0',
      '--json',
      '--db',
      db,
      '--out',
      out,
      '--hr-seconds',
      '0',
      '--scan-seconds',
      '1',
    );
    expect(run.code).toBe(0);
    const snapshot = parseJson(run);
    expect(snapshot.state).toBe('locked');
    expect(snapshot.firmware).toBe('50.42.1.0');
    expect(asRecord(asRecord(snapshot.steps).lockProbe)).toMatchObject({
      state: 'locked',
      helloLocked: true,
      certRemainingS: 0,
    });
    expect(asRecord(snapshot.verdict).line).toEqual(expect.stringMatching(/^LOCKED/));
  }, 60_000);

  it('says the lock state is not set up instead of locked or unlocked, and shows what the hello reply reports', async () => {
    const args = ['--sim=7', '--sim-locked', '--sim-lock-uninitialized', '--sim-firmware', '50.43.2.0', '--hr-seconds', '0', '--scan-seconds', '1'];
    const run = await cli('triage', ...args, '--db', join(dir, 'triage-uninit.db'), '--out', join(dir, 'triage-uninit.json'));
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('hello lock NOT INITIALISED (0x80 set)');
    expect(run.stdout).not.toMatch(/hello lock (LOCKED|unlocked)/);
    expect(run.stdout).toMatch(/^LOCK NOT INITIALISED: /m);
    expect(run.stdout).toContain('on wrist yes, charging no, heart rate broadcast on');
    expect(run.stdout).toContain('signal processing 12.0.6, hardware 1.0.0.0, board (PCBA) 7');
    const snapshot: unknown = JSON.parse(readFileSync(join(dir, 'triage-uninit.json'), 'utf8'));
    const steps = asRecord(asRecord(snapshot).steps);
    expect(asRecord(snapshot).state).toBe('no-data');
    expect(asRecord(steps.lockProbe)).toMatchObject({ state: 'no-data', helloSupported: true, helloLocked: null, lockUninitialized: true });
    expect(asRecord(asRecord(steps.session).summary)).toMatchObject({
      onWrist: true,
      charging: false,
      hrBroadcast: true,
      sigprocVersion: '12.0.6',
      hwVersion: '1.0.0.0',
      pcbaId: 7,
    });
  }, 60_000);

  it('says why a sync brought nothing when the lock state is not set up', async () => {
    const run = await cli('sync', '--sim=7', '--sim-locked', '--sim-lock-uninitialized', '--sim-firmware', '50.43.2.0', '--owner-since', '2020-01-01', '--db', join(dir, 'sync-uninit.db'));
    expect(run.code).toBe(1);
    expect(run.stdout).toContain('its lock state is not set up yet or timed out');
    expect(run.stdout).not.toContain('The band is locked');
  }, 60_000);

  it('says GET_HELLO rev 3 is not supported on firmware 50.41.1.0', async () => {
    const run = await cli(
      'triage',
      '--sim=7',
      '--sim-firmware',
      '50.41.1.0',
      '--json',
      '--db',
      join(dir, 'triage-5041.db'),
      '--out',
      join(dir, 'triage-5041.json'),
      '--hr-seconds',
      '0',
      '--scan-seconds',
      '1',
    );
    expect(run.code).toBe(0);
    const snapshot = parseJson(run);
    expect(asRecord(asRecord(snapshot.steps).lockProbe)).toMatchObject({ helloSupported: false, helloLocked: null, certRemainingS: null });
  }, 60_000);

  it('warns about data-lock firmware even when the state is open', async () => {
    const run = await cli(
      'triage',
      '--sim=7',
      '--sim-firmware',
      '50.43.2.0',
      '--json',
      '--db',
      join(dir, 'triage-warn.db'),
      '--out',
      join(dir, 'triage-warn.json'),
      '--hr-seconds',
      '0',
      '--scan-seconds',
      '1',
    );
    expect(run.code).toBe(0);
    const snapshot = parseJson(run);
    expect(snapshot.state).toBe('open');
    expect(JSON.stringify(snapshot.warnings)).toContain('50.43 or later');
  });

  it('puts a wrong band clock in the verdict because sync will refuse', async () => {
    const run = await cli(
      'triage',
      '--sim=7',
      '--sim-clock-offset',
      '10800',
      '--json',
      '--db',
      join(dir, 'triage-clock.db'),
      '--out',
      join(dir, 'triage-clock.json'),
      '--hr-seconds',
      '0',
      '--scan-seconds',
      '1',
    );
    expect(run.code).toBe(0);
    const verdict = asRecord(parseJson(run).verdict);
    expect(verdict.label).toBe('OPEN');
    expect(verdict.clock).toEqual(expect.stringMatching(/^CLOCK OFF/));
    expect(verdict.line).toEqual(expect.stringContaining('`sync` will refuse'));
    expect(verdict.line).toEqual(expect.stringContaining('--ignore-clock'));
  });

  it('reaches no verdict but still finishes the independent steps when the bond is refused', async () => {
    const run = await cli(
      'triage',
      '--sim=7',
      '--sim-bond-refused',
      '--json',
      '--db',
      join(dir, 'triage-refused.db'),
      '--out',
      join(dir, 'triage-refused.json'),
      '--hr-seconds',
      '1',
      '--scan-seconds',
      '1',
    );
    expect(run.code).toBe(1);
    const snapshot = parseJson(run);
    const steps = asRecord(snapshot.steps);
    expect(asRecord(steps.deviceInformation).status).toBe('ok');
    expect(asRecord(steps.heartRate).status).toBe('ok');
    expect(asRecord(steps.bond).result).toBe('refused');
    expect(asRecord(steps.session).status).toBe('failed');
    expect(asRecord(steps.lockProbe).status).toBe('skipped');
    expect(snapshot.state).toBe('unknown');
    expect(run.stderr).toContain('pair the band in Windows Bluetooth settings');
    expect(run.stderr).toContain('NO VERDICT');
  });
});

describe('a simulated database', () => {
  const db = (): string => join(dir, 'sim.db');

  beforeAll(async () => {
    const run = await cli('sim', '--days', '3', '--seed', '7', '--db', db());
    expect(run.code, run.stderr).toBe(0);
  }, 120_000);

  it('lists the same three or more days in JSON with or without --wide', async () => {
    const run = await cli('days', '--json', '--db', db());
    expect(run.code).toBe(0);
    const days = parseJson(run).days;
    expect(Array.isArray(days)).toBe(true);
    expect(asList(days).length).toBeGreaterThanOrEqual(3);
    const wide = await cli('days', '--wide', '--json', '--db', db());
    expect(wide.code, wide.stderr).toBe(0);
    expect(wide.stdout).toEqual(run.stdout);
  });

  it('prints a readable table with the reason for a missing value', async () => {
    const run = await cli('days', '--last', '5', '--db', db());
    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/Date\s+Readiness\s+Load\s+Sleep score\s+HRV ms\s+Resting HR\s+Slept$/m);
    expect(run.stdout).toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('adds the extra columns with units only for days --wide', async () => {
    const run = await cli('days', '--wide', '--last', '2', '--db', db());
    expect(run.code, run.stderr).toBe(0);
    const lines = run.stdout.split('\n');
    expect(lines[0]?.split(/\s{2,}/).slice(7)).toEqual([
      'Breaths/min', 'SpO2 %', 'Skin °C', 'Wake min', 'Light min', 'Deep min', 'REM min', 'Steps',
    ]);
    const rows = lines.filter((line) => /^\d{4}-\d{2}-\d{2}/.test(line));
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.split(/\s{2,}/)).toHaveLength(15);
  });

  it('exports the database and one CSV per table', async () => {
    const target = join(dir, 'export');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'samples_1hz.csv'), 'from an earlier export');
    const run = await cli('export', '--dir', target, '--db', db());
    expect(run.code, run.stderr).toBe(0);
    const months = readdirSync(target).filter((name) => name.startsWith('samples_1hz'));
    expect(months.length).toBeGreaterThan(0);
    for (const name of months) expect(name).toMatch(/^samples_1hz_\d{4}-\d{2}\.csv$/);
    for (const name of [
      'openhoop.db',
      'devices.csv',
      'daily_metrics.csv',
      'sleeps.csv',
      'workouts.csv',
      'events.csv',
      'console_log.csv',
      'raw_chunks.csv',
    ]) {
      expect(existsSync(join(target, name)), name).toBe(true);
    }
    const metrics = readFileSync(join(target, 'daily_metrics.csv'), 'utf8').trim().split('\r\n');
    expect(metrics[0]).toBe('device_id,day,readiness,load,sleep_score,record');
    expect(metrics.length).toBeGreaterThanOrEqual(4);
    const copy = await openStore(openNodeDriver(join(target, 'openhoop.db')));
    expect((await copy.listDevices()).length).toBe(1);
    await copy.driver.close();
  });

  it('with --days writes only the days file, oldest first, matching the day records', async () => {
    const target = join(dir, 'export-json');
    const run = await cli('export', '--days', '--json', '--dir', target, '--db', db());
    expect(run.code, run.stderr).toBe(0);
    expect(readdirSync(target)).toEqual(['openhoop_days.json']);
    expect(parseJson(run).files).toHaveLength(1);

    const data = asRecord(JSON.parse(readFileSync(join(target, 'openhoop_days.json'), 'utf8')));
    expect(Object.keys(data)).toEqual(['generated_at', 'app_version', 'metrics', 'days']);
    expect(data.app_version).toMatch(/^\d+\.\d+\.\d+/);
    const exported = asList(data.days).map(asRecord);
    const stored = asList(parseJson(await cli('days', '--json', '--db', db())).days).map(asRecord);
    expect(exported.map((d) => d.day)).toEqual(stored.map((d) => d.day));
    expect(exported.map((d) => d.day)).toEqual(exported.map((d) => d.day).sort());
    for (const day of exported) {
      for (const key of Object.keys(asRecord(data.metrics))) {
        expect(day[key] === null || typeof day[key] === 'number', key).toBe(true);
      }
    }
  });

  it('with --days refuses the folder of the live database', async () => {
    const run = await cli('export', '--days', '--json', '--dir', dir, '--db', db());
    expect(run.code).toBe(1);
    expect(parseJson(run).error).toEqual(expect.stringContaining('live database'));
    expect(existsSync(join(dir, 'openhoop_days.json'))).toBe(false);
  });

  it('rebuilds from the raw archive to the same day records', async () => {
    const before = parseJson(await cli('days', '--json', '--db', db()));
    const rebuild = await cli('recompute', '--rebuild', '--db', db());
    expect(rebuild.code, rebuild.stderr).toBe(0);
    const after = parseJson(await cli('days', '--json', '--db', db()));
    expect(after).toEqual(before);
  }, 120_000);

  it('reads a stored profile outside the limits as not set', async () => {
    const path = join(dir, 'profile-damaged.db');
    const store = await openStore(openNodeDriver(path));
    for (const [stored, profile] of [
      ['{"birthYear":2999,"maxHr":-5,"restingHr":55}', { birthYear: null, maxHr: null, restingHr: 55 }],
      ['{"birthYear":1990.5,"maxHr":"188","restingHr":1e9}', { birthYear: null, maxHr: null, restingHr: null }],
      ['{"birthYear":1990,"maxHr":188,', { birthYear: null, maxHr: null, restingHr: null }],
    ] as const) {
      await store.setSetting('profile', stored);
      expect(parseJson(await cli('profile', '--json', '--db', path)).profile).toEqual(profile);
    }
    await store.driver.close();
  });

  it('stores and reads the profile', async () => {
    const saved = await cli('profile', '--birth-year', '1990', '--max-hr', '188', '--json', '--db', db());
    expect(saved.code).toBe(0);
    const read = parseJson(await cli('profile', '--json', '--db', db()));
    expect(read.profile).toEqual({ birthYear: 1990, maxHr: 188, restingHr: null });
    const bad = await cli('profile', '--max-hr', '400', '--db', db());
    expect(bad.code).toBe(2);
  });

  it('compare reports that a database without imported official data has nothing to compare', async () => {
    const run = await cli('compare', '--json', '--db', db());
    expect(run.code, run.stderr).toBe(0);
    expect(parseJson(run).metrics).toEqual([]);
    expect(run.stderr).toContain('nothing to compare');
    expect(run.stderr).toContain('openhoop profile');
  });
});

describe.concurrent('sync', () => {
  it('refuses without an owner-since date and explains why', async () => {
    const run = await cli('sync', '--sim=7', '--db', join(dir, 'sync-refuse.db'));
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain('owner-since');
    expect(run.stderr).toContain('previous owner');
    expect(run.stderr).toContain('discards them');
  });

  it('stores the owner-since date it is given and then syncs without the flag', async () => {
    const db = join(dir, 'sync-ok.db');
    const first = await cli('sync', '--sim=7', '--sim-days', '0', '--owner-since', '2020-01-01', '--json', '--db', db);
    expect(first.code, first.stderr).toBe(0);
    const store = await openStore(openNodeDriver(db));
    const [device] = await store.listDevices();
    expect(device?.ownerSince).toBe(Date.UTC(2020, 0, 1) / 1000 - -new Date(2020, 0, 1).getTimezoneOffset() * 60);
    await store.driver.close();
    const second = await cli('sync', '--sim=7', '--sim-days', '0', '--db', db);
    expect(second.code, second.stderr).toBe(0);
  }, 60_000);

  it('stops with clock when the band clock is 3 hours off, and explains what to do', async () => {
    const db = join(dir, 'sync-clock.db');
    const run = await cli('sync', '--sim=7', '--sim-days', '0', '--sim-clock-offset', '10800', '--owner-since', '2020-01-01', '--json', '--db', db);
    expect(run.code).toBe(1);
    expect(asRecord(parseJson(run).sync).stoppedBy).toBe('clock');
    expect(run.stderr).toMatch(/clock is off by 10[78]\d\d s/);
    expect(run.stderr).toContain('nothing was removed from it');
    expect(run.stderr).toContain('--ignore-clock');
    const store = await openStore(openNodeDriver(db));
    const [device] = await store.listDevices();
    expect(await store.listChunkIds(device?.id ?? -1)).toEqual([]);
    await store.driver.close();
  }, 60_000);

  it('syncs a band with a wrong clock under --ignore-clock and warns about it', async () => {
    const db = join(dir, 'sync-ignore-clock.db');
    const run = await cli(
      'sync',
      '--sim=7',
      '--sim-days',
      '0',
      '--sim-clock-offset',
      '10800',
      '--owner-since',
      '2020-01-01',
      '--ignore-clock',
      '--json',
      '--db',
      db,
    );
    expect(run.code, run.stderr).toBe(0);
    expect(asRecord(parseJson(run).sync)).toMatchObject({ stoppedBy: 'complete', discardedBeforeOwner: 0 });
    expect(run.stderr).toContain('records from before you owned the band may be stored');
  }, 60_000);

  it('rejects a malformed owner-since date', async () => {
    const run = await cli('sync', '--sim=7', '--owner-since', '31-01-2027', '--db', join(dir, 'sync-bad.db'));
    expect(run.code).toBe(2);
    expect(run.stderr).toContain('--owner-since');
  });
});

describe.concurrent('decode', () => {
  function syntheticFrame(name: string): string {
    const frame = golden.find((entry) => entry.name === `synthetic_${name}`);
    if (!frame) throw new Error(`Missing synthetic frame: ${name}`);
    return frame.hex;
  }

  it('prints biometric values and treats zero signal quality as absent', async () => {
    const { stdout } = await cli('decode', syntheticFrame('r18'));
    expect(stdout).toContain('RECORD: biometric, layout 18, index 7');
    expect(stdout).toContain('58 bpm');
    expect(stdout).toContain('R-R 1024, 980 ms');
    expect(stdout).toContain('1234 steps');
    expect(stdout).toContain('skin 34.12 °C');
    expect(stdout).toContain('band SLEEP');
    expect(stdout).toContain('signal quality absent');
    const cold = await cli('decode', syntheticFrame('r18_cold'));
    expect(cold.stdout).toContain('skin absent');
  });

  it('shows a real signal quality and zero steps even when heart rate is absent', async () => {
    const frame = encodeBiometric({ recordIndex: 1, unixS: 1, heartRate: 0, hrQuality: 200, stepCounter: 0 });
    const { stdout } = await cli('decode', toHex(frame));
    expect(stdout).toContain('heart rate absent');
    expect(stdout).toContain(', 0 steps,');
    expect(stdout).toContain('signal quality 200/255');
  });

  it('summarizes sample counts and rates without dumping sample arrays', async () => {
    const file = join(dir, 'sample-records.txt');
    writeFileSync(file, ['r21', 'r26', 'ecg_r16', 'ecg_r17'].map(syntheticFrame).join('\n'));
    const { stdout } = await cli('decode', file);
    expect(stdout).toContain('accel 5 samples, gyro 5 samples, 5 Hz');
    expect(stdout).toMatch(/compactOptical, .*, 25 samples, rate absent/);
    expect(stdout).toMatch(/ecgRaw, .*, 6 samples, rate absent/);
    expect(stdout).toMatch(/ecgFiltered, .*, 5 samples, rate absent/);
    expect(stdout).not.toMatch(/100005|131071|1017|600, 601/);
  });

  it('distinguishes optical block counts from the sampling rate', async () => {
    const blocks = [3, 0, 0, 3, 3].map((count) => ({
      sourceA: 1, driveA: 0, sourceB: 2, driveB: 0,
      detectorA: 3, rangeA: 32, offsetA: 0, detectorB: 4, rangeB: 32, offsetB: 0,
      slotA: Array<number>(count).fill(100), slotB: Array<number>(count).fill(200),
    }));
    const frame = encodeOptical({ recordIndex: 1, unixS: 1, blocks });
    const { stdout } = await cli('decode', toHex(frame));
    expect(stdout).toContain('samples per slot by block [3, 0, 0, 3, 3], rate 3 Hz');
  });

  it('keeps the original record summary and structured values in --json', async () => {
    const run = await cli('decode', syntheticFrame('r18'), '--json');
    const entry = asRecord(asList(parseJson(run).packets)[0]);
    expect(entry.text).toBe('RECORD: biometric, layout 18, index 7, 2026-09-21T14:13:20Z');
    expect(asRecord(entry.packet).record).toMatchObject({ rrMs: [1024, 980], hrQuality: 0 });
  });

  it('prints a COMMAND frame for GET_HELLO', async () => {
    const run = await cli('decode', 'aa0108000001e67123019101363e5c8d');
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('COMMAND');
    expect(run.stdout).toContain('GET_HELLO');
  });

  it('names a charger status event from an MG band and prints what it decoded', async () => {
    const run = await cli('decode', 'aa011400010021b1303c7500fe65086b5118040001020000ba53f756');
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('CHARGER_STATUS_CHANGED (117)');
    expect(run.stdout).toContain('"chargerStatus":2');
  });

  it('reads hex lines from a file and reports a bad frame', async () => {
    const { writeFileSync } = await import('node:fs');
    const file = join(dir, 'frames.txt');
    writeFileSync(file, '# one good, one bad\naa0108000001e67123019101363e5c8d\naa0108000001e67123019101363e5c00\n');
    const run = await cli('decode', file, '--json');
    expect(run.code).toBe(1);
    const packets = asList(parseJson(run).packets);
    expect(packets.length).toBe(2);
    expect(JSON.stringify(packets[1])).toContain('INVALID FRAME');
  });
});

describe.concurrent('usage', () => {
  it('rejects unknown commands and options with exit code 2', async () => {
    expect((await cli('frobnicate')).code).toBe(2);
    expect((await cli('days', '--nope')).code).toBe(2);
    const stray = await cli('days', '--sim-locked');
    expect(stray.code).toBe(2);
    expect(stray.stderr).toContain('only works together with --sim');
  });

  it('prints help', async () => {
    const run = await cli('help');
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('triage');
    expect(run.stdout).toContain('run against a real band on Windows only');
    expect(run.stdout).toContain('days [--last n] [--wide]');
    expect(run.stdout).toContain('--ignore-clock');
    expect(run.stdout).toContain('--sim-clock-offset');
  });

  it('keeps stdout to one JSON document even when the command fails', async () => {
    const run = await cli('days', '--json', '--db', join(dir, 'empty.db'));
    expect(run.code).toBe(1);
    expect(parseJson(run).error).toEqual(expect.stringContaining('no device'));
  });
});

describe('compare formatting', () => {
  it('formatMetric prints one line per version and the at-baseline line', () => {
    const heldOut = { n: 10, bias: -0.6, sdDiff: 1.14, loaLow: -2.83, loaHigh: 1.63, mae: 1, ccc: 0.923, zCcc: 0.95 };
    const report: MetricReport = {
      metric: 'readiness',
      shared: 30,
      fitNights: 20,
      heldOutNights: 10,
      versions: [
        { algo: 'readiness.rec-rhr@1', probe: null, kind: 'current', available: 30, heldOut, params: null, verdict: 'current' },
        { algo: 'readiness.rec-rhr@2', probe: null, kind: 'candidate', available: 30, heldOut: { ...heldOut, mae: 0.8 }, params: null, verdict: 'no-worse' },
        { algo: 'readiness.rec-rhr@3', probe: null, kind: 'fitted', available: 28, heldOut: null, params: { top: 1.2 }, verdict: 'too-few' },
      ],
      nights: [{ day: '2026-03-02', heldOut: true, reference: 70, values: [68, 69, null] }],
      atBaseline: { n: 4, median: 75, q1: 67.5, q3: 82.5 },
    };
    const lines = formatMetric(report, false);
    expect(lines[0]).toContain('30 shared nights');
    expect(lines.filter((line) => line.includes('readiness.rec-rhr@'))).toHaveLength(3);
    expect(lines.some((line) => line.includes('no-worse'))).toBe(true);
    expect(lines.some((line) => line.includes('top=1.2'))).toBe(true);
    expect(lines.some((line) => /median 75.*67\.5.*82\.5/.test(line))).toBe(true);
    const withNights = formatMetric(report, true);
    expect(withNights.some((line) => line.includes('2026-03-02'))).toBe(true);
  });

  it('offNightLine prints the unusual-night rate against the healthy-control rate', () => {
    expect(offNightLine({ nights: 90, perThirty: 1 })).toBe(
      '  Unusual nights: 1.00 first alerts per 30 nights over 90 nights (Mishra et al. 2020: 0.66 alarms a month in 73 healthy controls)',
    );
    expect(offNightLine({ nights: 0, perThirty: 0 })).toBe('  Unusual nights: no nights with a usual range yet');
  });
});
