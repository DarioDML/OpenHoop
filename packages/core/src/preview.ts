import { shadowDays } from './pipeline';
import type { RecomputeOptions } from './pipeline';
import { PREVIEW_DAYS, previewSeries } from './previewSummary';
import type { PreviewSeries } from './previewSummary';
import type { CandidateMetric } from './candidates/index';
import type { Store } from './store/types';
import type { VendorData } from './vendorImport';

export * from './previewSummary';

const DAY_S = 86_400;

export interface PreviewOptions extends Omit<RecomputeOptions, 'from' | 'to'> {
  metric: CandidateMetric;
  optionAlgo: string;
  nowS: number;
  reference: VendorData | null;
  onProgress?: (done: number, total: number) => void;
}

export async function calculationPreview(store: Store, opts: PreviewOptions): Promise<PreviewSeries> {
  const { metric, optionAlgo, nowS, reference, onProgress, ...recompute } = opts;
  const days = await shadowDays(store, { ...recompute, nowS, metric, from: nowS - PREVIEW_DAYS * DAY_S, to: nowS }, onProgress);
  return previewSeries(days, metric, optionAlgo, reference);
}
