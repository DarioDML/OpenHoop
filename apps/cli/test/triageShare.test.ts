import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isRecord } from '@openhoop/protocol/guards';
import type { Snapshot } from '../src/commands/triage';
import { buildShareSummary, formatShareBlock } from '../src/commands/triage';
import { SHARE_JSON_ERROR } from '../src/main';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const MAIN = join(ROOT, 'apps', 'cli', 'src', 'main.ts');
const ENV = { os: 'linux 6.0.0 (x64)', node: 'v24.0.0' } as const;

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
      { cwd: ROOT, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1' } },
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

function extractShareBlock(stdout: string): string {
  const marker = 'Safe to post (copy only the block below):\n';
  const start = stdout.indexOf(marker);
  if (start === -1) throw new Error('share block marker not found');
  return stdout.slice(start + marker.length).trim();
}

describe('triage --share formatting', () => {
  it('excludes every private field and any unlisted future field from the safe-to-post block', () => {
    const privateValues = [
      '2031-07-19T04:55:11.987Z',
      'AA:BB:CC:11:22:33',
      'DD:EE:FF:44:55:66',
      '11:22:33:AA:BB:CC',
      'WHOOP-PRIVATE-FOUND',
      'WHOOP-PRIVATE-DEVICE',
      'WHOOP-PRIVATE-CHOSEN',
      'PRIVATE-WARNING-TEXT',
      '/Users/private-user/openhoop-data/triage-secret.json',
      'PRIVATE-VERDICT-LINE',
      'PRIVATE-VERDICT-EXPLANATION',
      'PRIVATE-NEXT-COMMAND',
      'CLOCK OFF: 987654 s',
      'private-service-uuid-9999',
      'private-char-uuid-8888',
      'SER-PRIVATE-987654321',
      'MODEL-PRIVATE-TAG',
      'PRIVATE-BOND-TEXT',
      'PRIVATE-FLAG-VAL',
      'deadbeefcafebabe',
      'PRIVATE-CONFIG-VAL',
      '0123456789abcdef',
      'FUTURE-SNAPSHOT-SECRET',
      'FUTURE-STEP-SECRET',
      '913',
      '887',
      '61',
      '67',
      '74',
      '83',
      '99.88.77',
      '4.3.2.1',
      '4242',
      '1899991111',
      '1899992222',
      '-1111',
      '1899990000',
      '4444',
      '5432',
      '77777',
      '16.8',
    ];

    const baseSnapshot: Snapshot = {
      version: 1,
      generatedAt: '2031-07-19T04:55:11.987Z',
      simulated: false,
      bluetoothPath: 'real',
      firmware: '50.43.2.0',
      state: 'locked',
      verdict: {
        label: 'LOCKED',
        line: 'LOCKED: PRIVATE-VERDICT-LINE',
        explanation: 'PRIVATE-VERDICT-EXPLANATION',
        nextCommand: 'PRIVATE-NEXT-COMMAND',
        clock: 'CLOCK OFF: 987654 s',
      },
      warnings: ['PRIVATE-WARNING-TEXT'],
      found: [{ id: 'AA:BB:CC:11:22:33', name: 'WHOOP-PRIVATE-FOUND', rssi: -61 }],
      device: { id: 'DD:EE:FF:44:55:66', name: 'WHOOP-PRIVATE-DEVICE', rssi: -52 },
      steps: {
        scan: { status: 'ok', chosen: { id: '11:22:33:AA:BB:CC', name: 'WHOOP-PRIVATE-CHOSEN', rssi: -47 } },
        gatt: {
          status: 'ok',
          services: [{ uuid: 'private-service-uuid-9999', characteristics: [{ uuid: 'private-char-uuid-8888', properties: ['read'] }] }],
        },
        deviceInformation: {
          status: 'ok',
          firmware: '50.43.2.0',
          serial: 'SER-PRIVATE-987654321',
          model: 'MODEL-PRIVATE-TAG',
          battery: 83,
        },
        heartRate: {
          status: 'ok',
          summary: {
            seconds: 10,
            notifications: 11,
            beats: 10,
            hr: { min: 61, avg: 67, max: 74 },
            rrIntervals: 2,
            rrSampleMs: [913, 887],
          },
        },
        bond: { status: 'ok', result: 'PRIVATE-BOND-TEXT' },
        session: {
          status: 'ok',
          summary: {
            firmware: '50.43.2.0',
            battery: 83,
            onWrist: true,
            charging: false,
            hrBroadcast: true,
            sigprocVersion: '99.88.77',
            hwVersion: '4.3.2.1',
            pcbaId: 4242,
            bandClockUnixS: 1899991111,
            laptopClockUnixS: 1899992222,
            clockOffsetS: -1111,
            dataRange: {
              readPage: 1234,
              writePage: 5678,
              trimPage: 111,
              totalPages: 131072,
              pagesBehind: 4444,
              newestUnix: 1899990000,
            },
            backlogHours: 16.8,
          },
        },
        featureFlags: {
          status: 'ok',
          keys: [{ index: 0, key: 'flag_alpha', valueText: 'PRIVATE-FLAG-VAL', valueHex: 'deadbeefcafebabe' }],
        },
        deviceConfig: {
          status: 'ok',
          keys: [{ index: 0, key: 'setting_beta', valueText: 'PRIVATE-CONFIG-VAL', valueHex: '0123456789abcdef' }],
        },
        lockProbe: {
          status: 'ok',
          state: 'locked',
          pagesBehind: 4444,
          sawHistory: false,
          sawRealtime: false,
          waitedMs: 5432,
          helloSupported: true,
          helloLocked: true,
          lockUninitialized: false,
          certRemainingS: 77777,
        },
      },
      snapshotFile: '/Users/private-user/openhoop-data/triage-secret.json',
    };

    // Simulate fields added to Snapshot and Snapshot.steps in the future.
    const snapshotWithFutureFields: Snapshot & { futureTopLevelField: string } = {
      ...baseSnapshot,
      steps: {
        ...baseSnapshot.steps,
        ...({ futureStep: { status: 'ok', secret: 'FUTURE-STEP-SECRET' } } as const),
      },
      futureTopLevelField: 'FUTURE-SNAPSHOT-SECRET',
    };

    const summary = buildShareSummary(snapshotWithFutureFields, ENV);
    const block = formatShareBlock(summary);
    const serialized = JSON.stringify(summary);

    expect(block).toContain('OS: linux 6.0.0 (x64)');
    expect(block).toContain('Node: v24.0.0');
    expect(block).toContain('Bluetooth: real');
    expect(block).toContain('Firmware: 50.43.2.0');
    expect(block).toContain('Verdict: LOCKED');
    expect(block).toContain('  bond: ok\n');
    expect(block).toContain('Feature flags (1): flag_alpha');
    expect(block).toContain('Device config (1): setting_beta');

    for (const secret of privateValues) {
      expect(block, `block leaked ${secret}`).not.toContain(secret);
      expect(serialized, `summary JSON leaked ${secret}`).not.toContain(secret);
    }
  });

  it('excludes error messages and skip reasons from failed and skipped steps', () => {
    const snapshot: Snapshot = {
      version: 1,
      generatedAt: '2031-07-19T04:55:11.987Z',
      simulated: false,
      bluetoothPath: 'real',
      firmware: null,
      state: 'unknown',
      verdict: null,
      warnings: [],
      found: [{ id: '99:88:77:66:55:44', name: 'WHOOP-SECRET-BAND', rssi: -55 }],
      device: { id: '99:88:77:66:55:44', name: 'WHOOP-SECRET-BAND', rssi: -55 },
      steps: {
        scan: { status: 'ok', chosen: { id: '99:88:77:66:55:44', name: 'WHOOP-SECRET-BAND', rssi: -55 } },
        gatt: { status: 'failed', error: 'connect failed for 99:88:77:66:55:44 (WHOOP-SECRET-BAND)' },
        deviceInformation: { status: 'skipped', reason: 'PRIVATE-SKIP-REASON-INFO' },
        heartRate: { status: 'skipped', reason: 'PRIVATE-SKIP-REASON-HR' },
        bond: { status: 'failed', error: 'pairing refused by 99:88:77:66:55:44' },
        session: { status: 'failed', error: 'hello timeout on WHOOP-SECRET-BAND' },
        featureFlags: { status: 'failed', error: 'disconnect on 99:88:77:66:55:44' },
        deviceConfig: { status: 'skipped', reason: 'PRIVATE-SKIP-REASON-CFG' },
        lockProbe: { status: 'skipped', reason: 'PRIVATE-SKIP-REASON-LOCK' },
      },
    };

    const summary = buildShareSummary(snapshot, ENV);
    const block = formatShareBlock(summary);

    expect(block).toContain('Firmware: unknown');
    expect(block).toContain('Verdict: NO VERDICT');
    expect(block).toContain('  scan: ok');
    expect(block).toContain('  gatt: failed');
    expect(block).toContain('  deviceInformation: skipped');
    expect(block).toContain('  bond: failed');
    expect(block).toContain('  session: failed');
    expect(block).toContain('Feature flags: not read');
    expect(block).toContain('Device config: not read');

    for (const secret of [
      '99:88:77:66:55:44',
      'WHOOP-SECRET-BAND',
      'connect failed',
      'pairing refused',
      'hello timeout',
      'PRIVATE-SKIP-REASON',
    ]) {
      expect(block, `block leaked ${secret}`).not.toContain(secret);
      expect(JSON.stringify(summary), `summary leaked ${secret}`).not.toContain(secret);
    }
  });

  it('includes only allowed bond result labels when the bond step succeeds', () => {
    const makeSnapshot = (result: string): Snapshot => ({
      version: 1,
      generatedAt: '2031-07-19T04:55:11.987Z',
      simulated: true,
      bluetoothPath: 'simulated',
      firmware: '50.38.1.0',
      state: 'open',
      verdict: null,
      warnings: [],
      found: [],
      device: null,
      steps: {
        scan: { status: 'skipped', reason: 'test' },
        gatt: { status: 'skipped', reason: 'test' },
        deviceInformation: { status: 'skipped', reason: 'test' },
        heartRate: { status: 'skipped', reason: 'test' },
        bond: { status: 'ok', result },
        session: { status: 'skipped', reason: 'test' },
        featureFlags: { status: 'ok', keys: [] },
        deviceConfig: { status: 'ok', keys: [] },
        lockProbe: { status: 'skipped', reason: 'test' },
      },
    });

    for (const allowed of ['bonded', 'already-bonded', 'refused', 'unsupported']) {
      expect(formatShareBlock(buildShareSummary(makeSnapshot(allowed), ENV))).toContain(`  bond: ok (${allowed})`);
    }
    const unknownBlock = formatShareBlock(buildShareSummary(makeSnapshot('SECRET-BOND-STATE'), ENV));
    expect(unknownBlock).toContain('  bond: ok\n');
    expect(unknownBlock).not.toContain('SECRET-BOND-STATE');
    expect(unknownBlock).toContain('Feature flags (0): none');
    expect(unknownBlock).toContain('Device config (0): none');
  });
});

describe.concurrent('triage --share CLI', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'openhoop-triage-share-'));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('ends with a safe-to-post block under --share and omits private fields from the block', async () => {
    const db = join(dir, 'share-open.db');
    const out = join(dir, 'share-open.json');
    const run = await cli('triage', '--sim=7', '--share', '--db', db, '--out', out, '--hr-seconds', '1', '--scan-seconds', '1');
    expect(run.code, run.stderr).toBe(0);

    const block = extractShareBlock(run.stdout);
    expect(block.startsWith('```\nOpenHoop triage (safe to post)\n')).toBe(true);
    expect(block.endsWith('\n```')).toBe(true);
    expect(block).toContain(`Node: ${process.version}`);
    expect(block).toContain('Bluetooth: simulated');
    expect(block).toContain('Firmware: 50.38.1.0');
    expect(block).toContain('Verdict: OPEN');
    expect(block).toContain('  scan: ok');
    expect(block).toContain('  bond: ok (bonded)');
    expect(block).toContain('  lockProbe: ok');
    expect(block).toContain('Feature flags (16): ');
    expect(block).toContain('enable_r22_packets');
    expect(block).toContain('Device config (7): ');
    expect(block).toContain('sigproc_wear_detect');

    for (const secret of ['SIM-7', 'WHOOP SIM', 'sim:7', out, db, '= 1', '= 2', 'bpm']) {
      expect(block, `block leaked ${secret}`).not.toContain(secret);
    }
  });

  it('returns only the safe summary in --share --json while still saving the full snapshot to --out', async () => {
    const db = join(dir, 'share-json.db');
    const out = join(dir, 'share-json.json');
    const run = await cli('triage', '--sim=7', '--share', '--json', '--db', db, '--out', out, '--hr-seconds', '0', '--scan-seconds', '1');
    expect(run.code, run.stderr).toBe(0);

    const json = asRecord(JSON.parse(run.stdout));
    expect(Object.keys(json).sort()).toEqual(['bluetooth', 'deviceConfig', 'featureFlags', 'firmware', 'node', 'os', 'steps', 'verdict']);
    expect(json.firmware).toBe('50.38.1.0');
    expect(json.verdict).toBe('OPEN');
    expect(run.stdout).not.toContain('SIM-7');
    expect(run.stdout).not.toContain('WHOOP SIM');
    expect(run.stdout).not.toContain('sim:7');

    const saved = asRecord(JSON.parse(readFileSync(out, 'utf8')));
    expect(saved.firmware).toBe('50.38.1.0');
    expect(asRecord(saved.device).id).toBe('sim:7');
  });

  it('leaves triage without --share unchanged', async () => {
    const db = join(dir, 'no-share.db');
    const out = join(dir, 'no-share.json');
    const run = await cli('triage', '--sim=7', '--db', db, '--out', out, '--hr-seconds', '0', '--scan-seconds', '1');
    expect(run.code, run.stderr).toBe(0);
    expect(run.stdout).not.toContain('Safe to post');
    expect(run.stdout).not.toContain('OpenHoop triage (safe to post)');
  });

  it('prints the safe block even when triage fails to reach a verdict', async () => {
    const db = join(dir, 'share-refused.db');
    const out = join(dir, 'share-refused.json');
    const run = await cli(
      'triage',
      '--sim=7',
      '--sim-bond-refused',
      '--share',
      '--db',
      db,
      '--out',
      out,
      '--hr-seconds',
      '0',
      '--scan-seconds',
      '1',
    );
    expect(run.code).toBe(1);
    const block = extractShareBlock(run.stdout);
    expect(block).toContain('Verdict: NO VERDICT');
    expect(block).toContain('  bond: ok (refused)');
    expect(block).toContain('  session: failed');
    expect(block).toContain('Feature flags: not read');
    expect(block).toContain('Device config: not read');
    expect(block).not.toContain('sim:7');
    expect(block).not.toContain('SIM-7');
  });

  it('emits a fixed non-sensitive JSON error when snapshot persistence fails under --share --json', async () => {
    const db = join(dir, 'share-persist-fail.db');
    const outDir = join(dir, 'private-user-secret-dir');
    mkdirSync(outDir, { recursive: true });
    const run = await cli('triage', '--sim=7', '--share', '--json', '--db', db, '--out', outDir, '--hr-seconds', '0', '--scan-seconds', '1');
    expect(run.code).toBe(1);
    expect(asRecord(JSON.parse(run.stdout))).toEqual({ error: SHARE_JSON_ERROR });
    expect(run.stdout).not.toContain('private-user-secret-dir');
    expect(run.stdout).not.toContain(outDir);
    expect(run.stderr).toContain('error:');
  });

  it('keeps the ordinary JSON error when snapshot persistence fails without --share', async () => {
    const db = join(dir, 'no-share-persist-fail.db');
    const outDir = join(dir, 'ordinary-error-dir');
    mkdirSync(outDir, { recursive: true });
    const run = await cli('triage', '--sim=7', '--json', '--db', db, '--out', outDir, '--hr-seconds', '0', '--scan-seconds', '1');
    expect(run.code).toBe(1);
    const json = asRecord(JSON.parse(run.stdout));
    expect(typeof json.error).toBe('string');
    expect(json.error).not.toBe(SHARE_JSON_ERROR);
    expect(String(json.error)).toContain('ordinary-error-dir');
  });

  it('documents --share in help output', async () => {
    const run = await cli('help');
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('[--share]');
  });
});
