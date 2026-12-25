// Splits test files over CI shards by measured time. A timing file that is old, broken or missing only costs balance, never a test.
import { readFileSync } from 'node:fs';

/** Files without a measurement count as this many seconds, about the median file. */
const UNKNOWN_S = 0.5;

const isSeconds = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * `work` is the time a file keeps a core busy, `wait` the time it stands still on real timers.
 * @returns {Map<string, { work: number, wait: number }>}
 */
export function readTimes(path) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return new Map();
  }
  if (typeof parsed !== 'object' || parsed === null) return new Map();
  return new Map(
    Object.entries(parsed).flatMap(([file, value]) => {
      const [work, wait] = Array.isArray(value) ? value : [value, 0];
      return isSeconds(work) && isSeconds(wait) ? [[file, { work, wait }]] : [];
    }),
  );
}

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const timeOf = (file, times) => times.get(file) ?? { work: UNKNOWN_S, wait: 0 };

/** Longest first, so no long file starts when the others are done. */
export function longestFirst(files, times) {
  const total = (file) => timeOf(file, times).work + timeOf(file, times).wait;
  return [...files].sort((a, b) => total(b) - total(a) || byName(a, b));
}

/** Every file lands in exactly one of `count` shards, and every shard computes the same split. */
export function split(files, times, count) {
  const shards = Array.from({ length: count }, () => ({ files: [], work: 0 }));
  // Above zero, so that no shard stays empty while there are files.
  const work = (file) => Math.max(0.1, timeOf(file, times).work);
  for (const file of [...files].sort((a, b) => work(b) - work(a) || byName(a, b))) {
    const lightest = shards.reduce((best, shard) => (shard.work < best.work ? shard : best));
    lightest.files.push(file);
    lightest.work += work(file);
  }
  return shards.map((shard) => longestFirst(shard.files, times));
}

/** Enough runners for the work, never more than there are files: Vitest calls an empty shard a failure. */
export function shardCount(files, times, workPerShard, most) {
  const work = files.reduce((sum, file) => sum + timeOf(file, times).work, 0);
  return Math.max(1, Math.min(most, files.length, Math.ceil(work / workPerShard)));
}
