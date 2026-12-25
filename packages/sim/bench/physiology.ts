/**
 * How fast the demo band makes its readings:
 *
 *   npx tsx packages/sim/bench/physiology.ts [--days 2] [--runs 5] [--jitless] [--against ../other-checkout] [--out file]
 *
 * Every run is a fresh process that times `days` days of seconds, one after the other as the demo history is made, for
 * each of three seeds. `--against` takes a second checkout with its own node_modules and alternates between the two.
 * A hash over every reading, taken outside the timed part, must be the same in all runs.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type * as Sim from '../src/physiology';
import type { SimSecond } from '../src/physiology';

const DAY_S = 86_400;
const START_S = 1_781_481_600; // 2026-06-15T00:00:00Z
const SEEDS = [7, 20_261_125, -3];

interface RunResult {
  usPerSecond: number;
  hash: string;
}

function isRunResult(value: unknown): value is RunResult {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'usPerSecond') === 'number' && typeof Reflect.get(value, 'hash') === 'string';
}

function wholeNumber(name: string, text: string): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} needs a whole number above 0`);
  return value;
}

function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)] ?? Number.NaN;
  const high = sorted[Math.ceil(at)] ?? Number.NaN;
  return low + (high - low) * (at - Math.floor(at));
}

async function measure(checkout: string, days: number): Promise<RunResult> {
  const { simulateSecond } = (await import(pathToFileURL(join(checkout, 'packages/sim/src/physiology.ts')).href)) as typeof Sim;
  const hash = createHash('sha256');
  let ms = 0;
  for (const seed of SEEDS) {
    for (let from = START_S; from < START_S + days * DAY_S; from += DAY_S / 8) {
      const seconds: SimSecond[] = [];
      const startedAt = performance.now();
      for (let t = from; t < from + DAY_S / 8; t += 1) seconds.push(simulateSecond(seed, t));
      ms += performance.now() - startedAt;
      hash.update(JSON.stringify(seconds));
    }
  }
  return { usPerSecond: (ms * 1000) / (SEEDS.length * days * DAY_S), hash: hash.digest('hex') };
}

function runChild(checkout: string, days: number, jitless: boolean): RunResult {
  const args = [...process.execArgv, ...(jitless ? ['--jitless'] : []), fileURLToPath(import.meta.url), '--child', '--checkout', checkout, '--days', String(days)];
  const child = spawnSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const parsed: unknown = child.status === 0 ? JSON.parse(child.stdout) : null;
  if (!isRunResult(parsed)) throw new Error(`a run failed with exit code ${child.status}`);
  return parsed;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      days: { type: 'string', default: '2' },
      runs: { type: 'string', default: '5' },
      jitless: { type: 'boolean', default: false },
      against: { type: 'string' },
      out: { type: 'string' },
      child: { type: 'boolean', default: false },
      checkout: { type: 'string' },
    },
  });
  const days = wholeNumber('days', values.days);
  const here = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
  if (values.child) {
    process.stdout.write(JSON.stringify(await measure(values.checkout ?? here, days)));
    return;
  }
  const runs = wholeNumber('runs', values.runs);
  const sides = [...(values.against === undefined ? [] : [{ name: 'before', checkout: resolve(values.against) }]), { name: 'after', checkout: here }];
  const results = new Map<string, RunResult[]>(sides.map((side) => [side.name, []]));
  for (let run = 0; run < runs; run += 1) {
    for (const side of run % 2 === 0 ? sides : [...sides].reverse()) results.get(side.name)?.push(runChild(side.checkout, days, values.jitless));
  }
  const hashes = new Set([...results.values()].flat().map((r) => r.hash));
  if (hashes.size !== 1) throw new Error('the readings are not the same');
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  const report = {
    days,
    seeds: SEEDS,
    jitless: values.jitless,
    runs,
    node: process.version,
    hash: [...hashes][0],
    ...Object.fromEntries(
      [...results].map(([name, list]) => {
        const us = list.map((r) => r.usPerSecond);
        return [name, { medianUs: round(quantile(us, 0.5)), p95Us: round(quantile(us, 0.95)) }];
      }),
    ),
  };
  const json = `${JSON.stringify(report, null, 2)}\n`;
  process.stdout.write(json);
  if (values.out !== undefined) writeFileSync(values.out, json);
}

await main();
