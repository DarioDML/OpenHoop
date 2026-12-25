import { relative, sep } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import Sequencer from '@jest/test-sequencer';
import { longestFirst, readTimes, split } from '../../../scripts/ci/shard.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const TIMES = fileURLToPath(new URL('../../../scripts/ci/test-times.json', import.meta.url));

export default class TimedSequencer extends Sequencer {
  #times = readTimes(TIMES);

  #pick(tests, choose) {
    const fileOf = (test) => relative(ROOT, test.path).split(sep).join('/');
    return choose([...new Set(tests.map(fileOf))]).flatMap((file) => tests.filter((test) => fileOf(test) === file));
  }

  shard(tests, { shardIndex, shardCount }) {
    return this.#pick(tests, (files) => split(files, this.#times, shardCount)[shardIndex - 1]);
  }

  sort(tests) {
    // At a desk, Jest's own order is better: what failed last time comes first.
    if (process.env.CI === undefined) return super.sort(tests);
    return this.#pick(tests, (files) => longestFirst(files, this.#times));
  }
}
