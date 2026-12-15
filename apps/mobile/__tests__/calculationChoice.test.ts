import { ALGO, CANDIDATE_ALGO, succeed } from '@openhoop/analytics';
import { ALGO_CHOICES_KEY, ALGO_RECOMPUTE_KEY, CANDIDATE_METRICS, SLOTS, alternativesOf, recomputePending } from '@openhoop/core/calculations';
import type { AlgoChoices, CandidateMetric, PreviewSeries, SettingsStore, Slots } from '@openhoop/core/calculations';
import type { VendorData } from '@openhoop/core';

import {
  CHOICE_NAME,
  IDLE_CALCULATION,
  PREVIEW_RESOLUTION,
  calculationOptions,
  choiceForTerm,
  finishInterruptedSwitch,
  firstSelection,
  metricsWithChoice,
  previewBand,
  previewSummaries,
  runCalculationPreview,
  switchCalculation,
  windowPoints,
} from '@/data/calculationChoice';
import type { CalculationFailure, CalculationHost, CalculationPatch, CalculationState } from '@/data/calculationChoice';
import { defaultUserData } from '@/data/userData';
import type { UserData } from '@/data/userData';
import { allTranslations } from '@/i18n';

const NONE: Slots = {
  hrv: { ...SLOTS.hrv, candidates: [] },
  restingHr: { ...SLOTS.restingHr, candidates: [] },
  respiratory: { ...SLOTS.respiratory, candidates: [] },
  skinTemp: { ...SLOTS.skinTemp, candidates: [] },
  readiness: { ...SLOTS.readiness, candidates: [] },
  sleepScore: { ...SLOTS.sleepScore, candidates: [] },
  maxHr: { ...SLOTS.maxHr, candidates: [] },
  load: { ...SLOTS.load, candidates: [] },
  stages: { ...SLOTS.stages, candidates: [] },
};
const FAKE: Slots = { ...NONE, hrv: { ...SLOTS.hrv, candidates: [{ algo: 'hrv.fake@9', run: () => succeed({ rmssd: 77, rejectedShare: null }, 1, 'hrv.fake@9') }] } };

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
}

function settings(): SettingsStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getSetting: async (key) => values.get(key) ?? null,
    setSetting: async (key, value) => {
      values.set(key, value);
    },
  };
}

interface FakeHost extends CalculationHost {
  state: { calculation: CalculationState; calculationFailure: CalculationFailure | null; algoChoices: AlgoChoices; userData: UserData; vendorData: VendorData };
  recomputes: CalculationState['status'][];
  recomputedWith: AlgoChoices[];
  savedDuring: (string | null)[];
  references: (VendorData | null)[];
  failures: unknown[];
  release: () => void;
}

function series(optionAlgo: string): PreviewSeries {
  return { metric: 'hrv', inUseAlgo: ALGO.hrv, optionAlgo, points: [] };
}

function host(vendorUse: UserData['vendorUse'], hold = false, holdRecompute = false, failRecomputes = 0): FakeHost {
  let failing = failRecomputes;
  let chain: Promise<unknown> = Promise.resolve();
  let release = (): void => undefined;
  const gate = hold || holdRecompute ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  const vendorData: VendorData = { cycles: [], sleeps: [], workouts: [], journal: [] };
  const h: FakeHost = {
    state: { calculation: IDLE_CALCULATION, calculationFailure: null, algoChoices: {}, userData: { ...defaultUserData(), vendorUse }, vendorData },
    recomputes: [],
    recomputedWith: [],
    savedDuring: [],
    references: [],
    failures: [],
    release: () => release(),
    settings: settings(),
    slots: FAKE,
    exclusive: <T,>(task: () => Promise<T>): Promise<T> => {
      const run = chain.then(task, task);
      chain = run.catch(() => undefined);
      return run;
    },
    recomputeAll: async (choices: AlgoChoices) => {
      h.recomputes.push(h.state.calculation.status);
      h.recomputedWith.push(choices);
      h.savedDuring.push(await h.settings.getSetting(ALGO_CHOICES_KEY));
      if (holdRecompute) await gate;
      if (failing > 0) {
        failing--;
        throw new Error('recompute failed');
      }
    },
    preview: async (_metric: CandidateMetric, optionAlgo: string, reference: VendorData | null) => {
      h.references.push(reference);
      if (hold) await gate;
      return series(optionAlgo);
    },
    current: () => h.state,
    patch: (change: CalculationPatch) => {
      h.state = { ...h.state, ...change };
    },
    fail: (error: unknown) => {
      h.failures.push(error);
    },
  };
  return h;
}

describe('calculation choice', () => {
  it('every alternative in SLOTS has a name and a line in both languages', () => {
    const { en, nl } = allTranslations;
    const keys = ['calc.current.name', 'calc.current.line'];
    for (const metric of CANDIDATE_METRICS) {
      keys.push(`calc.${SLOTS[metric].current.algo}.line`);
      for (const algo of alternativesOf(SLOTS, metric)) keys.push(`calc.${algo}.name`, `calc.${algo}.line`);
    }
    for (const key of keys) {
      expect(en[key]?.length ?? 0).toBeGreaterThan(0);
      expect(nl[key]?.length ?? 0).toBeGreaterThan(0);
      expect(placeholders(nl[key] ?? '')).toEqual(placeholders(en[key] ?? ''));
    }
  });

  it('calculationOptions lists Standard first and marks the active one', () => {
    expect(calculationOptions('hrv', {}, FAKE)).toEqual([
      { algo: ALGO.hrv, name: 'calc.current.name', line: `calc.${ALGO.hrv}.line`, basis: `basis.${ALGO.hrv}`, active: true },
      { algo: 'hrv.fake@9', name: 'calc.unnamed.name', line: 'calc.unnamed.line', basis: null, active: false },
    ]);
    expect(calculationOptions('hrv', { hrv: 'hrv.fake@9' }, FAKE).map((o) => o.active)).toEqual([false, true]);
    expect(calculationOptions('hrv', { hrv: 'hrv.gone@4' }, FAKE).map((o) => o.active)).toEqual([true, false]);
    expect(metricsWithChoice(FAKE)).toEqual(['hrv']);
    expect(metricsWithChoice()).toEqual(CANDIDATE_METRICS.filter((m) => alternativesOf(SLOTS, m).length > 0));
  });

  it('each option names the studies it is based on when they are known', () => {
    expect(calculationOptions('readiness', {})[0]?.basis).toBe(`basis.${ALGO.readiness}`);
    expect(calculationOptions('maxHr', {})[0]?.basis).toBe(`basis.${ALGO.maxHr}`);
    expect(allTranslations.en[`basis.${ALGO.maxHr}`]).toBe('Tanaka 2001');
    expect(calculationOptions('load', {}).map((o) => [o.algo, o.name, o.line, o.active])).toEqual([
      [ALGO.load, 'calc.current.name', `calc.${ALGO.load}.line`, true],
      [CANDIDATE_ALGO.load, `calc.${CANDIDATE_ALGO.load}.name`, `calc.${CANDIDATE_ALGO.load}.line`, false],
    ]);
  });

  it('names each choice and finds it from an explain term only when it has an alternative', () => {
    expect(CHOICE_NAME).toEqual({
      hrv: 'metric.hrv',
      restingHr: 'metric.restingHr',
      respiratory: 'metric.respiratoryRate',
      skinTemp: 'metric.skinTemp',
      readiness: 'score.readiness',
      sleepScore: 'metric.sleepScore',
      maxHr: 'calc.metric.maxHr',
      load: 'score.load',
      stages: 'term.stages.name',
    });
    expect(choiceForTerm('hrv', FAKE)).toBe('hrv');
    expect(choiceForTerm('beatQuality', FAKE)).toBe('hrv');
    expect(choiceForTerm('readiness', FAKE)).toBeNull();
    expect(choiceForTerm('spo2', FAKE)).toBeNull();
    const load: Slots = { ...NONE, maxHr: { ...SLOTS.maxHr, candidates: [{ algo: 'hrmax.fake@9', run: () => 180 }] } };
    expect(choiceForTerm('loadMaxHr', load)).toBe('maxHr');
    expect(choiceForTerm('load', load)).toBeNull();
    expect(choiceForTerm('load')).toBe('load');
    expect(choiceForTerm('loadDose')).toBe('load');
    expect(choiceForTerm('restorative')).toBe('stages');
    expect(choiceForTerm('stages')).toBe('stages');
    expect(choiceForTerm('restorative', NONE)).toBeNull();
    expect(choiceForTerm('skinTempChange', { ...SLOTS, skinTemp: { ...SLOTS.skinTemp, candidates: [{ algo: 'temp.fake@9', run: () => 33 }] } })).toBe('skinTemp');
  });

  it('starts on the first calculation that is not in use', () => {
    expect(firstSelection(calculationOptions('hrv', {}, FAKE))).toBe('hrv.fake@9');
    expect(firstSelection(calculationOptions('hrv', { hrv: 'hrv.fake@9' }, FAKE))).toBe(ALGO.hrv);
    expect(firstSelection(calculationOptions('readiness', {}, FAKE))).toBe(ALGO.readiness);
  });

  it('windowPoints keeps the last days of the window, gaps included', () => {
    const day = (i: number): string => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    const points = [0, 1, 2, 5, 40, 41].map((i) => ({ day: day(i), inUse: i, option: i, reference: null }));
    const series: PreviewSeries = { metric: 'hrv', inUseAlgo: ALGO.hrv, optionAlgo: 'hrv.fake@9', points };
    expect(windowPoints(series, 30).map((p) => p.day)).toEqual([day(40), day(41)]);
    expect(windowPoints(series, 90)).toHaveLength(6);
    expect(windowPoints({ ...series, points: [] }, 30)).toEqual([]);
  });

  it('previewBand for Readiness uses high, medium and low', () => {
    const band = previewBand('readiness');
    const values = [70, 50, 20, null];
    expect(values.map((_, i) => band(values, i))).toEqual(['high', 'medium', 'low', null]);
  });

  it("previewBand for HRV uses the series' own range", () => {
    const band = previewBand('hrv');
    const values = [48, 52, 48, 52, 50, 50, 60, 50, 40, null];
    expect(values.map((_, i) => band(values, i))).toEqual([null, null, null, null, 'within', 'within', 'above', 'within', 'below', null]);
  });

  it('previewSummaries returns the 30- and 90-day windows', () => {
    const points = Array.from({ length: 40 }, (_, i) => ({
      day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
      inUse: 50,
      option: 52,
      reference: null,
    }));
    const summaries = previewSummaries({ metric: 'hrv', inUseAlgo: ALGO.hrv, optionAlgo: 'hrv.fake@9', points });
    expect(summaries.map((s) => [s.windowDays, s.pairedDays, s.state])).toEqual([
      [30, 30, 'ready'],
      [90, 40, 'ready'],
    ]);
    expect(PREVIEW_RESOLUTION).toEqual({ hrv: 1, restingHr: 1, respiratory: 0.1, skinTemp: 0.05, readiness: 1, sleepScore: 1, maxHr: 0.21, load: 0.21, stages: 1 });
  });

  it('setAlgoChoice recomputes once and shows recalculating', async () => {
    const h = host({ accuracy: true, history: true });
    expect(await switchCalculation(h, 'hrv', 'hrv.fake@9')).toBe(true);
    expect(h.recomputes).toEqual(['recalculating']);
    expect(h.state.algoChoices).toEqual({ hrv: 'hrv.fake@9' });
    expect(h.state.calculation).toEqual(IDLE_CALCULATION);
    expect(await h.settings.getSetting(ALGO_CHOICES_KEY)).toBe('{"hrv":"hrv.fake@9"}');
    expect(await switchCalculation(h, 'hrv', null)).toBe(true);
    expect(h.recomputes).toHaveLength(2);
    expect(h.state.algoChoices).toEqual({});
  });

  it('a switch recomputes with the new choice before it saves it', async () => {
    const h = host({ accuracy: true, history: true });
    await switchCalculation(h, 'hrv', 'hrv.fake@9');
    expect(h.recomputedWith).toEqual([{ hrv: 'hrv.fake@9' }]);
    expect(h.savedDuring).toEqual([null]);
    expect(await recomputePending(h.settings)).toBe(false);
  });

  it('a failed recompute restores the previous calculation and reports the failure', async () => {
    const h = host({ accuracy: true, history: true }, false, false, 1);
    expect(await switchCalculation(h, 'hrv', 'hrv.fake@9')).toBe(false);
    expect(h.recomputedWith).toEqual([{ hrv: 'hrv.fake@9' }, {}]);
    expect(h.state.algoChoices).toEqual({});
    expect(await h.settings.getSetting(ALGO_CHOICES_KEY)).toBeNull();
    expect(await recomputePending(h.settings)).toBe(false);
    expect(h.state.calculation).toEqual(IDLE_CALCULATION);
    expect(h.state.calculationFailure).toEqual({ metric: 'hrv', algo: 'hrv.fake@9' });
    expect(h.failures).toHaveLength(1);
    expect(await switchCalculation(h, 'hrv', 'hrv.fake@9')).toBe(true);
    expect(h.state.calculationFailure).toBeNull();
  });

  it('when restoring fails too, the history is recomputed at the next start', async () => {
    const h = host({ accuracy: true, history: true }, false, false, 2);
    expect(await switchCalculation(h, 'hrv', 'hrv.fake@9')).toBe(false);
    expect(await h.settings.getSetting(ALGO_RECOMPUTE_KEY)).not.toBeNull();
    expect(await finishInterruptedSwitch(h)).toBe(true);
    expect(h.recomputedWith.at(-1)).toEqual({});
    expect(await recomputePending(h.settings)).toBe(false);
    expect(h.state.calculation).toEqual(IDLE_CALCULATION);
  });

  it('a switch cut off by closing the app is finished at the next start with the saved choice', async () => {
    const h = host({ accuracy: true, history: true });
    await h.settings.setSetting(ALGO_CHOICES_KEY, '{"hrv":"hrv.fake@9"}');
    expect(await finishInterruptedSwitch(h)).toBe(false);
    expect(h.recomputes).toEqual([]);
    await h.settings.setSetting(ALGO_RECOMPUTE_KEY, '1');
    expect(await finishInterruptedSwitch(h)).toBe(true);
    expect(h.recomputes).toEqual(['recalculating']);
    expect(h.recomputedWith).toEqual([{ hrv: 'hrv.fake@9' }]);
    expect(await recomputePending(h.settings)).toBe(false);
  });

  it('a preview that finishes after a switch started is dropped', async () => {
    const h = host({ accuracy: true, history: true }, true);
    const preview = runCalculationPreview(h, 'hrv', 'hrv.fake@9');
    expect(h.state.calculation.status).toBe('previewing');
    const switching = switchCalculation(h, 'hrv', 'hrv.fake@9');
    expect(h.state.calculation.status).toBe('recalculating');
    h.release();
    await Promise.all([preview, switching]);
    expect(h.recomputes).toEqual(['recalculating']);
    expect(h.state.calculation).toEqual(IDLE_CALCULATION);
  });

  it('a preview asked for while recalculating leaves the state at recalculating', async () => {
    const h = host({ accuracy: true, history: true }, false, true);
    const switching = switchCalculation(h, 'hrv', 'hrv.fake@9');
    await Promise.resolve();
    await runCalculationPreview(h, 'hrv', 'hrv.fake@9');
    expect(h.state.calculation.status).toBe('recalculating');
    h.release();
    await switching;
    expect(h.references).toEqual([]);
    expect(h.state.calculation).toEqual(IDLE_CALCULATION);
  });

  it('a second switch keeps recalculating until the last one ends', async () => {
    const h = host({ accuracy: true, history: true }, false, true);
    const first = switchCalculation(h, 'hrv', 'hrv.fake@9');
    const second = switchCalculation(h, 'hrv', null);
    h.release();
    await first;
    expect(h.state.calculation.status).toBe('recalculating');
    await second;
    expect(h.state.calculation).toEqual(IDLE_CALCULATION);
    expect(h.state.algoChoices).toEqual({});
  });

  it('an unknown calculation is refused without recomputing', async () => {
    const h = host({ accuracy: true, history: true });
    expect(await switchCalculation(h, 'hrv', 'hrv.gone@4')).toBe(false);
    expect(h.recomputes).toEqual([]);
    expect(await recomputePending(h.settings)).toBe(false);
    expect(h.state.calculation).toEqual(IDLE_CALCULATION);
    expect(h.state.calculationFailure).toEqual({ metric: 'hrv', algo: 'hrv.gone@4' });
    expect(h.failures).toHaveLength(1);
  });

  it('previewCalculation leaves out the vendor reference when its use for accuracy is off', async () => {
    const off = host({ accuracy: false, history: true });
    await runCalculationPreview(off, 'hrv', 'hrv.fake@9');
    expect(off.references).toEqual([null]);
    expect(off.state.calculation).toEqual({ status: 'ready', metric: 'hrv', preview: series('hrv.fake@9') });
    const on = host({ accuracy: true, history: true });
    await runCalculationPreview(on, 'hrv', 'hrv.fake@9');
    expect(on.references).toEqual([on.state.vendorData]);
  });
});
