import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BondResult, DiscoveredDevice, GattService, Transport } from '@openhoop/core';
import { GATT, WHOOP4_SERVICE } from '@openhoop/protocol';
import { isRecord } from '@openhoop/protocol/guards';
import { parseCommandLine } from '../src/args';
import type { Command } from '../src/command';
import { live } from '../src/commands/live';
import { sync } from '../src/commands/sync';
import { triage } from '../src/commands/triage';
import { createContext } from '../src/context';
import type { Context } from '../src/context';

/** Offers what a 4.0 is said to offer, and remembers every attempt to pair with it or write to it. */
class Whoop4Stand implements Transport {
  readonly touched: string[] = [];
  failedListings = 0;

  async scan(): Promise<DiscoveredDevice[]> {
    return [{ id: 'made-up-4', name: 'WHOOP 4X0000000', rssi: -50 }];
  }

  async connect(): Promise<void> {}

  async disconnect(): Promise<void> {}

  async services(): Promise<GattService[]> {
    if (this.failedListings > 0) {
      this.failedListings -= 1;
      throw new Error('GATT discovery timed out');
    }
    return [
      { uuid: WHOOP4_SERVICE, characteristics: [] },
      { uuid: GATT.heartRateService, characteristics: [{ uuid: GATT.heartRateMeasurement, properties: ['notify'] }] },
    ];
  }

  async read(): Promise<Uint8Array> {
    throw new Error('not readable');
  }

  async write(): Promise<void> {
    this.touched.push('write');
  }

  async subscribe(service: string, _characteristic: string, onData: (data: Uint8Array) => void): Promise<() => Promise<void>> {
    if (service !== GATT.heartRateService) throw new Error(`service ${service} not found on the band`);
    onData(Uint8Array.of(0, 61));
    return async () => undefined;
  }

  async bond(): Promise<BondResult> {
    this.touched.push('bond');
    return 'bonded';
  }

  onDisconnect(): () => void {
    return () => undefined;
  }
}

let dir: string;
let band: Whoop4Stand;
let output: string;
let opened: Context[];

function contextFor(command: Command, ...args: string[]): Context {
  const context = createContext(parseCommandLine([command.name, '--db', ':memory:', ...args], command.options), {
    stdout: (text) => (output += text),
    stderr: (text) => (output += text),
  });
  context.transport = async () => ({ transport: band, sim: null, dispose: async () => undefined });
  opened.push(context);
  return context;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'openhoop-whoop4-'));
  band = new Whoop4Stand();
  output = '';
  opened = [];
});

afterEach(async () => {
  for (const context of opened) await context.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('a WHOOP 4.0', () => {
  it('is refused by sync before pairing, and not kept as a band', async () => {
    const context = contextFor(sync, '--owner-since', '2020-01-01');
    await expect(sync.run(context)).rejects.toThrow(/This is a WHOOP 4\.0, which OpenHoop cannot read yet/);
    expect(band.touched).toEqual([]);
    expect(await (await context.store()).listDevices()).toEqual([]);
  });

  it('gets its own verdict from triage, without pairing or writing', async () => {
    const context = contextFor(triage, '--out', join(dir, 'triage.json'), '--hr-seconds', '0');
    const { json, exitCode } = await triage.run(context);
    if (!isRecord(json) || !isRecord(json.verdict) || !isRecord(json.steps)) throw new Error('unexpected snapshot');
    expect(json.verdict.label).toBe('NOT SUPPORTED');
    expect(json.steps.gatt).toMatchObject({ status: 'ok' });
    for (const step of ['bond', 'session', 'featureFlags', 'deviceConfig', 'lockProbe']) expect(json.steps[step], step).toMatchObject({ status: 'skipped' });
    expect(exitCode).toBe(0);
    expect(band.touched).toEqual([]);
    expect(await (await context.store()).listDevices()).toEqual([]);
    expect(output).toContain('NOT SUPPORTED: This is a WHOOP 4.0');
    expect(output).toContain('npm run openhoop -- live');
  });

  it.each([
    ['once', 1, 'NOT SUPPORTED'],
    ['every time', Number.POSITIVE_INFINITY, null],
  ])('is not paired by triage when listing its services fails %s', async (_often, failures, label) => {
    band.failedListings = failures;
    const { json } = await triage.run(contextFor(triage, '--out', join(dir, 'triage.json'), '--hr-seconds', '0'));
    if (!isRecord(json)) throw new Error('unexpected snapshot');
    expect(isRecord(json.verdict) ? json.verdict.label : null).toBe(label);
    expect(band.touched).toEqual([]);
  });

  it('still shows its live heart rate, which uses the standard service', async () => {
    const { json, exitCode } = await live.run(contextFor(live, '--seconds', '1'));
    expect(json).toMatchObject({ readings: [{ hr: 61 }] });
    expect(exitCode).toBe(0);
    expect(band.touched).toEqual([]);
  });
});
