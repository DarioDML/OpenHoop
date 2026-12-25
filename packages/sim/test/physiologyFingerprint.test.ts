import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { simulateSecond } from '../src/index';

const DAY = 86_400;
const BASE = 1_799_971_200;
const SEEDS = [0, 7, 20_261_125, -3, 2.5, 4_294_967_303];

/** Made with the code from before draws were shared between readings. A different value changes demo history that is already stored. */
const IN_ORDER = 'dcd61dd33a5299fbb9b4431fe4fc6e724f0fafb842ffb9cb71ebbdb1a1f751e6';
const OUT_OF_ORDER = 'be6766ec8d56c3e0caac2b341d44b3333f83c09bed38a5d564fa538e56f387b7';

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

describe('the fingerprint of simulated readings', () => {
  it('stays the same for whole days in order, for several seeds', () => {
    const hash = createHash('sha256');
    for (const seed of SEEDS) for (let t = BASE - DAY / 2; t < BASE + DAY; t += 1) hash.update(JSON.stringify(simulateSecond(seed, t)));
    expect(hash.digest('hex')).toBe(IN_ORDER);
  });

  it('stays the same when seeds and moments are mixed, before 1970 and after 2100 too', () => {
    const hash = createHash('sha256');
    const random = lcg(99);
    for (let n = 0; n < 150_000; n += 1) {
      const seed = SEEDS[Math.floor(random() * SEEDS.length)] ?? 0;
      const t = random() < 0.5 ? BASE + random() * 4 * DAY : random() * 5_000_000_000 - 500_000_000;
      hash.update(JSON.stringify(simulateSecond(seed, t)));
    }
    expect(hash.digest('hex')).toBe(OUT_OF_ORDER);
  });
});
