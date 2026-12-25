/**
 * How long a data donation takes to build and how much memory it needs, on synthetic frames:
 *
 *   npx tsx packages/core/bench/donation.ts [--days 3] [--runs 5] [--noise 0] [--limit bytes] [--jitless] [--memory]
 *                                           [--against ../other-checkout] [--db file] [--out file]
 *
 * Every run is a fresh process on a database that was filled before the clock starts, so no run is warm. `--against`
 * takes a second checkout with its own node_modules and alternates between the two; the zip files of both sides must
 * then be byte-identical. `--noise` fills that many bytes of every record that the encoder leaves empty, because real
 * records compress worse than synthetic ones. `--memory` collects garbage at every step and reports the live bytes
 * instead of the time.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { Profile } from '@openhoop/analytics';
import { crc32, encodeConsole, encodeEvent } from '@openhoop/protocol';
import { openStore, recomputeDays } from '../src/index';
import type * as Core from '../src/index';
import type { EventRow, SampleRow, Store } from '../src/index';
import { openNodeDriver } from '../src/node/index';
import { TZ_S, decodeRow, lcg, simulateDays, toFrame } from '../test/sampleFactory';

const CHUNK_FRAMES = 560;
const COMMIT_CHUNKS = 26;
const EVENT_PERIOD_S = 1_800;
const FAR_FUTURE = 4_000_000_000;
const NOISE_OFFSETS = [45, 46, 49, 50, 53, 54, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 47, 51, 55, 116, 117, 118, 119];
const FROZEN_MS = Date.UTC(2026, 11, 25, 12);
const PROFILE: Profile = { maxHr: 190, birthYear: null, restingHr: null };
const IDENTITY = { bleId: '02:1A:2B:3C:4D:5E', name: 'BenchBand', serial: '5AG0000001' };

interface RunResult {
  ms: number;
  cpuMs: number;
  peakRssMb: number;
  liveMb: number;
  frames: number;
  bytes: number;
  parts: number;
  hash: string;
}

function isRunResult(value: unknown): value is RunResult {
  if (typeof value !== 'object' || value === null) return false;
  return (
    ['ms', 'cpuMs', 'peakRssMb', 'liveMb', 'frames', 'bytes', 'parts'].every((key) => typeof Reflect.get(value, key) === 'number') &&
    typeof Reflect.get(value, 'hash') === 'string'
  );
}

function wholeNumber(name: string, text: string, min: number): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < min) throw new Error(`--${name} needs a whole number of at least ${min}`);
  return value;
}

function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)] ?? Number.NaN;
  const high = sorted[Math.ceil(at)] ?? Number.NaN;
  return low + (high - low) * (at - Math.floor(at));
}

/** Linux hands the peak of the parent on to a child in `resourceUsage`, but starts the one in /proc again. */
function peakRssMb(): number {
  const own = process.platform === 'linux' ? /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1] : undefined;
  return (own === undefined ? process.resourceUsage().maxRSS : Number(own)) / 1024;
}

function withNoise(frame: Uint8Array, bytes: number, random: () => number): Uint8Array {
  if (bytes === 0) return frame;
  for (const offset of NOISE_OFFSETS.slice(0, bytes)) frame[offset] = Math.floor(random() * 256);
  const tail = frame.length - 4;
  new DataView(frame.buffer, frame.byteOffset).setUint32(tail, crc32(frame.subarray(8, tail)), true);
  return frame;
}

/** A log line, one that names the band, and one with its address, so that the filter has something to remove. */
function eventFrames(t: number): Uint8Array[] {
  const n = Math.floor(t / EVENT_PERIOD_S);
  const texts = [`\n 30, ${t}: SUPERVISOR: SOC report: 42.90\n`, `\n 0, ${t}: Advertising name: ${IDENTITY.name}\n`, `\n 30, ${t}: Address = ${IDENTITY.bleId}\n`];
  return [encodeEvent({ event: 3, unixS: t }), encodeConsole({ consoleSequence: n & 0xff, unixS: t, text: texts[n % texts.length] ?? '' })];
}

async function seedDatabase(file: string, days: number, noise: number): Promise<void> {
  const store = await openStore(openNodeDriver(file));
  try {
    const { id: deviceId } = await store.upsertDevice({ ...IDENTITY, model: '5.0', firmware: '50.43.2.0', ownerSince: null, configSnapshot: null });
    const random = lcg(20_261_225);
    const rows = simulateDays(deviceId, { days });
    const syncState = { deviceId, lastEndToken: null, lastSyncAt: 1, newestSampleT: null, readPage: null, writePage: null, trimPage: null, totalPages: null };
    for (let batch = 0; batch < rows.length; batch += CHUNK_FRAMES * COMMIT_CHUNKS) {
      for (let from = batch; from < Math.min(rows.length, batch + CHUNK_FRAMES * COMMIT_CHUNKS); from += CHUNK_FRAMES) {
        const frames: Uint8Array[] = [];
        const samples: SampleRow[] = [];
        const events: EventRow[] = [];
        for (const [i, row] of rows.slice(from, from + CHUNK_FRAMES).entries()) {
          const frame = withNoise(toFrame(row, from + i), noise, random);
          const sample = decodeRow(deviceId, frame);
          if (sample !== null) samples.push(sample);
          frames.push(frame);
          if (row.t % EVENT_PERIOD_S !== 0) continue;
          frames.push(...eventFrames(row.t));
          events.push({ deviceId, t: row.t, event: 3, name: 'BATTERY_LEVEL', payloadHex: '' });
        }
        await store.commitChunk({ deviceId, endToken: null, frames, clockOffsetS: 0, receivedAt: 1 }, samples, { events, console: [], unknownFrames: 0, syncState });
      }
    }
    const first = rows[0];
    const last = rows[rows.length - 1];
    if (first === undefined || last === undefined) throw new Error('no rows');
    await recomputeDays(store, { deviceId, from: first.t, to: last.t + 1, profile: PROFILE, tzOffsetS: TZ_S });
  } finally {
    await store.driver.close();
  }
}

class LiveMemory {
  peak = 0;
  private readonly start: number;

  constructor(private readonly on: boolean) {
    this.start = on ? this.live() : 0;
  }

  private live(): number {
    globalThis.gc?.();
    const usage = process.memoryUsage();
    return usage.heapUsed + usage.external;
  }

  sample(): void {
    if (this.on) this.peak = Math.max(this.peak, this.live() - this.start);
  }
}

const MEMORY_EVERY_READS = 25;
const MEMORY_EVERY_TURNS = 20;

/** A build gives way with a timer between two batches it compresses, which is when its compressors are in use. */
function sampleAtTimers(memory: LiveMemory): void {
  const { setTimeout: original } = globalThis;
  let turns = 0;
  const sampled = (run: () => void, ms?: number): NodeJS.Timeout => {
    turns += 1;
    if (turns % MEMORY_EVERY_TURNS === 0) memory.sample();
    return original(run, ms);
  };
  Reflect.set(globalThis, 'setTimeout', sampled);
}

function watched(store: Store, memory: LiveMemory): Store {
  let reads = 0;
  return {
    ...store,
    async readChunkFrames(chunkId) {
      reads += 1;
      if (reads % MEMORY_EVERY_READS === 0) memory.sample();
      return store.readChunkFrames(chunkId);
    },
  };
}

async function build(file: string, checkout: string, limit: number | undefined, memoryMode: boolean): Promise<RunResult> {
  // A zip entry carries the time it was made.
  Date.now = () => FROZEN_MS;
  const core = (await import(pathToFileURL(join(checkout, 'packages/core/src/index.ts')).href)) as typeof Core;
  const store = await core.openStore(openNodeDriver(file));
  try {
    const days = (await core.listDonationDays(store, FAR_FUTURE)).map((d) => d.day);
    const hashes = new Map<string, ReturnType<typeof createHash>>();
    const memory = new LiveMemory(memoryMode);
    if (memoryMode) sampleAtTimers(memory);
    let bytes = 0;
    const cpuStart = process.cpuUsage();
    const startedAt = performance.now();
    const result = await core.buildDonation({
      store: memoryMode ? watched(store, memory) : store,
      days,
      nowS: FAR_FUTURE,
      appVersion: '0.0.0',
      code: 'benchabc',
      ...(limit === undefined ? {} : { partLimitBytes: limit }),
      onProgress: () => memory.sample(),
      openPart: async (name) => {
        const hash = createHash('sha256');
        let size = 0;
        return {
          async write(chunk) {
            hash.update(chunk);
            size += chunk.length;
          },
          async finish() {
            memory.sample();
            hashes.set(name, hash);
            bytes += size;
            return size;
          },
          async discard() {
            hashes.delete(name);
          },
        };
      },
    });
    const ms = performance.now() - startedAt;
    const cpu = process.cpuUsage(cpuStart);
    const all = createHash('sha256').update(JSON.stringify(result));
    for (const [name, hash] of hashes) all.update(`${name}:${hash.digest('hex')}\n`);
    const { n } = (await store.driver.all<{ n: number }>('SELECT SUM(frame_count) AS n FROM raw_chunks'))[0] ?? { n: 0 };
    return {
      ms,
      cpuMs: (cpu.user + cpu.system) / 1000,
      peakRssMb: peakRssMb(),
      liveMb: memory.peak / 1_048_576,
      frames: n,
      bytes,
      parts: result.parts.length,
      hash: all.digest('hex'),
    };
  } finally {
    await store.driver.close();
  }
}

function runChild(file: string, checkout: string, options: { limit: number | undefined; jitless: boolean; memory: boolean }): RunResult {
  const flags = [...(options.jitless ? ['--jitless'] : []), ...(options.memory ? ['--expose-gc'] : [])];
  const args = ['--child', file, '--checkout', checkout, ...(options.limit === undefined ? [] : ['--limit', String(options.limit)]), ...(options.memory ? ['--memory'] : [])];
  const child = spawnSync(process.execPath, [...process.execArgv, ...flags, fileURLToPath(import.meta.url), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const parsed: unknown = child.status === 0 ? JSON.parse(child.stdout) : null;
  if (!isRunResult(parsed)) throw new Error(`a run failed with exit code ${child.status}`);
  return parsed;
}

function summary(results: readonly RunResult[]): Record<string, number> {
  const of = (key: 'ms' | 'cpuMs' | 'peakRssMb' | 'liveMb', q: number): number => Math.round(quantile(results.map((r) => r[key]), q) * 10) / 10;
  return { medianMs: of('ms', 0.5), p95Ms: of('ms', 0.95), medianCpuMs: of('cpuMs', 0.5), p95CpuMs: of('cpuMs', 0.95), medianPeakRssMb: of('peakRssMb', 0.5), peakLiveMb: of('liveMb', 1) };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      days: { type: 'string', default: '3' },
      runs: { type: 'string', default: '5' },
      noise: { type: 'string', default: '0' },
      limit: { type: 'string' },
      jitless: { type: 'boolean', default: false },
      memory: { type: 'boolean', default: false },
      against: { type: 'string' },
      db: { type: 'string' },
      out: { type: 'string' },
      child: { type: 'string' },
      checkout: { type: 'string' },
    },
  });
  const limit = values.limit === undefined ? undefined : wholeNumber('limit', values.limit, 1);
  const here = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
  if (values.child !== undefined) {
    process.stdout.write(JSON.stringify(await build(values.child, values.checkout ?? here, limit, values.memory)));
    return;
  }
  const days = wholeNumber('days', values.days, 1);
  const runs = wholeNumber('runs', values.runs, 1);
  const noise = wholeNumber('noise', values.noise, 0);
  const folder = values.db === undefined ? mkdtempSync(join(tmpdir(), 'openhoop-donation-')) : null;
  const file = values.db ?? join(folder ?? '', 'donation.db');
  try {
    if (!existsSync(file)) await seedDatabase(file, days, noise);
    const sides = [...(values.against === undefined ? [] : [{ name: 'before', checkout: resolve(values.against) }]), { name: 'after', checkout: here }];
    const results = new Map<string, RunResult[]>(sides.map((side) => [side.name, []]));
    for (let run = 0; run < runs; run += 1) {
      for (const side of run % 2 === 0 ? sides : [...sides].reverse()) {
        results.get(side.name)?.push(runChild(file, side.checkout, { limit, jitless: values.jitless, memory: values.memory }));
      }
    }
    const all = [...results.values()].flat();
    const first = all[0];
    if (first === undefined) throw new Error('no runs');
    if (all.some((r) => r.hash !== first.hash)) throw new Error('the donations are not byte-identical');
    const report = {
      days,
      noise,
      limit: limit ?? null,
      jitless: values.jitless,
      runs,
      node: process.version,
      frames: first.frames,
      zipBytes: first.bytes,
      parts: first.parts,
      hash: first.hash,
      ...Object.fromEntries([...results].map(([name, list]) => [name, summary(list)])),
    };
    const json = `${JSON.stringify(report, null, 2)}\n`;
    process.stdout.write(json);
    if (values.out !== undefined) writeFileSync(values.out, json);
  } finally {
    if (folder !== null) rmSync(folder, { recursive: true, force: true });
  }
}

await main();
