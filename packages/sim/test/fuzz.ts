const DEFAULT_FIRST_SEED = 1;

function wholeNumber(name: string): number | null {
  const text = process.env[name];
  if (text === undefined || text === '') return null;
  if (!/^\d{1,9}$/.test(text)) throw new RangeError(`${name} must be a whole number, got ${text}`);
  return Number(text);
}

/** OPENHOOP_FUZZ_SEED runs that seed alone; OPENHOOP_FUZZ_RUNS multiplies the normal number of seeds. */
export function fuzzSeeds(normalCount: number): number[] {
  const only = wholeNumber('OPENHOOP_FUZZ_SEED');
  if (only !== null) return [only];
  const times = wholeNumber('OPENHOOP_FUZZ_RUNS') ?? 1;
  return Array.from({ length: normalCount * Math.max(1, times) }, (_, i) => DEFAULT_FIRST_SEED + i);
}

export function fuzzTimeout(normalMs: number): number {
  return normalMs * Math.max(1, wholeNumber('OPENHOOP_FUZZ_RUNS') ?? 1);
}

export class FuzzFailure extends Error {
  constructor(property: string, readonly seed: number, file: string, cause: unknown) {
    const reason = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    super(`${property} failed with seed ${seed}. Rerun only this one with OPENHOOP_FUZZ_SEED=${seed} npx vitest run ${file} -t "${property}"\n${reason}`, { cause });
    this.name = 'FuzzFailure';
  }
}

export async function forEachSeed(property: string, file: string, seeds: readonly number[], run: (seed: number) => void | Promise<void>): Promise<void> {
  for (const seed of seeds) {
    try {
      await run(seed);
    } catch (error) {
      throw new FuzzFailure(property, seed, file, error);
    }
  }
}
