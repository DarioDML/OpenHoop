// The required checks: passes when every job succeeded or the change detection itself said it was not needed.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @param {Record<string, { result: string, outputs?: Record<string, string> }>} needs the `needs` context
 * @param {Record<string, string>} skippable job name to the output of `changes` that must be 'false' for a skip
 * @returns {string[]} what is wrong
 */
export function problems(needs, skippable) {
  const jobs = Object.entries(needs);
  if (needs.changes === undefined) return ['the change detection is not part of this check'];
  return jobs.flatMap(([job, { result }]) => {
    if (result === 'success') return [];
    const output = skippable[job];
    if (result === 'skipped' && needs.changes.result === 'success' && output !== undefined && needs.changes.outputs?.[output] === 'false') return [];
    return [`${job}: ${result}`];
  });
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const needs = JSON.parse(process.env.NEEDS ?? '{}');
  const skippable = Object.fromEntries(process.argv.slice(2).map((pair) => pair.split('=')));
  for (const [job, { result }] of Object.entries(needs)) console.log(`${job}: ${result}`);
  const found = problems(needs, skippable);
  for (const problem of found) console.error(`::error::${problem}`);
  process.exitCode = found.length === 0 ? 0 : 1;
}
