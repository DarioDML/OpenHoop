import { COMPARISON_MIN_HELD_OUT, agreement, chronologicalSplit, noWorse, usesSecondSensor } from '@openhoop/analytics';
import type { Agreement, Series } from '@openhoop/analytics';
import { CANDIDATE_METRICS, SLOTS } from './candidates/index';
import type { AlgoSlot, CandidateMetric, Features, FitParams, FitRow, SkinBaselineInput, Slots } from './candidates/index';
import type { ShadowDay } from './day/shadow';
import { shadowDays } from './pipeline';
import type { RecomputeOptions } from './pipeline';
import { dayNumber, pairedCycle, vendorValue } from './previewSummary';
import type { Store } from './store/types';
import type { VendorData } from './vendorImport';

export const READINESS_BASELINE_Z = 0.25;

const DAY_S = 86_400;

export type VersionKind = 'current' | 'candidate' | 'probe' | 'fitted';

export interface VersionReport {
  algo: string;
  probe: string | null;
  kind: VersionKind;
  available: number;
  heldOut: Agreement | null;
  params: FitParams | null;
  verdict: 'current' | 'no-worse' | 'worse' | 'too-few';
}

export interface ComparedNight {
  day: string;
  heldOut: boolean;
  reference: number | null;
  values: readonly (number | null)[];
}

export interface BaselineCluster {
  n: number;
  median: number;
  q1: number;
  q3: number;
}

export interface MetricReport {
  metric: CandidateMetric;
  shared: number;
  fitNights: number;
  heldOutNights: number;
  versions: readonly VersionReport[];
  nights: readonly ComparedNight[];
  atBaseline: BaselineCluster | null;
}

export interface ComparisonReport {
  from: string | null;
  to: string | null;
  metrics: readonly MetricReport[];
}

export interface CompareOptions extends Omit<RecomputeOptions, 'from' | 'to'> {
  onProgress?: (done: number, total: number) => void;
}

interface FitRule {
  fit(rows: readonly FitRow[]): FitParams | null;
  predict(features: Features, params: FitParams): number | null;
}

interface Spec {
  algo: string;
  probe: string | null;
  kind: VersionKind;
  rule: FitRule | null;
}

function specsOf<I, O>(slot: AlgoSlot<I, O>): Spec[] {
  return [
    { algo: slot.current.algo, probe: null, kind: 'current', rule: null },
    ...slot.candidates.map((c): Spec => ({ algo: c.algo, probe: null, kind: 'candidate', rule: null })),
    ...slot.probes.map((p): Spec => ({ algo: p.algo, probe: p.probe, kind: 'probe', rule: null })),
    ...slot.fitted.map((f): Spec => ({ algo: f.algo, probe: null, kind: 'fitted', rule: f })),
  ];
}

// The change in an export is not corrected for the second sensor, so it says nothing about a change that is.
function skinSpecs(slots: Slots): Spec[] {
  return specsOf(slots.skinTemp).filter((spec) => !usesSecondSensor(spec.algo));
}

function specsBy(slots: Slots): Record<CandidateMetric, Spec[]> {
  return {
    hrv: specsOf(slots.hrv),
    restingHr: specsOf(slots.restingHr),
    respiratory: specsOf(slots.respiratory),
    skinTemp: skinSpecs(slots),
    readiness: specsOf(slots.readiness),
    sleepScore: specsOf(slots.sleepScore),
    maxHr: specsOf(slots.maxHr),
    load: specsOf(slots.load),
    stages: specsOf(slots.stages),
  };
}

type BaselineRule = (input: SkinBaselineInput) => number | null;

function skinRules(slots: Slots): Map<string, BaselineRule> {
  const slot = slots.skinTemp;
  const rules = new Map<string, BaselineRule>();
  for (const version of [slot.current, ...slot.candidates]) rules.set(specKey(version.algo, null), (input) => version.run(input));
  for (const probe of slot.probes) rules.set(specKey(probe.algo, probe.probe), (input) => probe.run(input));
  return rules;
}

function specKey(algo: string, probe: string | null): string {
  return probe === null ? algo : `${algo}#${probe}`;
}

function finite(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) ? value : null;
}

function entryOf(day: ShadowDay, metric: CandidateMetric, spec: Spec): { value: number | null; features: Features | null } {
  const found = day.values[metric]?.find((v) => v.algo === spec.algo && v.probe === spec.probe);
  return { value: finite(found?.value), features: found?.features ?? null };
}

function quantile(sorted: readonly number[], q: number): number {
  const position = (sorted.length - 1) * q;
  const below = Math.floor(position);
  const low = sorted[below] ?? 0;
  const high = sorted[Math.min(below + 1, sorted.length - 1)] ?? low;
  return low + (high - low) * (position - below);
}

function baselineCluster(days: readonly ShadowDay[], current: Spec, vendor: VendorData): BaselineCluster | null {
  const official: number[] = [];
  for (const day of days) {
    const z = entryOf(day, 'readiness', current).features?.['z'];
    const recovery = finite(pairedCycle(day.record, vendor.cycles)?.recoveryPct);
    if (z === undefined || recovery === null || Math.abs(z) > READINESS_BASELINE_Z) continue;
    official.push(recovery);
  }
  if (official.length === 0) return null;
  official.sort((a, b) => a - b);
  return { n: official.length, median: quantile(official, 0.5), q1: quantile(official, 0.25), q3: quantile(official, 0.75) };
}

function skinReferences(days: readonly ShadowDay[], vendor: VendorData, rule: BaselineRule): (number | null)[] {
  const absolute = days.map((d) => finite(pairedCycle(d.record, vendor.cycles)?.skinTempC));
  return absolute.map((value, i) => {
    if (value === null) return null;
    const baseline = rule({ history: absolute.slice(0, i).map((meanC) => ({ meanC })) });
    return baseline === null ? null : value - baseline;
  });
}

function seriesAt(ours: readonly (number | null)[], reference: readonly (number | null)[], indices: readonly number[]): Series {
  const mine: number[] = [];
  const theirs: number[] = [];
  for (const i of indices) {
    const a = ours[i];
    const b = reference[i];
    if (a === null || a === undefined || b === null || b === undefined) continue;
    mine.push(a);
    theirs.push(b);
  }
  return { ours: mine, reference: theirs };
}

function countPaired(ours: readonly (number | null)[], reference: readonly (number | null)[]): number {
  return ours.reduce<number>((n, v, i) => (v !== null && reference[i] !== null && reference[i] !== undefined ? n + 1 : n), 0);
}

function metricReport(metric: CandidateMetric, days: readonly ShadowDay[], vendor: VendorData, specs: readonly Spec[], slots: Slots): MetricReport {
  const rules = metric === 'skinTemp' ? skinRules(slots) : null;
  const common = days.map((d) => finite(vendorValue(metric, d.record, vendor)));
  const references = specs.map((spec) => {
    if (rules === null) return common;
    const rule = rules.get(specKey(spec.algo, spec.probe)) ?? rules.get(specKey(slots.skinTemp.current.algo, null));
    return rule === undefined ? days.map(() => null) : skinReferences(days, vendor, rule);
  });
  const entries = specs.map((spec) => days.map((d) => entryOf(d, metric, spec)));
  const judged = specs.map((spec, k) => (spec.kind === 'fitted' ? -1 : k)).filter((k) => k >= 0);

  const shared = days.map((_, i) => i).filter((i) => judged.every((k) => entries[k]?.[i]?.value !== null && references[k]?.[i] !== null));
  const { fit, heldOut } = chronologicalSplit(shared);
  const heldOutSet = new Set(heldOut);

  const values: (number | null)[][] = [];
  const params: (FitParams | null)[] = [];
  specs.forEach((spec, k) => {
    const own = entries[k] ?? [];
    const reference = references[k] ?? [];
    if (spec.rule === null) {
      values.push(own.map((e) => e.value));
      params.push(null);
      return;
    }
    const rows: FitRow[] = [];
    for (const i of fit) {
      const features = own[i]?.features;
      const target = reference[i];
      if (features !== null && features !== undefined && target !== null && target !== undefined) rows.push({ features, reference: target });
    }
    const fitted = rows.length > 0 ? spec.rule.fit(rows) : null;
    params.push(fitted);
    const rule = spec.rule;
    values.push(own.map((e) => (fitted === null || e.features === null ? null : finite(rule.predict(e.features, fitted)))));
  });

  const agreements = specs.map((_, k) => {
    const ours = values[k] ?? [];
    const reference = references[k] ?? [];
    const held = seriesAt(ours, reference, heldOut);
    return agreement(held, seriesAt(ours, reference, fit));
  });
  const currentIndex = specs.findIndex((s) => s.kind === 'current');
  const currentAgreement = agreements[currentIndex] ?? null;

  const versions = specs.map((spec, k): VersionReport => {
    const held = agreements[k] ?? null;
    const enough = spec.kind === 'fitted' ? (held?.n ?? 0) >= COMPARISON_MIN_HELD_OUT : heldOut.length >= COMPARISON_MIN_HELD_OUT;
    return {
      algo: spec.algo,
      probe: spec.probe,
      kind: spec.kind,
      available: countPaired(values[k] ?? [], references[k] ?? []),
      heldOut: held,
      params: params[k] ?? null,
      verdict: spec.kind === 'current' ? 'current' : !enough ? 'too-few' : noWorse(held, currentAgreement) ? 'no-worse' : 'worse',
    };
  });

  const currentReference = references[currentIndex] ?? common;
  return {
    metric,
    shared: shared.length,
    fitNights: fit.length,
    heldOutNights: heldOut.length,
    versions,
    nights: shared.map((i) => ({
      day: days[i]?.day ?? '',
      heldOut: heldOutSet.has(i),
      reference: currentReference[i] ?? null,
      values: values.map((v) => v[i] ?? null),
    })),
    atBaseline: metric === 'readiness' && specs[currentIndex] !== undefined ? baselineCluster(days, specs[currentIndex], vendor) : null,
  };
}

export function buildReport(days: readonly ShadowDay[], vendor: VendorData, slots: Slots): ComparisonReport {
  const sorted = [...days].sort((a, b) => dayNumber(a.day) - dayNumber(b.day));
  const specs = specsBy(slots);
  return {
    from: sorted[0]?.day ?? null,
    to: sorted[sorted.length - 1]?.day ?? null,
    metrics: CANDIDATE_METRICS.map((metric) => metricReport(metric, sorted, vendor, specs[metric], slots)),
  };
}

function exportSpan(vendor: VendorData): { from: number; to: number } | null {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const t of [...vendor.cycles.map((c) => c.startT), ...vendor.sleeps.map((s) => s.onset)]) {
    first = Math.min(first, t);
    last = Math.max(last, t);
  }
  return Number.isFinite(first) ? { from: first - DAY_S, to: last + 2 * DAY_S } : null;
}

export async function compareCandidates(store: Store, vendor: VendorData, opts: CompareOptions): Promise<ComparisonReport> {
  const span = exportSpan(vendor);
  if (span === null) return { from: null, to: null, metrics: [] };
  const { onProgress, ...recompute } = opts;
  const days = await shadowDays(store, { ...recompute, ...span }, onProgress);
  return buildReport(days, vendor, opts.slots ?? SLOTS);
}
