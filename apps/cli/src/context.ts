import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { Profile } from '@openhoop/analytics';
import { openStore } from '@openhoop/core';
import type { Store, Transport } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { NobleTransport } from '@openhoop/ble-node';
import { parseFirmware } from '@openhoop/protocol';
import { isRecord } from '@openhoop/protocol/guards';
import { SimBand } from '@openhoop/sim';
import { UsageError } from './args';
import type { ParsedArgs } from './args';

export const DEFAULT_DB_PATH = './openhoop-data/openhoop.db';
export const BLUETOOTH_NOTICE = 'Bluetooth from a laptop: run against a real band on Windows only';
const PROFILE_KEY = 'profile';
const MAX_SEED = 2_147_483_647;
const MAX_SIM_CLOCK_OFFSET_S = 10 * 365 * 86_400;

export interface SimSettings {
  seed: number;
  locked: boolean;
  firmware: string | undefined;
  days: number;
  lockUninitialized: boolean;
  bondRefused: boolean;
  clockOffsetS: number;
}

export interface TransportHandle {
  transport: Transport;
  sim: SimBand | null;
  dispose(): Promise<void>;
}

export interface Context {
  args: ParsedArgs;
  json: boolean;
  dbPath: string;
  sim: SimSettings | null;
  deviceSelector: string | undefined;
  tzOffsetS: number;
  log(line: string): void;
  /**
   * Aborts when nobody reads the output any more (the reader of a pipe closed it).
   * A command that runs until a time limit should stop early on it.
   */
  outputClosed: AbortSignal;
  nowMs(): number;
  store(): Promise<Store>;
  transport(overrides?: { historyDays?: number; seed?: number }): Promise<TransportHandle>;
  loadProfile(): Promise<Profile>;
  saveProfile(profile: Profile): Promise<void>;
  close(): Promise<void>;
}

export interface Sink {
  stdout(text: string): void;
  stderr(text: string): void;
  /** Aborts when the reader of stdout has gone. Never aborts when left out. */
  outputClosed?: AbortSignal;
}

function readSimSettings(args: ParsedArgs): SimSettings | null {
  const simulated = args.has('sim');
  const extras = ['sim-locked', 'sim-lock-uninitialized', 'sim-firmware', 'sim-days', 'sim-bond-refused', 'sim-clock-offset'].filter((name) =>
    args.has(name),
  );
  if (!simulated) {
    if (extras.length > 0) throw new UsageError(`--${extras[0]} only works together with --sim`);
    return null;
  }
  const seed = args.int('sim', 0, MAX_SEED) ?? 1;
  const firmware = args.string('sim-firmware');
  if (firmware !== undefined && parseFirmware(firmware) === null) {
    throw new UsageError(`--sim-firmware must look like 50.38.1.0, got "${firmware}"`);
  }
  return {
    seed,
    locked: args.flag('sim-locked'),
    lockUninitialized: args.flag('sim-lock-uninitialized'),
    firmware,
    days: args.int('sim-days', 0, 30) ?? 1,
    bondRefused: args.flag('sim-bond-refused'),
    clockOffsetS: args.int('sim-clock-offset', -MAX_SIM_CLOCK_OFFSET_S, MAX_SIM_CLOCK_OFFSET_S) ?? 0,
  };
}

function resolveDbPath(args: ParsedArgs): string {
  const text = args.string('db') ?? DEFAULT_DB_PATH;
  if (text.length === 0 || text.includes('\0')) throw new UsageError('--db needs a file path');
  return text === ':memory:' ? text : resolve(text);
}

interface Limits {
  min: number;
  max: number;
}

export function profileLimits(nowMs: number): { birthYear: Limits; maxHr: Limits; restingHr: Limits } {
  return { birthYear: { min: 1900, max: new Date(nowMs).getFullYear() - 5 }, maxHr: { min: 120, max: 230 }, restingHr: { min: 25, max: 120 } };
}

function parseProfile(text: string | null, nowMs: number): Profile {
  const empty: Profile = { maxHr: null, birthYear: null, restingHr: null };
  if (text === null) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return empty;
  }
  if (!isRecord(parsed)) return empty;
  const pick = (value: unknown, { min, max }: Limits): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null);
  const limits = profileLimits(nowMs);
  return { maxHr: pick(parsed.maxHr, limits.maxHr), birthYear: pick(parsed.birthYear, limits.birthYear), restingHr: pick(parsed.restingHr, limits.restingHr) };
}

export function createContext(args: ParsedArgs, sink: Sink): Context {
  const json = args.flag('json');
  const sim = readSimSettings(args);
  const dbPath = resolveDbPath(args);
  let opened: Store | null = null;
  const handles: TransportHandle[] = [];

  const context: Context = {
    args,
    json,
    dbPath,
    sim,
    deviceSelector: args.string('device'),
    tzOffsetS: -new Date().getTimezoneOffset() * 60,
    log: (line) => (json ? sink.stderr(`${line}\n`) : sink.stdout(`${line}\n`)),
    outputClosed: sink.outputClosed ?? new AbortController().signal,
    nowMs: () => Date.now(),

    async store() {
      if (opened !== null) return opened;
      if (dbPath !== ':memory:') await mkdir(dirname(dbPath), { recursive: true });
      opened = await openStore(openNodeDriver(dbPath));
      return opened;
    },

    async transport(overrides = {}) {
      if (sim === null) {
        const real = new NobleTransport();
        const handle: TransportHandle = { transport: real, sim: null, dispose: () => real.dispose() };
        handles.push(handle);
        return handle;
      }
      const band = new SimBand({
        seed: overrides.seed ?? sim.seed,
        now: () => Date.now() / 1000,
        historyDays: overrides.historyDays ?? sim.days,
        firmware: sim.firmware,
        locked: sim.locked,
        lockUninitialized: sim.lockUninitialized,
        bondRefused: sim.bondRefused,
        clockOffsetS: sim.clockOffsetS,
      });
      const handle: TransportHandle = { transport: band, sim: band, dispose: async () => undefined };
      handles.push(handle);
      return handle;
    },

    async loadProfile() {
      return parseProfile(await (await context.store()).getSetting(PROFILE_KEY), context.nowMs());
    },

    async saveProfile(profile) {
      await (await context.store()).setSetting(PROFILE_KEY, JSON.stringify(profile));
    },

    async close() {
      for (const handle of handles) {
        try {
          await handle.transport.disconnect();
        } catch {
          continue;
        } finally {
          await handle.dispose().catch(() => undefined);
        }
      }
      if (opened !== null) {
        const store = opened;
        opened = null;
        await store.driver.close();
      }
    },
  };
  return context;
}
