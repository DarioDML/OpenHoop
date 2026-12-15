import { isValidHr, lowerBound, sortedUnique } from './series';
import { STAGE_EPOCH_S, STAGE_MIN_VALID_S, epochSeries, hasSignal, stageFeatures } from './stageFeatures';
import type { EpochSeries } from './stageFeatures';
import { forwardBackward, stageNight } from './stages';
import type { NightPosterior, StageSpan, StagedNight } from './stages';
import { STAGE_MODEL } from './stagesModel';
import { STAGE_MODEL_V3 } from './stagesModelV3';
import { mapSeries, nanSeries, ranks, seriesMedian, sortedMedian, subtract, windowMax, windowMean, windowMedian, windowMin, windowSd } from './stageWindows';
import { CANDIDATE_ALGO } from './types';
import type { Outcome, Sample } from './types';

/**
 * Sleep stages, candidate model stages.nn-ctx-hmm30s@3, for a finished night only. Reference: test/stage_features_v3.py and
 * test/train_stages_v3.py.
 *
 * It reads the inputs of the standard model (stages.ts) plus short movements inside each epoch, motion, heart rate and variability
 * measures against the night itself, changes in the beat measures and band means of a few inputs from 30 seconds to 15 minutes
 * before and after the epoch. A first network turns them into log-probabilities of wake / light / deep / REM; a second network reads
 * those over the 20 minutes around each epoch. The hidden Markov smoothing, the awake rule and the period handling are those of the
 * standard model, with this model's own class shares, transitions and decoder settings.
 */

const CLASS_COUNT = 4;
const HR_SCALE_FLOOR = 1;
const MOTION_FLOOR_G = 1e-4;
const LOG_OFFSET = 0.1;
const ACTIVE_RATIO = 2;
const HOURS_CAP = 8;
const MAD_SCALE = 1.4826;
const BASE_W = 120;
const PERCENTILE_90 = 0.9;

type Band = readonly [number, number];
type Columns = Map<string, Float64Array>;

interface Net {
  readonly hidden: readonly (readonly number[])[];
  readonly hiddenBias: readonly number[];
  readonly output: readonly (readonly number[])[];
  readonly outputBias: readonly number[];
}

interface Standardised {
  readonly mean: readonly number[];
  readonly scale: readonly number[];
  readonly nets: readonly Net[];
}

interface ModelV3 {
  readonly weightUnit: number;
  readonly inputCap: number;
  readonly temper: number;
  readonly wakeShare: number;
  readonly priorPower: readonly number[];
  readonly prior: readonly number[];
  readonly transition: readonly (readonly number[])[];
  readonly first: Standardised & { readonly features: readonly string[]; readonly motionFrom: number; readonly beatsFrom: number };
  readonly second: Standardised & { readonly bands: readonly Band[] };
  readonly context: {
    readonly bands: readonly Band[];
    readonly signals: readonly string[];
    readonly beatBands: readonly Band[];
    readonly beatSignals: readonly string[];
  };
}

const MODEL: ModelV3 = STAGE_MODEL_V3;

interface EpochSeconds {
  hr: number[][];
  motion: number[][];
}

export interface StageTraceV3 {
  features: number[][];
  scored: boolean[];
  firstLogP: number[][];
  secondFeatures: number[][];
  posterior: number[][];
}

function at(values: Float64Array, k: number): number {
  return values[k] ?? Number.NaN;
}

function epochSeconds(rows: readonly Sample[], start: number, epochs: number): EpochSeconds {
  const out: EpochSeconds = { hr: [], motion: [] };
  for (let k = 0; k < epochs; k++) {
    out.hr.push([]);
    out.motion.push([]);
  }
  const end = start + epochs * STAGE_EPOCH_S;
  for (let i = lowerBound(rows, start); i < rows.length; i++) {
    const r = rows[i];
    if (r === undefined || r.t >= end) break;
    const k = Math.floor((r.t - start) / STAGE_EPOCH_S);
    if (isValidHr(r.hr)) out.hr[k]?.push(r.hr);
    if (r.motionG !== null && Number.isFinite(r.motionG) && r.motionG >= 0) out.motion[k]?.push(r.motionG);
  }
  return out;
}

function perEpoch(seconds: readonly number[][], fn: (sorted: Float64Array) => number): Float64Array {
  return Float64Array.from(seconds, (values) => (values.length >= STAGE_MIN_VALID_S ? fn(Float64Array.from(values).sort()) : Number.NaN));
}

function percentile90(sorted: Float64Array): number {
  const pos = (sorted.length - 1) * PERCENTILE_90;
  const low = Math.floor(pos);
  const high = Math.min(low + 1, sorted.length - 1);
  return at(sorted, low) + (at(sorted, high) - at(sorted, low)) * (pos - low);
}

/** Mean of the finite values of x[k + a .. k + b] for each k, NaN when there are none. */
function leadLag(values: Float64Array, a: number, b: number): Float64Array {
  const n = values.length;
  const sums = new Float64Array(n + 1);
  const counts = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) {
    const v = at(values, k);
    const ok = Number.isFinite(v);
    sums[k + 1] = at(sums, k) + (ok ? v : 0);
    counts[k + 1] = at(counts, k) + (ok ? 1 : 0);
  }
  const clip = (i: number): number => Math.min(Math.max(i, 0), n);
  const out = nanSeries(n);
  for (let k = 0; k < n; k++) {
    const low = clip(k + a);
    const high = Math.max(clip(k + b + 1), low);
    const count = at(counts, high) - at(counts, low);
    if (count > 0) out[k] = (at(sums, high) - at(sums, low)) / Math.max(count, 1);
  }
  return out;
}

function asymmetry(values: Float64Array, w: number): Float64Array {
  return subtract(leadLag(values, 1, w), leadLag(values, -w, -1));
}

function combine(a: Float64Array, b: Float64Array, fn: (x: number, y: number) => number): Float64Array {
  return a.map((x, k) => fn(x, at(b, k)));
}

function columnsOf(names: readonly string[], rows: readonly Float64Array[]): Columns {
  const out: Columns = new Map();
  names.forEach((name, i) => out.set(name, Float64Array.from(rows, (row) => row[i] ?? Number.NaN)));
  return out;
}

function motionInputs(series: EpochSeries, seconds: EpochSeconds, base: Columns, out: Columns): void {
  if (!series.motion.some(Number.isFinite)) return;
  const middle = Math.max(seriesMedian(series.motion), MOTION_FLOOR_G);
  const level = (v: number): number => Math.log(Math.max(v, 0) / middle + LOG_OFFSET);
  const peak = mapSeries(perEpoch(seconds.motion, (s) => at(s, s.length - 1)), level);
  const active = perEpoch(seconds.motion, (s) => s.filter((v) => v > ACTIVE_RATIO * middle).length / s.length);
  out.set('m_peak', peak);
  out.set('m_secs', active);
  out.set('m_peak_3m', windowMax(peak, 3, false));
  out.set('m_burst_5m', windowMean(active, 5, false));
  const m0 = base.get('m_0') ?? mapSeries(series.motion, level);
  const median0 = mapSeries(perEpoch(seconds.motion, sortedMedian), level);
  out.set('m_med_0', median0);
  out.set('m_p90_0', mapSeries(perEpoch(seconds.motion, percentile90), level));
  out.set('m_0_rank', ranks(m0));
  out.set('m_5m_rank', ranks(windowMean(m0, 5, false)));
  out.set('m_asym_5m', asymmetry(m0, 5));
  out.set('m_med_5m', windowMean(median0, 5, false));
}

function heartRateInputs(series: EpochSeries, seconds: EpochSeconds, out: Columns): void {
  const { hr } = series;
  if (!hr.some(Number.isFinite)) return;
  const delta = subtract(hr, windowMedian(hr, BASE_W, false));
  const scale = Math.max(MAD_SCALE * seriesMedian(mapSeries(delta, Math.abs)), HR_SCALE_FLOOR);
  const middle = seriesMedian(hr);
  const nightScale = Math.max(MAD_SCALE * seriesMedian(mapSeries(hr, (v) => Math.abs(v - middle))), HR_SCALE_FLOOR);
  const scaled = (values: Float64Array): Float64Array => mapSeries(values, (v) => v / scale);
  const hr2m = windowMean(hr, 2, false);
  const top = perEpoch(seconds.hr, (s) => at(s, s.length - 1));
  const logSpread = mapSeries(series.spread, (v) => Math.log(v + LOG_OFFSET));
  out.set('hr_night_z', mapSeries(hr, (v) => (v - middle) / nightScale));
  out.set('hr_above_min_20m', scaled(subtract(hr2m, windowMin(hr, 20, false))));
  out.set('hr_above_min_60m', scaled(subtract(hr2m, windowMin(hr, 60, false))));
  out.set('hr_surge_0', scaled(subtract(hr, windowMean(hr, 10, false))));
  out.set('hr_asym_5m', scaled(asymmetry(delta, 5)));
  out.set('hr_asym_15m', scaled(asymmetry(delta, 15)));
  const extremes = combine(windowMax(hr, 5, false), windowMin(hr, 5, false), (a, b) => a + b);
  out.set('hr_skew_5m', scaled(combine(extremes, hr2m, (e, m) => e - 2 * m)));
  out.set('hr_peak_rank', ranks(subtract(top, hr)));
  out.set('spread_rank', ranks(logSpread));
  const sd = (w: number): Float64Array => mapSeries(windowSd(hr, w, false), (v) => Math.log(v + LOG_OFFSET));
  const sd2m = sd(2);
  const sd5m = sd(5);
  const sd5mMiddle = seriesMedian(sd5m);
  out.set('sd_5m_asym', asymmetry(sd5m, 6));
  out.set('sd_ratio_2_20', subtract(sd2m, sd(20)));
  out.set('spread_5m_rank', ranks(windowMean(logSpread, 5, false)));
  out.set('sd_5m_floor_10m', mapSeries(windowMin(sd5m, 10, false), (v) => v - sd5mMiddle));
}

function beatInputs(base: Columns, out: Columns): void {
  const hf = base.get('hf_2m');
  if (hf === undefined || !hf.some(Number.isFinite)) return;
  const lfhf = base.get('lfhf_2m') ?? nanSeries(hf.length);
  const rmssd = base.get('rmssd_2m') ?? nanSeries(hf.length);
  out.set('hf_asym_5m', asymmetry(hf, 5));
  out.set('lfhf_asym_5m', asymmetry(lfhf, 5));
  out.set('rmssd_above_min_30m', subtract(rmssd, windowMin(rmssd, 30, false)));
  out.set('breath_sd_5m_rank', ranks(base.get('breath_sd_5m') ?? nanSeries(hf.length)));
}

function contextInputs(
  signals: readonly string[],
  bands: readonly Band[],
  column: (name: string) => Float64Array | undefined,
  epochs: number,
  out: Columns,
): void {
  for (const signal of signals) {
    const values = column(signal) ?? nanSeries(epochs);
    for (const [a, b] of bands) out.set(`${signal}_${a}_${b}`, leadLag(values, a, b));
  }
}

function nightFeatures(rows: readonly Sample[], series: EpochSeries, onset: number): Float64Array[] {
  const epochs = series.hr.length;
  const standard = STAGE_MODEL.night.features;
  const base = columnsOf(standard, stageFeatures(rows, series, onset, standard, false).rows);
  const seconds = epochSeconds(rows, onset, epochs);
  const added: Columns = new Map();
  motionInputs(series, seconds, base, added);
  heartRateInputs(series, seconds, added);
  added.set(
    'hours_left',
    Float64Array.from({ length: epochs }, (_, k) => Math.min(((epochs - 0.5 - k) * STAGE_EPOCH_S) / 3600, HOURS_CAP)),
  );
  const known = (name: string): Float64Array | undefined => added.get(name) ?? base.get(name);
  contextInputs(MODEL.context.signals, MODEL.context.bands, known, epochs, added);
  beatInputs(base, added);
  contextInputs(MODEL.context.beatSignals, MODEL.context.beatBands, known, epochs, added);
  const missing = nanSeries(epochs);
  const ordered = MODEL.first.features.map((name) => known(name) ?? missing);
  return Array.from({ length: epochs }, (_, k) => Float64Array.from(ordered, (column) => at(column, k)));
}

function standardise(row: Float64Array, model: Standardised, masks: readonly number[]): Float64Array {
  const count = row.length;
  const input = new Float64Array(count + masks.length);
  for (let f = 0; f < count; f++) {
    const x = at(row, f);
    const z = (x - (model.mean[f] ?? 0)) / (model.scale[f] ?? 1);
    input[f] = Number.isFinite(x) ? Math.min(Math.max(z, -MODEL.inputCap), MODEL.inputCap) : 0;
  }
  masks.forEach((m, i) => {
    input[count + i] = Number.isFinite(at(row, m)) ? 1 : 0;
  });
  return input;
}

function weighted(weights: readonly number[], input: Float64Array, bias: number): number {
  let sum = bias;
  const count = weights.length;
  for (let i = 0; i < count; i++) sum += (weights[i] ?? 0) * at(input, i);
  return sum * MODEL.weightUnit;
}

function averageLogSoftmax(nets: readonly Net[], input: Float64Array): number[] {
  const total = new Array<number>(CLASS_COUNT).fill(0);
  for (const net of nets) {
    const hidden = Float64Array.from(net.hidden, (row, h) => Math.max(weighted(row, input, net.hiddenBias[h] ?? 0), 0));
    const logits = net.output.map((row, c) => weighted(row, hidden, net.outputBias[c] ?? 0));
    const top = Math.max(...logits);
    let sum = 0;
    for (const v of logits) sum += Math.exp(v - top);
    const log = Math.log(sum);
    logits.forEach((v, c) => {
      total[c] = (total[c] ?? 0) + (v - top - log);
    });
  }
  return total.map((v) => v / nets.length);
}

function softmax(logP: readonly number[]): number[] {
  const top = Math.max(...logP);
  const e = logP.map((v) => Math.exp(v - top));
  let sum = 0;
  for (const v of e) sum += v;
  return e.map((v) => v / sum);
}

function classColumn(rows: readonly (readonly number[])[], c: number): Float64Array {
  return Float64Array.from(rows, (row) => row[c] ?? Number.NaN);
}

/** Inputs of the second network from the first network's log-probabilities. */
function secondFeatures(logP: readonly number[][], scored: readonly boolean[]): number[][] {
  const epochs = logP.length;
  const lp = logP.map((row, k) => (scored[k] === true ? row : row.map(() => Number.NaN)));
  const p = logP.map(softmax);
  const anyScored = scored.some((s) => s);
  const seen = p.filter((_, k) => !anyScored || scored[k] === true);
  const mean = new Array<number>(CLASS_COUNT).fill(0);
  const sd = new Array<number>(CLASS_COUNT).fill(0);
  for (let c = 0; c < CLASS_COUNT; c++) {
    let sum = 0;
    for (const row of seen) sum += row[c] ?? 0;
    const m = sum / seen.length;
    let square = 0;
    for (const row of seen) square += ((row[c] ?? 0) - m) ** 2;
    mean[c] = m;
    sd[c] = Math.sqrt(square / seen.length);
  }
  const bands = MODEL.second.bands.map(([a, b]) => Array.from({ length: CLASS_COUNT }, (_, c) => leadLag(classColumn(lp, c), a, b)));
  return logP.map((_, k) => {
    const index = k + 0.5;
    return [
      ...(lp[k] ?? []),
      ...(scored[k] === true ? (p[k] ?? []) : new Array<number>(CLASS_COUNT).fill(Number.NaN)),
      ...bands.flatMap((band) => band.map((column) => at(column, k))),
      ...mean,
      ...sd,
      Math.min((index * STAGE_EPOCH_S) / 3600, HOURS_CAP),
      Math.min(((epochs - index) * STAGE_EPOCH_S) / 3600, HOURS_CAP),
      index / Math.max(epochs, 1),
    ];
  });
}

function emission(logP: readonly number[], scored: boolean): number[] {
  if (!scored) return new Array<number>(CLASS_COUNT).fill(1);
  const e = logP.map((v, c) => MODEL.temper * (v - (MODEL.priorPower[c] ?? 0) * Math.log(MODEL.prior[c] ?? 1)));
  const top = Math.max(...e);
  return e.map((v) => Math.exp(v - top));
}

function trace(rows: readonly Sample[], series: EpochSeries, onset: number): StageTraceV3 {
  const features = nightFeatures(rows, series, onset);
  const scored = Array.from({ length: features.length }, (_, k) => Number.isFinite(at(series.hr, k)) && Number.isFinite(at(series.motion, k)));
  const masks = [MODEL.first.motionFrom, MODEL.first.beatsFrom];
  const firstLogP = features.map((row) => averageLogSoftmax(MODEL.first.nets, standardise(row, MODEL.first, masks)));
  const second = secondFeatures(firstLogP, scored);
  const logP = second.map((row) => averageLogSoftmax(MODEL.second.nets, standardise(Float64Array.from(row), MODEL.second, [])));
  const posterior = forwardBackward(
    logP.map((row, k) => emission(row, scored[k] === true)),
    MODEL,
  );
  return { features: features.map((row) => [...row]), scored, firstLogP, secondFeatures: second, posterior };
}

/** The inputs, both networks' outputs and the smoothed probabilities behind the stages, for the parity tests. */
export function stageTraceV3(samples: readonly Sample[], onset: number, epochs: number): StageTraceV3 | null {
  const rows = sortedUnique(samples);
  const series = epochSeries(rows, onset, epochs);
  return hasSignal(series) ? trace(rows, series, onset) : null;
}

function nightPosterior(rows: readonly Sample[], series: EpochSeries, onset: number): NightPosterior {
  const { scored, posterior } = trace(rows, series, onset);
  return { scored, posterior };
}

export function classifyStagesV3(samples: readonly Sample[], spans: readonly StageSpan[]): Outcome<StagedNight> {
  return stageNight(samples, spans, { algo: CANDIDATE_ALGO.stages, wakeShare: MODEL.wakeShare, posterior: nightPosterior });
}

export const STAGE_V3_VALIDATION = STAGE_MODEL_V3.validation;

export interface StageValidation {
  subjects: number;
  accuracy: number;
  kappa: number;
}

export function stageValidationOf(algo: string | null | undefined): StageValidation {
  if (algo === CANDIDATE_ALGO.stages) {
    const { nights, accuracy, kappa } = STAGE_V3_VALIDATION.lab;
    return { subjects: nights, accuracy, kappa };
  }
  const { subjects, accuracy, kappa } = STAGE_MODEL.validation;
  return { subjects, accuracy, kappa };
}
