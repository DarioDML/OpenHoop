import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearOwedRecompute, loadOwedRecompute, markRecomputeOwed, openStore, parseOwedRecompute, recomputeOwedKey } from '../src/index';
import type { Store } from '../src/index';
import { openStrictDriver } from './strictDriver';

describe('days that still have to be calculated', () => {
  let store: Store;
  beforeEach(async () => {
    store = await openStore(openStrictDriver());
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('keeps the earliest moment per band', async () => {
    expect(await loadOwedRecompute(store, 1)).toBeNull();
    await markRecomputeOwed(store, 1, 5_000.7);
    await markRecomputeOwed(store, 1, 9_000);
    await markRecomputeOwed(store, 2, -20);
    expect((await loadOwedRecompute(store, 1))?.from).toBe(5_000);
    expect((await loadOwedRecompute(store, 2))?.from).toBe(0);
  });

  it('is cleared after the calculation, unless something changed while it ran', async () => {
    const first = await markRecomputeOwed(store, 1, 5_000);
    await markRecomputeOwed(store, 1, 0);
    await clearOwedRecompute(store, 1, first);
    const left = await loadOwedRecompute(store, 1);
    expect(left?.from).toBe(0);
    if (left !== null) await clearOwedRecompute(store, 1, left);
    expect(await loadOwedRecompute(store, 1)).toBeNull();
  });

  it('ignores a value it cannot read', async () => {
    for (const text of ['', 'x', '1', '-1,2', '1,2,3', '99999999999999999999,1']) expect(parseOwedRecompute(text)).toBeNull();
    await store.setSetting(recomputeOwedKey(1), 'broken');
    expect((await markRecomputeOwed(store, 1, 7)).from).toBe(7);
  });
});
