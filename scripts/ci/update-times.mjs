// Rewrites test-times.json from the JSON reports of one or more CI runs:
//   gh run download <run> --pattern 'ci-report-vitest-*' --pattern 'ci-report-jest-*' --dir reports
//   node scripts/ci/update-times.mjs reports
// A file that stands still on real timers needs its waiting time noted by hand, as [work, wait]; that note is kept.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTimes } from './shard.mjs';

const OUTPUT = fileURLToPath(new URL('./test-times.json', import.meta.url));
/** Shorter files are left to the default of shard.mjs, so the file changes little. */
const SHORTEST_S = 3;

const seconds = new Map();
for (const name of process.argv.slice(2).flatMap((dir) => readdirSync(dir, { recursive: true }).map((file) => join(dir, String(file))))) {
  if (!/(vitest|jest)[^/\\]*\.json$/.test(name)) continue;
  for (const { name: path, startTime, endTime } of JSON.parse(readFileSync(name, 'utf8')).testResults ?? []) {
    const file = /(?:packages|apps|scripts)\/.*$/.exec(path.replaceAll('\\', '/'))?.[0];
    if (file !== undefined) seconds.set(file, [...(seconds.get(file) ?? []), (endTime - startTime) / 1000]);
  }
}
if (seconds.size === 0) throw new Error('No Vitest or Jest reports found.');

const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const before = readTimes(OUTPUT);
const entries = [...seconds].flatMap(([file, values]) => {
  const total = Math.round(median(values));
  const wait = before.get(file)?.wait ?? 0;
  return total < SHORTEST_S ? [] : [[file, wait > 0 ? [Math.max(0, total - wait), wait] : total]];
});
writeFileSync(OUTPUT, `${JSON.stringify(Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`);
console.log(`${entries.length} of ${seconds.size} files take ${SHORTEST_S} s or more.`);
