import { CANDIDATE_METRICS, PREVIEW_WINDOWS, SLOTS, alternativesOf, dayNumber, saveAlgoChoice, summarisePreview } from '@openhoop/core/calculations';
import type { AlgoChoices, BandOf, CandidateMetric, PreviewPoint, PreviewSeries, PreviewSummary, SettingsStore, Slots } from '@openhoop/core/calculations';
import type { VendorData } from '@openhoop/core';

import { isTranslationKey, type TranslationKey } from '@/i18n';

import { BASELINE_DAYS, MIN_BASELINE_NIGHTS, mean, rangeStatus, stdev } from './derived';
import { bandOf } from './readinessDerived';
import type { TermId } from './terms';
import type { UserData } from './userData';

export const CHOICE_NAME: Readonly<Record<CandidateMetric, TranslationKey>> = {
  hrv: 'metric.hrv',
  restingHr: 'metric.restingHr',
  respiratory: 'metric.respiratoryRate',
  skinTemp: 'metric.skinTemp',
  readiness: 'score.readiness',
  sleepScore: 'metric.sleepScore',
  maxHr: 'score.load',
};

const TERM_CHOICE: Readonly<Partial<Record<TermId, CandidateMetric>>> = {
  readiness: 'readiness',
  hrv: 'hrv',
  restingHr: 'restingHr',
  respiratoryRate: 'respiratory',
  skinTemp: 'skinTemp',
  skinTempChange: 'skinTemp',
  sleepScore: 'sleepScore',
  load: 'maxHr',
};

export const PREVIEW_RESOLUTION: Readonly<Record<CandidateMetric, number>> = {
  hrv: 1,
  restingHr: 1,
  respiratory: 0.1,
  skinTemp: 0.05,
  readiness: 1,
  sleepScore: 1,
  maxHr: 0.1,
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

export interface CalculationPatch {
  algoChoices?: AlgoChoices;
  calculation?: CalculationState;
}

export interface CalculationHost {
  settings: SettingsStore;
  slots?: Slots;
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  recomputeAll(): Promise<void>;
  preview(metric: CandidateMetric, optionAlgo: string, reference: VendorData | null): Promise<PreviewSeries>;
  current(): { calculation: CalculationState; userData: UserData; vendorData: VendorData };
  patch(change: CalculationPatch): void;
  fail(error: unknown): void;
}

export async function switchCalculation(host: CalculationHost, metric: CandidateMetric, algo: string | null): Promise<void> {
  const pending: CalculationState = { status: 'recalculating', metric, preview: null };
  host.patch({ calculation: pending });
  try {
    await host.exclusive(async () => {
      host.patch({ algoChoices: await saveAlgoChoice(host.settings, metric, algo, host.slots) });
      await host.recomputeAll();
    });
    if (host.current().calculation === pending) host.patch({ calculation: IDLE_CALCULATION });
  } catch (error) {
    if (host.current().calculation === pending) host.patch({ calculation: { status: 'failed', metric, preview: null } });
    host.fail(error);
  }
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
