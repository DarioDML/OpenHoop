import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, succeed } from '@openhoop/analytics';
import {
  ALGO_CHOICES_KEY,
  ALGO_RECOMPUTE_KEY,
  AlgoChoiceError,
  CANDIDATE_METRICS,
  SLOTS,
  activeVersions,
  alternativesOf,
  clearRecompute,
  loadAlgoChoices,
  loadAlgoFor,
  markRecompute,
  openStore,
  parseAlgoChoices,
  recomputePending,
  saveAlgoChoice,
  saveAlgoChoices,
  serializeAlgoChoices,
  withAlgoChoice,
} from '../src/index';
import type { Slots, Store } from '../src/index';
import { openStrictDriver } from './strictDriver';

const FAKE: Slots = {
  ...SLOTS,
  hrv: { ...SLOTS.hrv, candidates: [{ algo: 'hrv.fake@9', run: () => succeed({ rmssd: 77, rejectedShare: null }, 1, 'hrv.fake@9') }] },
};

describe('algo choices', () => {
  let store: Store;

  beforeEach(async () => {
    store = await openStore(openStrictDriver());
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('parse keeps only selectable alternatives', () => {
    expect(parseAlgoChoices('{"hrv":"hrv.fake@9","readiness":"nope","bogus":"x"}', FAKE)).toEqual({ hrv: 'hrv.fake@9' });
    expect(parseAlgoChoices(`{"hrv":"${ALGO.hrv}"}`, FAKE)).toEqual({});
    expect(parseAlgoChoices('{"hrv":5}', FAKE)).toEqual({});
  });

  it('parse treats bad JSON, arrays and null as no choices', () => {
    for (const text of [null, '', '{oops', '[]', '["hrv.fake@9"]', 'null', '"hrv"', '5']) {
      expect(parseAlgoChoices(text, FAKE)).toEqual({});
    }
  });

  it('save writes, clears with null and with the current id, and rejects unknown ids', async () => {
    expect(await saveAlgoChoice(store, 'hrv', 'hrv.fake@9', FAKE)).toEqual({ hrv: 'hrv.fake@9' });
    expect(await store.getSetting(ALGO_CHOICES_KEY)).toBe('{"hrv":"hrv.fake@9"}');
    expect(await loadAlgoChoices(store, FAKE)).toEqual({ hrv: 'hrv.fake@9' });
    expect(await saveAlgoChoice(store, 'hrv', null, FAKE)).toEqual({});
    expect(await loadAlgoChoices(store, FAKE)).toEqual({});
    await saveAlgoChoice(store, 'hrv', 'hrv.fake@9', FAKE);
    expect(await saveAlgoChoice(store, 'hrv', ALGO.hrv, FAKE)).toEqual({});
    await expect(saveAlgoChoice(store, 'hrv', 'hrv.gone@4', FAKE)).rejects.toBeInstanceOf(AlgoChoiceError);
    await expect(saveAlgoChoice(store, 'readiness', 'hrv.fake@9', FAKE)).rejects.toBeInstanceOf(AlgoChoiceError);
    expect(await loadAlgoChoices(store, FAKE)).toEqual({});
  });

  it('withAlgoChoice works out the next choices without saving them', async () => {
    expect(withAlgoChoice({}, 'hrv', 'hrv.fake@9', FAKE)).toEqual({ hrv: 'hrv.fake@9' });
    expect(withAlgoChoice({ hrv: 'hrv.fake@9' }, 'hrv', null, FAKE)).toEqual({});
    expect(withAlgoChoice({ hrv: 'hrv.fake@9' }, 'hrv', ALGO.hrv, FAKE)).toEqual({});
    expect(() => withAlgoChoice({}, 'hrv', 'hrv.gone@4', FAKE)).toThrow(AlgoChoiceError);
    expect(await store.getSetting(ALGO_CHOICES_KEY)).toBeNull();
    await saveAlgoChoices(store, { hrv: 'hrv.fake@9' });
    expect(await loadAlgoChoices(store, FAKE)).toEqual({ hrv: 'hrv.fake@9' });
  });

  it('a recompute marker is set, read and cleared', async () => {
    expect(await recomputePending(store)).toBe(false);
    await markRecompute(store);
    expect(await store.getSetting(ALGO_RECOMPUTE_KEY)).not.toBeNull();
    expect(await recomputePending(store)).toBe(true);
    await clearRecompute(store);
    expect(await recomputePending(store)).toBe(false);
  });

  it('serialises with sorted keys', () => {
    expect(serializeAlgoChoices({ sleepScore: 'b', hrv: 'a' })).toBe('{"hrv":"a","sleepScore":"b"}');
  });

  it('activeVersions falls back to the current version', () => {
    expect(activeVersions(FAKE, {}).hrv.algo).toBe(ALGO.hrv);
    expect(activeVersions(FAKE, { hrv: 'hrv.fake@9' }).hrv.algo).toBe('hrv.fake@9');
    expect(activeVersions(FAKE, { hrv: 'hrv.gone@4' }).hrv.algo).toBe(ALGO.hrv);
    expect(activeVersions(FAKE, { hrv: 'hrv.fake@9' }).readiness.algo).toBe(ALGO.readiness);
  });

  it('the real slots start with the current ids and offer only reserved alternatives', () => {
    expect(SLOTS.hrv.current.algo).toBe(ALGO.hrv);
    expect(SLOTS.restingHr.current.algo).toBe(ALGO.restingHr);
    expect(SLOTS.respiratory.current.algo).toBe(ALGO.respiratory);
    expect(SLOTS.skinTemp.current.algo).toBe(ALGO.skinTemp);
    expect(SLOTS.readiness.current.algo).toBe(ALGO.readiness);
    expect(SLOTS.sleepScore.current.algo).toBe(ALGO.sleepScore);
    expect(SLOTS.maxHr.current.algo).toBe(ALGO.maxHr);
    for (const metric of CANDIDATE_METRICS) {
      expect(SLOTS[metric].metric).toBe(metric);
      for (const algo of alternativesOf(SLOTS, metric)) expect(Object.values(CANDIDATE_ALGO)).toContain(algo);
    }
    expect(alternativesOf(SLOTS, 'maxHr')).toEqual([CANDIDATE_ALGO.maxHr]);
    expect(SLOTS.load.current.algo).toBe(ALGO.load);
    expect(alternativesOf(SLOTS, 'load')).toEqual([CANDIDATE_ALGO.load]);
    expect(loadAlgoFor({})).toBe(ALGO.load);
    expect(loadAlgoFor({ load: CANDIDATE_ALGO.load })).toBe(CANDIDATE_ALGO.load);
    expect(loadAlgoFor({ load: 'load.gone@4' })).toBe(ALGO.load);
    expect(alternativesOf(FAKE, 'hrv')).toEqual(['hrv.fake@9']);
  });

  it('reserves alternative ids that no current calculation uses', () => {
    const current = new Set<string>(Object.values(ALGO));
    for (const id of Object.values(CANDIDATE_ALGO)) expect(current.has(id)).toBe(false);
  });

  it('the skin baseline is the mean of the last 14 nights, from 3 nights', () => {
    const run = SLOTS.skinTemp.current.run;
    expect(run({ history: [{ meanC: 33 }, { meanC: null }, { meanC: 34 }] })).toBeNull();
    expect(run({ history: [{ meanC: 33 }, { meanC: null }, { meanC: 34 }, { meanC: 35 }] })).toBe(34);
    const long = Array.from({ length: 20 }, (_, i) => ({ meanC: i < 6 ? 40 : 33 }));
    expect(run({ history: long })).toBe(33);
  });
});
