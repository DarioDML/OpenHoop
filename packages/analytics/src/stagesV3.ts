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

function percentile90(sorted: Float64Array): number {
  const pos = (sorted.length - 1) * PERCENTILE_90;
  const low = Math.floor(pos);
  const high = Math.min(low + 1, sorted.length - 1);
  return at(sorted, low) + (at(sorted, high) - at(sorted, low)) * (pos - low);
}

interface LeadLagPrefix {
  readonly n: number;
  readonly sums: Float64Array;
  readonly counts: Float64Array;
}

function leadLagPrefix(values: Float64Array): LeadLagPrefix {
  const n = values.length;
  const sums = new Float64Array(n + 1);
  const counts = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) {
    const v = values[k] as number;
    const ok = Number.isFinite(v);
    sums[k + 1] = (sums[k] as number) + (ok ? v : 0);
    counts[k + 1] = (counts[k] as number) + (ok ? 1 : 0);
  }
  return { n, sums, counts };
}

function leadLagFromPrefix(prefix: LeadLagPrefix, a: number, b: number): Float64Array {
  const { n, sums, counts } = prefix;
  const out = nanSeries(n);
  for (let k = 0; k < n; k++) {
    let low = k + a;
    if (low < 0) low = 0;
    else if (low > n) low = n;
    let high = k + b + 1;
    if (high < 0) high = 0;
    else if (high > n) high = n;
    if (high < low) high = low;
    const count = (counts[high] as number) - (counts[low] as number);
    if (count > 0) out[k] = ((sums[high] as number) - (sums[low] as number)) / count;
  }
  return out;
}

function asymmetry(values: Float64Array, w: number): Float64Array {
  const prefix = leadLagPrefix(values);
  return subtract(leadLagFromPrefix(prefix, 1, w), leadLagFromPrefix(prefix, -w, -1));
}

function combine(a: Float64Array, b: Float64Array, fn: (x: number, y: number) => number): Float64Array {
  const n = a.length;
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) out[k] = fn(a[k] as number, at(b, k));
  return out;
}

function columnsOf(names: readonly string[], rows: readonly Float64Array[]): Columns {
  const out: Columns = new Map();
  const n = rows.length;
  for (let i = 0; i < names.length; i++) {
    const col = new Float64Array(n);
    for (let k = 0; k < n; k++) col[k] = (rows[k] as Float64Array)[i] ?? Number.NaN;
    out.set(names[i] as string, col);
  }
  return out;
}

function motionInputs(series: EpochSeries, seconds: EpochSeconds, base: Columns, out: Columns): void {
  if (!series.motion.some(Number.isFinite)) return;
  const middle = Math.max(seriesMedian(series.motion), MOTION_FLOOR_G);
  const activeLimit = ACTIVE_RATIO * middle;
  const epochs = seconds.motion.length;
  const peak = nanSeries(epochs);
  const active = nanSeries(epochs);
  const median0 = nanSeries(epochs);
  const p90 = nanSeries(epochs);
  const scratch = new Float64Array(STAGE_EPOCH_S);

  // Single sort per epoch computes peak, active share, median, and p90 without 4 redundant sorts.
  for (let k = 0; k < epochs; k++) {
    const vals = seconds.motion[k] as number[];
    const m = vals.length;
    if (m < STAGE_MIN_VALID_S) continue;
    const buf = m <= STAGE_EPOCH_S ? scratch.subarray(0, m) : new Float64Array(m);
    let actCount = 0;
    for (let i = 0; i < m; i++) {
      const v = vals[i] as number;
      buf[i] = v;
      if (v > activeLimit) actCount++;
    }
    buf.sort();
    const maxV = buf[m - 1] as number;
    peak[k] = Math.log((maxV > 0 ? maxV : 0) / middle + LOG_OFFSET);
    active[k] = actCount / m;
    const medV = sortedMedian(buf);
    median0[k] = Math.log((medV > 0 ? medV : 0) / middle + LOG_OFFSET);
    const p90V = percentile90(buf);
    p90[k] = Math.log((p90V > 0 ? p90V : 0) / middle + LOG_OFFSET);
  }

  out.set('m_peak', peak);
  out.set('m_secs', active);
  out.set('m_peak_3m', windowMax(peak, 3, false));
  out.set('m_burst_5m', windowMean(active, 5, false));
  const m0 = base.get('m_0') ?? mapSeries(series.motion, (v) => Math.log(Math.max(v, 0) / middle + LOG_OFFSET));
  out.set('m_med_0', median0);
  out.set('m_p90_0', p90);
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
  const epochs = seconds.hr.length;
  const top = nanSeries(epochs);
  for (let k = 0; k < epochs; k++) {
    const vals = seconds.hr[k] as number[];
    const m = vals.length;
    if (m < STAGE_MIN_VALID_S) continue;
    let hi = vals[0] as number;
    for (let i = 1; i < m; i++) {
      const v = vals[i] as number;
      if (v > hi) hi = v;
    }
    top[k] = hi;
  }
  const logSpread = mapSeries(series.spread, (v) => Math.log(v + LOG_OFFSET));
  out.set('hr_night_z', mapSeries(hr, (v) => (v - middle) / nightScale));
  out.set('hr_above_min_20m', scaled(subtract(hr2m, windowMin(hr, 20, false))));
  out.set('hr_above_min_60m', scaled(subtract(hr2m, windowMin(hr, 60, false))));
  out.set('hr_surge_0', scaled(subtract(hr, windowMean(hr, 10, false))));
  const deltaPrefix = leadLagPrefix(delta);
  out.set('hr_asym_5m', scaled(subtract(leadLagFromPrefix(deltaPrefix, 1, 5), leadLagFromPrefix(deltaPrefix, -5, -1))));
  out.set('hr_asym_15m', scaled(subtract(leadLagFromPrefix(deltaPrefix, 1, 15), leadLagFromPrefix(deltaPrefix, -15, -1))));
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
    const prefix = leadLagPrefix(values);
    for (const [a, b] of bands) out.set(`${signal}_${a}_${b}`, leadLagFromPrefix(prefix, a, b));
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
  const hoursLeft = new Float64Array(epochs);
  for (let k = 0; k < epochs; k++) hoursLeft[k] = Math.min(((epochs - 0.5 - k) * STAGE_EPOCH_S) / 3600, HOURS_CAP);
  added.set('hours_left', hoursLeft);
  const known = (name: string): Float64Array | undefined => added.get(name) ?? base.get(name);
  contextInputs(MODEL.context.signals, MODEL.context.bands, known, epochs, added);
  beatInputs(base, added);
  contextInputs(MODEL.context.beatSignals, MODEL.context.beatBands, known, epochs, added);
  const missing = nanSeries(epochs);
  const ordered = MODEL.first.features.map((name) => known(name) ?? missing);
  const fCount = ordered.length;
  const out = new Array<Float64Array>(epochs);
  for (let k = 0; k < epochs; k++) {
    const row = new Float64Array(fCount);
    for (let f = 0; f < fCount; f++) row[f] = (ordered[f] as Float64Array)[k] as number;
    out[k] = row;
  }
  return out;
}

interface CompiledNetV3 {
  readonly inLen: number;
  readonly hiddenLen: number;
  readonly hiddenW: Float64Array;
  readonly hiddenBias: Float64Array;
  readonly outputW: Float64Array;
  readonly outputBias: Float64Array;
}

interface CompiledStageV3 {
  readonly mean: Float64Array;
  readonly scale: Float64Array;
  readonly nets: readonly CompiledNetV3[];
  readonly maxHidden: number;
}

const v3Cache = new WeakMap<Standardised, CompiledStageV3>();

function compileStandardised(model: Standardised): CompiledStageV3 {
  const hit = v3Cache.get(model);
  if (hit !== undefined) return hit;
  let maxHidden = 0;
  const nets: CompiledNetV3[] = model.nets.map((net) => {
    const hiddenLen = net.hidden.length;
    if (hiddenLen > maxHidden) maxHidden = hiddenLen;
    const inLen = net.hidden[0]?.length ?? 0;
    const hiddenW = new Float64Array(hiddenLen * inLen);
    for (let h = 0; h < hiddenLen; h++) {
      const row = net.hidden[h];
      if (row === undefined) continue;
      const off = h * inLen;
      for (let i = 0; i < inLen; i++) hiddenW[off + i] = row[i] ?? 0;
    }
    const outputW = new Float64Array(CLASS_COUNT * hiddenLen);
    for (let c = 0; c < CLASS_COUNT; c++) {
      const row = net.output[c];
      if (row === undefined) continue;
      const off = c * hiddenLen;
      for (let h = 0; h < hiddenLen; h++) outputW[off + h] = row[h] ?? 0;
    }
    return {
      inLen,
      hiddenLen,
      hiddenW,
      hiddenBias: Float64Array.from(net.hiddenBias),
      outputW,
      outputBias: Float64Array.from(net.outputBias),
    };
  });
  const compiled: CompiledStageV3 = {
    mean: Float64Array.from(model.mean),
    scale: Float64Array.from(model.scale),
    nets,
    maxHidden,
  };
  v3Cache.set(model, compiled);
  return compiled;
}

function standardiseInto(row: Float64Array, compiled: CompiledStageV3, masks: readonly number[], out: Float64Array): void {
  const count = row.length;
  const mean = compiled.mean;
  const scale = compiled.scale;
  const cap = MODEL.inputCap;
  for (let f = 0; f < count; f++) {
    const x = row[f] as number;
    if (Number.isFinite(x)) {
      const z = (x - (mean[f] as number)) / (scale[f] as number);
      out[f] = z < -cap ? -cap : z > cap ? cap : z;
    } else {
      out[f] = 0;
    }
  }
  for (let i = 0; i < masks.length; i++) {
    out[count + i] = Number.isFinite(row[masks[i] as number] as number) ? 1 : 0;
  }
}

function averageLogSoftmaxCompiled(compiled: CompiledStageV3, input: Float64Array, hidden: Float64Array): number[] {
  let t0 = 0;
  let t1 = 0;
  let t2 = 0;
  let t3 = 0;
  const unit = MODEL.weightUnit;
  const nets = compiled.nets;
  const netCount = nets.length;
  for (let n = 0; n < netCount; n++) {
    const net = nets[n] as CompiledNetV3;
    const { inLen, hiddenLen, hiddenW, hiddenBias, outputW, outputBias } = net;
    const in2 = inLen + inLen;
    const in3 = in2 + inLen;
    let h = 0;
    for (; h + 3 < hiddenLen; h += 4) {
      let s0 = hiddenBias[h] as number;
      let s1 = hiddenBias[h + 1] as number;
      let s2 = hiddenBias[h + 2] as number;
      let s3 = hiddenBias[h + 3] as number;
      const base = h * inLen;
      for (let i = 0, w0 = base, w1 = base + inLen, w2 = base + in2, w3 = base + in3; i < inLen; i++, w0++, w1++, w2++, w3++) {
        const x = input[i] as number;
        s0 += (hiddenW[w0] as number) * x;
        s1 += (hiddenW[w1] as number) * x;
        s2 += (hiddenW[w2] as number) * x;
        s3 += (hiddenW[w3] as number) * x;
      }
      const v0 = s0 * unit;
      const v1 = s1 * unit;
      const v2 = s2 * unit;
      const v3 = s3 * unit;
      hidden[h] = v0 > 0 ? v0 : 0;
      hidden[h + 1] = v1 > 0 ? v1 : 0;
      hidden[h + 2] = v2 > 0 ? v2 : 0;
      hidden[h + 3] = v3 > 0 ? v3 : 0;
    }
    for (; h < hiddenLen; h++) {
      let s = hiddenBias[h] as number;
      const base = h * inLen;
      for (let i = 0; i < inLen; i++) s += (hiddenW[base + i] as number) * (input[i] as number);
      const v = s * unit;
      hidden[h] = v > 0 ? v : 0;
    }
    let l0 = outputBias[0] as number;
    let l1 = outputBias[1] as number;
    let l2 = outputBias[2] as number;
    let l3 = outputBias[3] as number;
    const o2 = hiddenLen + hiddenLen;
    const o3 = o2 + hiddenLen;
    for (let i = 0; i < hiddenLen; i++) {
      const x = hidden[i] as number;
      l0 += (outputW[i] as number) * x;
      l1 += (outputW[hiddenLen + i] as number) * x;
      l2 += (outputW[o2 + i] as number) * x;
      l3 += (outputW[o3 + i] as number) * x;
    }
    l0 *= unit;
    l1 *= unit;
    l2 *= unit;
    l3 *= unit;
    let top = l0 > l1 ? l0 : l1;
    if (l2 > top) top = l2;
    if (l3 > top) top = l3;
    const logSum = Math.log(Math.exp(l0 - top) + Math.exp(l1 - top) + Math.exp(l2 - top) + Math.exp(l3 - top));
    t0 += l0 - top - logSum;
    t1 += l1 - top - logSum;
    t2 += l2 - top - logSum;
    t3 += l3 - top - logSum;
  }
  return [t0 / netCount, t1 / netCount, t2 / netCount, t3 / netCount];
}

/** Inputs of the second network from the first network's log-probabilities. */
function secondFeaturesTyped(logP: readonly number[][], scored: readonly boolean[]): Float64Array[] {
  const epochs = logP.length;
  const lpCols: Float64Array[] = [new Float64Array(epochs), new Float64Array(epochs), new Float64Array(epochs), new Float64Array(epochs)];
  const pCols: Float64Array[] = [new Float64Array(epochs), new Float64Array(epochs), new Float64Array(epochs), new Float64Array(epochs)];
  let anyScored = false;
  for (let k = 0; k < epochs; k++) {
    if (scored[k] === true) anyScored = true;
    const row = logP[k] as number[];
    const r0 = row[0] as number;
    const r1 = row[1] as number;
    const r2 = row[2] as number;
    const r3 = row[3] as number;
    if (scored[k] === true) {
      (lpCols[0] as Float64Array)[k] = r0;
      (lpCols[1] as Float64Array)[k] = r1;
      (lpCols[2] as Float64Array)[k] = r2;
      (lpCols[3] as Float64Array)[k] = r3;
    } else {
      (lpCols[0] as Float64Array)[k] = Number.NaN;
      (lpCols[1] as Float64Array)[k] = Number.NaN;
      (lpCols[2] as Float64Array)[k] = Number.NaN;
      (lpCols[3] as Float64Array)[k] = Number.NaN;
    }
    let top = r0 > r1 ? r0 : r1;
    if (r2 > top) top = r2;
    if (r3 > top) top = r3;
    const e0 = Math.exp(r0 - top);
    const e1 = Math.exp(r1 - top);
    const e2 = Math.exp(r2 - top);
    const e3 = Math.exp(r3 - top);
    const s = e0 + e1 + e2 + e3;
    (pCols[0] as Float64Array)[k] = e0 / s;
    (pCols[1] as Float64Array)[k] = e1 / s;
    (pCols[2] as Float64Array)[k] = e2 / s;
    (pCols[3] as Float64Array)[k] = e3 / s;
  }

  let seenCount = 0;
  for (let k = 0; k < epochs; k++) if (!anyScored || scored[k] === true) seenCount++;
  const mean = new Float64Array(CLASS_COUNT);
  const sd = new Float64Array(CLASS_COUNT);
  for (let c = 0; c < CLASS_COUNT; c++) {
    const col = pCols[c] as Float64Array;
    let sum = 0;
    for (let k = 0; k < epochs; k++) if (!anyScored || scored[k] === true) sum += col[k] as number;
    const m = sum / seenCount;
    let square = 0;
    for (let k = 0; k < epochs; k++) {
      if (!anyScored || scored[k] === true) {
        const d = (col[k] as number) - m;
        square += d * d;
      }
    }
    mean[c] = m;
    sd[c] = Math.sqrt(square / seenCount);
  }

  // Build prefix sums ONCE per class (4 total instead of 40!)
  const prefixes: LeadLagPrefix[] = [
    leadLagPrefix(lpCols[0] as Float64Array),
    leadLagPrefix(lpCols[1] as Float64Array),
    leadLagPrefix(lpCols[2] as Float64Array),
    leadLagPrefix(lpCols[3] as Float64Array),
  ];
  const bandCols: Float64Array[] = [];
  for (const [a, b] of MODEL.second.bands) {
    for (let c = 0; c < CLASS_COUNT; c++) bandCols.push(leadLagFromPrefix(prefixes[c] as LeadLagPrefix, a, b));
  }

  const rowLen = CLASS_COUNT * 2 + bandCols.length + CLASS_COUNT * 2 + 3;
  const out = new Array<Float64Array>(epochs);
  const denom = Math.max(epochs, 1);
  for (let k = 0; k < epochs; k++) {
    const row = new Float64Array(rowLen);
    const ok = scored[k] === true;
    let pos = 0;
    for (let c = 0; c < CLASS_COUNT; c++) row[pos++] = (lpCols[c] as Float64Array)[k] as number;
    for (let c = 0; c < CLASS_COUNT; c++) row[pos++] = ok ? ((pCols[c] as Float64Array)[k] as number) : Number.NaN;
    for (let b = 0; b < bandCols.length; b++) row[pos++] = (bandCols[b] as Float64Array)[k] as number;
    for (let c = 0; c < CLASS_COUNT; c++) row[pos++] = mean[c] as number;
    for (let c = 0; c < CLASS_COUNT; c++) row[pos++] = sd[c] as number;
    const index = k + 0.5;
    row[pos++] = Math.min((index * STAGE_EPOCH_S) / 3600, HOURS_CAP);
    row[pos++] = Math.min(((epochs - index) * STAGE_EPOCH_S) / 3600, HOURS_CAP);
    row[pos] = index / denom;
    out[k] = row;
  }
  return out;
}

const V3_PRIOR_ADJUST: Float64Array = (() => {
  const arr = new Float64Array(CLASS_COUNT);
  for (let c = 0; c < CLASS_COUNT; c++) {
    arr[c] = (MODEL.priorPower[c] ?? 0) * Math.log(MODEL.prior[c] ?? 1);
  }
  return arr;
})();

function emission(logP: readonly number[], scored: boolean): number[] {
  if (!scored) return [1, 1, 1, 1];
  const temper = MODEL.temper;
  const e0 = temper * ((logP[0] as number) - (V3_PRIOR_ADJUST[0] as number));
  const e1 = temper * ((logP[1] as number) - (V3_PRIOR_ADJUST[1] as number));
  const e2 = temper * ((logP[2] as number) - (V3_PRIOR_ADJUST[2] as number));
  const e3 = temper * ((logP[3] as number) - (V3_PRIOR_ADJUST[3] as number));
  let top = e0 > e1 ? e0 : e1;
  if (e2 > top) top = e2;
  if (e3 > top) top = e3;
  return [Math.exp(e0 - top), Math.exp(e1 - top), Math.exp(e2 - top), Math.exp(e3 - top)];
}

function runV3(rows: readonly Sample[], series: EpochSeries, onset: number): {
  features: Float64Array[];
  scored: boolean[];
  firstLogP: number[][];
  secondTyped: Float64Array[];
  posterior: number[][];
} {
  const features = nightFeatures(rows, series, onset);
  const epochs = features.length;
  const scored = new Array<boolean>(epochs);
  for (let k = 0; k < epochs; k++) {
    scored[k] = Number.isFinite(series.hr[k] as number) && Number.isFinite(series.motion[k] as number);
  }
  const masks = [MODEL.first.motionFrom, MODEL.first.beatsFrom];
  const firstCompiled = compileStandardised(MODEL.first);
  const firstInput = new Float64Array(MODEL.first.features.length + masks.length);
  const firstHidden = new Float64Array(firstCompiled.maxHidden);
  const firstLogP = new Array<number[]>(epochs);
  for (let k = 0; k < epochs; k++) {
    standardiseInto(features[k] as Float64Array, firstCompiled, masks, firstInput);
    firstLogP[k] = averageLogSoftmaxCompiled(firstCompiled, firstInput, firstHidden);
  }
  const secondTyped = secondFeaturesTyped(firstLogP, scored);
  const secondCompiled = compileStandardised(MODEL.second);
  const secondInLen = secondTyped[0]?.length ?? 0;
  const secondInput = new Float64Array(secondInLen);
  const secondHidden = new Float64Array(secondCompiled.maxHidden);
  const em = new Array<number[]>(epochs);
  for (let k = 0; k < epochs; k++) {
    standardiseInto(secondTyped[k] as Float64Array, secondCompiled, [], secondInput);
    const lp = averageLogSoftmaxCompiled(secondCompiled, secondInput, secondHidden);
    em[k] = emission(lp, scored[k] === true);
  }
  const posterior = forwardBackward(em, MODEL);
  return { features, scored, firstLogP, secondTyped, posterior };
}

/** The inputs, both networks' outputs and the smoothed probabilities behind the stages, for the parity tests. */
export function stageTraceV3(samples: readonly Sample[], onset: number, epochs: number): StageTraceV3 | null {
  const rows = sortedUnique(samples);
  const series = epochSeries(rows, onset, epochs);
  if (!hasSignal(series)) return null;
  const { features, scored, firstLogP, secondTyped, posterior } = runV3(rows, series, onset);
  return {
    features: features.map((row) => [...row]),
    scored,
    firstLogP,
    secondFeatures: secondTyped.map((row) => [...row]),
    posterior,
  };
}

function nightPosterior(rows: readonly Sample[], series: EpochSeries, onset: number): NightPosterior {
  const { scored, posterior } = runV3(rows, series, onset);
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
