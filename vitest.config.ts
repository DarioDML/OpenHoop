import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import { longestFirst, readTimes, split } from './scripts/ci/shard.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const times = readTimes(fileURLToPath(new URL('./scripts/ci/test-times.json', import.meta.url)));

class TimedSequencer extends BaseSequencer {
  #pick(specs: TestSpecification[], choose: (files: string[]) => string[]): TestSpecification[] {
    const fileOf = (spec: TestSpecification): string => relative(ROOT, spec.moduleId).split(sep).join('/');
    return choose([...new Set(specs.map(fileOf))]).flatMap((file) => specs.filter((spec) => fileOf(spec) === file));
  }

  override async shard(specs: TestSpecification[]): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config;
    if (shard === undefined) return specs;
    return this.#pick(specs, (files) => split(files, times, shard.count)[shard.index - 1] ?? []);
  }

  override async sort(specs: TestSpecification[]): Promise<TestSpecification[]> {
    // At a desk, Vitest's own order is better: what failed last time comes first.
    if (process.env['CI'] === undefined) return super.sort(specs);
    return this.#pick(specs, (files) => longestFirst(files, times));
  }
}

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/cli/test/**/*.test.ts',
      'scripts/pr-artifacts/test/**/*.test.mjs',
      'scripts/docs/test/**/*.test.mjs',
      'scripts/ci/test/**/*.test.mjs',
    ],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    sequence: { sequencer: TimedSequencer },
    benchmark: {
      include: ['packages/*/bench/**/*.bench.ts'],
    },
  },
});
