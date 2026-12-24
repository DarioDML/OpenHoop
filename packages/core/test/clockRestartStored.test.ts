import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadClockRestart, saveClockRestart } from '../src/clockRestart';
import type { ClockRestart } from '../src/clockRestart';
import { openStore } from '../src/index';
import type { Store } from '../src/index';
import { openStrictDriver } from './strictDriver';

const RESTART: ClockRestart = { offsetS: -900_000_000, bandS: 900_000_000, at: 1_800_000_000, datedT: 1_799_999_000, afterT: null };

describe('the stored note of a band clock restart', () => {
  let store: Store;
  let key: string;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
    await saveClockRestart(store, 1, RESTART);
    const rows = await store.driver.all<{ key: string }>('SELECT key FROM settings WHERE value = ?', [JSON.stringify(RESTART)]);
    key = rows[0]?.key ?? '';
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('is read back as it was written', async () => {
    expect(await loadClockRestart(store, 1)).toEqual(RESTART);
  });

  it.each(['', ' ', '{', 'null', 'true', '[]', '[null]', '"text"', '{}', JSON.stringify(RESTART).slice(0, 40)])('reads %j as no restart', async (text) => {
    await store.setSetting(key, text);
    expect(await loadClockRestart(store, 1)).toBeNull();
  });

  it.each(Object.keys(RESTART))('reads a note with a damaged %s as no restart', async (field) => {
    for (const wrong of ['1', 1.5, 1e308, true, [], {}]) {
      await store.setSetting(key, JSON.stringify({ ...RESTART, [field]: wrong }));
      expect(await loadClockRestart(store, 1)).toBeNull();
    }
    const without = Object.fromEntries(Object.entries(RESTART).filter(([name]) => name !== field));
    await store.setSetting(key, JSON.stringify(without));
    expect(await loadClockRestart(store, 1)).toBeNull();
  });
});
