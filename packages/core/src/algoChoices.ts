import { SLOTS, alternativesOf, isCandidateMetric } from './candidates/index';
import type { CandidateMetric, Slots } from './candidates/index';
import type { Store } from './store/types';

export const ALGO_CHOICES_KEY = 'algo.choices';

export type AlgoChoices = Readonly<Partial<Record<CandidateMetric, string>>>;

export type SettingsStore = Pick<Store, 'getSetting' | 'setSetting'>;

export class AlgoChoiceError extends Error {
  constructor(metric: CandidateMetric, algo: string) {
    super(`${algo} is not a calculation that ${metric} can use`);
    this.name = 'AlgoChoiceError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function parseAlgoChoices(text: string | null, slots: Slots = SLOTS): AlgoChoices {
  if (text === null) return {};
  const parsed = readJson(text);
  if (!isRecord(parsed)) return {};
  const out: Partial<Record<CandidateMetric, string>> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!isCandidateMetric(key) || typeof value !== 'string') continue;
    if (alternativesOf(slots, key).includes(value)) out[key] = value;
  }
  return out;
}

export function serializeAlgoChoices(choices: AlgoChoices): string {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(choices).sort()) {
    const value = isCandidateMetric(key) ? choices[key] : undefined;
    if (value !== undefined) sorted[key] = value;
  }
  return JSON.stringify(sorted);
}

export async function loadAlgoChoices(store: SettingsStore, slots: Slots = SLOTS): Promise<AlgoChoices> {
  return parseAlgoChoices(await store.getSetting(ALGO_CHOICES_KEY), slots);
}

export function withAlgoChoice(choices: AlgoChoices, metric: CandidateMetric, algo: string | null, slots: Slots = SLOTS): AlgoChoices {
  const clear = algo === null || algo === slots[metric].current.algo;
  if (!clear && !alternativesOf(slots, metric).includes(algo)) throw new AlgoChoiceError(metric, algo);
  const next: Partial<Record<CandidateMetric, string>> = { ...choices };
  if (clear) delete next[metric];
  else next[metric] = algo;
  return next;
}

export async function saveAlgoChoices(store: SettingsStore, choices: AlgoChoices): Promise<void> {
  await store.setSetting(ALGO_CHOICES_KEY, serializeAlgoChoices(choices));
}

export async function saveAlgoChoice(
  store: SettingsStore,
  metric: CandidateMetric,
  algo: string | null,
  slots: Slots = SLOTS,
): Promise<AlgoChoices> {
  const next = withAlgoChoice(await loadAlgoChoices(store, slots), metric, algo, slots);
  await saveAlgoChoices(store, next);
  return next;
}

export const ALGO_RECOMPUTE_KEY = 'algo.recompute';

export async function markRecompute(store: SettingsStore): Promise<void> {
  await store.setSetting(ALGO_RECOMPUTE_KEY, '1');
}

export async function clearRecompute(store: SettingsStore): Promise<void> {
  await store.setSetting(ALGO_RECOMPUTE_KEY, '');
}

export async function recomputePending(store: SettingsStore): Promise<boolean> {
  return (await store.getSetting(ALGO_RECOMPUTE_KEY)) === '1';
}
