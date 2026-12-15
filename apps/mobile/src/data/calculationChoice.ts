import {
  CANDIDATE_METRICS,
  PREVIEW_WINDOWS,
  SLOTS,
  alternativesOf,
  clearRecompute,
  dayNumber,
  loadAlgoChoices,
  markRecompute,
  recomputePending,
  saveAlgoChoices,
  summarisePreview,
  withAlgoChoice,
} from '@openhoop/core/calculations';
import type { AlgoChoices, BandOf, CandidateMetric, PreviewPoint, PreviewSeries, PreviewSummary, SettingsStore, Slots } from '@openhoop/core/calculations';
import type { VendorData } from '@openhoop/core';
import { LOAD_MAX } from '@openhoop/analytics';

import { isTranslationKey, type TranslationKey } from '@/i18n';
import { LOAD_DISPLAY_MAX } from '@/lib/loadDisplay';

import { BASELINE_DAYS, MIN_BASELINE_NIGHTS, mean, rangeStatus, stdev } from './derived';
import { bandOf } from './readinessDerived';
import { TERMS, type TermId } from './terms';
import type { UserData } from './userData';

export const CHOICE_NAME: Readonly<Record<CandidateMetric, TranslationKey>> = {
  hrv: TERMS.hrv.name,
  restingHr: TERMS.restingHr.name,
  respiratory: TERMS.respiratoryRate.name,
  skinTemp: TERMS.skinTemp.name,
  readiness: TERMS.readiness.name,
  sleepScore: TERMS.sleepScore.name,
  maxHr: 'calc.metric.maxHr',
  load: TERMS.load.name,
  stages: TERMS.stages.name,
};

const TERM_CHOICE: Readonly<Partial<Record<TermId, CandidateMetric>>> = {
  readiness: 'readiness',
  hrv: 'hrv',
  restingHr: 'restingHr',
  respiratoryRate: 'respiratory',
  beatQuality: 'hrv',
  skinTemp: 'skinTemp',
  skinTempChange: 'skinTemp',
  sleepScore: 'sleepScore',
  load: 'load',
  loadDose: 'load',
  loadMaxHr: 'maxHr',
  stages: 'stages',
  restorative: 'stages',
  latency: 'stages',
  disturbances: 'stages',
};

export const PREVIEW_RESOLUTION: Readonly<Record<CandidateMetric, number>> = {
  hrv: 1,
  restingHr: 1,
  respiratory: 0.1,
  skinTemp: 0.05,
  readiness: 1,
  sleepScore: 1,
  maxHr: LOAD_MAX / LOAD_DISPLAY_MAX,
  load: LOAD_MAX / LOAD_DISPLAY_MAX,
  stages: 1,
};

export interface CalculationState {
  status: 'idle' | 'previewing' | 'ready' | 'recalculating' | 'failed';
  metric: CandidateMetric | null;
  preview: PreviewSeries | null;
}

export const IDLE_CALCULATION: CalculationState = { status: 'idle', metric: null, preview: null };

export interface CalculationOption {
  algo: string;
  name: TranslationKey;
  line: TranslationKey;
  basis: TranslationKey | null;
  active: boolean;
}

function ownRange(values: readonly (number | null)[], index: number): string | null {
  const earlier = values.slice(Math.max(0, index - BASELINE_DAYS), Math.max(0, index)).filter((v): v is number => v !== null);
  if (earlier.length < MIN_BASELINE_NIGHTS) return null;
  const m = mean(earlier);
  const sd = stdev(earlier);
  if (m === null || sd === null) return null;
  return rangeStatus(values[index] ?? null, { mean: m, low: m - sd, high: m + sd, count: earlier.length });
}

export function previewBand(metric: CandidateMetric): BandOf {
  if (metric === 'readiness') return (values, index) => bandOf(values[index] ?? null);
  return ownRange;
}

function knownKey(key: string): TranslationKey | null {
  return isTranslationKey(key) ? key : null;
}

function copyKey(algo: string, part: 'name' | 'line', fallback: TranslationKey): TranslationKey {
  return knownKey(`calc.${algo}.${part}`) ?? fallback;
}

export function calculationOptions(metric: CandidateMetric, choices: AlgoChoices, slots: Slots = SLOTS): CalculationOption[] {
  const current = slots[metric].current.algo;
  const alternatives = alternativesOf(slots, metric);
  const chosen = choices[metric];
  const active = chosen !== undefined && alternatives.includes(chosen) ? chosen : current;
  return [
    { algo: current, name: 'calc.current.name', line: copyKey(current, 'line', 'calc.current.line'), basis: knownKey(`basis.${current}`), active: active === current },
    ...alternatives.map((algo) => ({
      algo,
      name: copyKey(algo, 'name', 'calc.unnamed.name'),
      line: copyKey(algo, 'line', 'calc.unnamed.line'),
      basis: knownKey(`basis.${algo}`),
      active: active === algo,
    })),
  ];
}

export function metricsWithChoice(slots: Slots = SLOTS): CandidateMetric[] {
  return CANDIDATE_METRICS.filter((metric) => alternativesOf(slots, metric).length > 0);
}

export function choiceForTerm(term: TermId, slots: Slots = SLOTS): CandidateMetric | null {
  const metric = TERM_CHOICE[term];
  return metric !== undefined && alternativesOf(slots, metric).length > 0 ? metric : null;
}

export function usesChosenCalculation(term: TermId, choices: AlgoChoices, slots: Slots = SLOTS): boolean {
  const metric = choiceForTerm(term, slots);
  if (metric === null) return false;
  return calculationOptions(metric, choices, slots)[0]?.active === false;
}

export function firstSelection(options: readonly CalculationOption[]): string {
  return (options.find((o) => !o.active) ?? options[0])?.algo ?? '';
}

export function windowPoints(series: PreviewSeries, windowDays: number): PreviewPoint[] {
  const last = series.points[series.points.length - 1];
  if (last === undefined) return [];
  const from = dayNumber(last.day) - windowDays + 1;
  return series.points.filter((p) => dayNumber(p.day) >= from);
}

export function previewSummaries(series: PreviewSeries): PreviewSummary[] {
  return PREVIEW_WINDOWS.map((window) => summarisePreview(series, window, previewBand(series.metric), PREVIEW_RESOLUTION[series.metric]));
}

export interface CalculationFailure {
  metric: CandidateMetric;
  algo: string | null;
}

export interface CalculationPatch {
  algoChoices?: AlgoChoices;
  calculation?: CalculationState;
  calculationFailure?: CalculationFailure | null;
}

export interface CalculationHost {
  settings: SettingsStore;
  slots?: Slots;
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  recomputeAll(choices: AlgoChoices): Promise<void>;
  preview(metric: CandidateMetric, optionAlgo: string, reference: VendorData | null): Promise<PreviewSeries>;
  current(): { calculation: CalculationState; userData: UserData; vendorData: VendorData };
  patch(change: CalculationPatch): void;
  fail(error: unknown): void;
}

async function recomputeWith(host: CalculationHost, previous: AlgoChoices, next: AlgoChoices): Promise<void> {
  await markRecompute(host.settings);
  try {
    await host.recomputeAll(next);
  } catch (error) {
    await host.recomputeAll(previous).then(
      () => clearRecompute(host.settings),
      () => undefined,
    );
    throw error;
  }
  await saveAlgoChoices(host.settings, next);
  await clearRecompute(host.settings);
}

export async function switchCalculation(host: CalculationHost, metric: CandidateMetric, algo: string | null): Promise<boolean> {
  const pending: CalculationState = { status: 'recalculating', metric, preview: null };
  host.patch({ calculation: pending, calculationFailure: null });
  try {
    await host.exclusive(async () => {
      const previous = await loadAlgoChoices(host.settings, host.slots);
      const next = withAlgoChoice(previous, metric, algo, host.slots);
      await recomputeWith(host, previous, next);
      host.patch({ algoChoices: next });
    });
    return true;
  } catch (error) {
    host.patch({ calculationFailure: { metric, algo } });
    host.fail(error);
    return false;
  } finally {
    if (host.current().calculation === pending) host.patch({ calculation: IDLE_CALCULATION });
  }
}

export async function finishInterruptedSwitch(host: CalculationHost): Promise<boolean> {
  if (!(await recomputePending(host.settings))) return false;
  const pending: CalculationState = { status: 'recalculating', metric: null, preview: null };
  host.patch({ calculation: pending });
  try {
    await host.exclusive(async () => {
      await host.recomputeAll(await loadAlgoChoices(host.settings, host.slots));
      await clearRecompute(host.settings);
    });
  } catch (error) {
    host.fail(error);
  } finally {
    if (host.current().calculation === pending) host.patch({ calculation: IDLE_CALCULATION });
  }
  return true;
}

export async function runCalculationPreview(host: CalculationHost, metric: CandidateMetric, optionAlgo: string): Promise<void> {
  if (host.current().calculation.status === 'recalculating') return;
  const pending: CalculationState = { status: 'previewing', metric, preview: null };
  host.patch({ calculation: pending });
  const { userData, vendorData } = host.current();
  const reference = userData.vendorUse.accuracy ? vendorData : null;
  try {
    const preview = await host.exclusive(() => host.preview(metric, optionAlgo, reference));
    if (host.current().calculation === pending) host.patch({ calculation: { status: 'ready', metric, preview } });
  } catch {
    if (host.current().calculation === pending) host.patch({ calculation: { status: 'failed', metric, preview: null } });
  }
}
