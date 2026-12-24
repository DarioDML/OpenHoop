import { itemAt, noItem } from './guards';
import { isValidHr, lowerBound } from './series';
import { beatFeatures, beatList, beatMeasures } from './stageBeats';
import { mapSeries, nanSeries, ranks, seriesMedian, subtract, windowMax, windowMean, windowMedian, windowMin, windowSd } from './stageWindows';
import type { Sample } from './types';

export const STAGE_EPOCH_S = 30;
export const STAGE_MIN_VALID_S = 10;

const HR_SCALE_FLOOR = 1;
const MOTION_FLOOR_G = 1e-4;
const LOG_OFFSET = 0.1;
const ACTIVE_RATIO = 2;
const STILL_RATIO = 6;
const QUIET_CAP = 120;
const HOURS_CAP = 8;
const HOURS_START_CAP = 1.5;
const MAD_SCALE = 1.4826;
const BASE_W = 120;

export interface EpochSeries {
  hr: Float64Array;
  spread: Float64Array;
  motion: Float64Array;
}

export interface StageFeatures {
  /** One row per epoch in the order of `names`, NaN where a value is missing. */
  rows: Float64Array[];
  /** Epochs with heart rate and motion; the others get no stage. */
  scored: boolean[];
}

export function epochSeries(rows: readonly Sample[], start: number, epochs: number): EpochSeries {
  const hrSum = new Float64Array(epochs);
  const hrSquare = new Float64Array(epochs);
  const hrN = new Int32Array(epochs);
  const motSum = new Float64Array(epochs);
  const motN = new Int32Array(epochs);
  const end = start + epochs * STAGE_EPOCH_S;
  for (let i = lowerBound(rows, start); i < rows.length; i++) {
    const r = rows[i];
    if (r === undefined || r.t >= end) break;
    const k = Math.floor((r.t - start) / STAGE_EPOCH_S);
    const h = r.hr;
    if (isValidHr(h)) {
      const sum = hrSum[k];
      const square = hrSquare[k];
      const count = hrN[k];
      if (sum === undefined || square === undefined || count === undefined) throw noItem(k, epochs);
      hrSum[k] = sum + h;
      hrSquare[k] = square + h * h;
      hrN[k] = count + 1;
    }
    const m = r.motionG;
    if (m !== null && Number.isFinite(m) && m >= 0) {
      const sum = motSum[k];
      const count = motN[k];
      if (sum === undefined || count === undefined) throw noItem(k, epochs);
      motSum[k] = sum + m;
      motN[k] = count + 1;
    }
  }
  const hr = new Float64Array(epochs);
  const spread = new Float64Array(epochs);
  const motion = new Float64Array(epochs);
  for (let k = 0; k < epochs; k++) {
    const hn = hrN[k];
    const sum = hrSum[k];
    const square = hrSquare[k];
    const mn = motN[k];
    const moved = motSum[k];
    if (hn === undefined || sum === undefined || square === undefined || mn === undefined || moved === undefined) throw noItem(k, epochs);
    if (hn >= STAGE_MIN_VALID_S) {
      const m = sum / hn;
      hr[k] = m;
      const v = square / hn - m * m;
      spread[k] = Math.sqrt(v > 0 ? v : 0);
    } else {
      hr[k] = Number.NaN;
      spread[k] = Number.NaN;
    }
    motion[k] = mn >= STAGE_MIN_VALID_S ? moved / mn : Number.NaN;
  }
  return { hr, spread, motion };
}

export function hasSignal(series: EpochSeries): boolean {
  return series.hr.some(Number.isFinite) && series.motion.some(Number.isFinite);
}

function since(values: Float64Array, limit: number, backwards: boolean): Float64Array {
  const count = values.length;
  const out = new Float64Array(count);
  let run = 0;
  for (let i = 0; i < count; i++) {
    const k = backwards ? count - 1 - i : i;
    run = (values[k] ?? Number.NaN) > limit ? 0 : Math.min(run + 1, QUIET_CAP);
    out[k] = Math.log(1 + run);
  }
  return out;
}

function heartRateFeatures(series: EpochSeries, live: boolean, out: Map<string, Float64Array>): void {
  const { hr } = series;
  const base = windowMedian(hr, BASE_W, live);
  const delta = subtract(hr, base);
  const scale = Math.max(MAD_SCALE * seriesMedian(mapSeries(delta, Math.abs)), HR_SCALE_FLOOR);
  const scaled = (values: Float64Array): Float64Array => mapSeries(values, (v) => v / scale);
  out.set('hr_2m', scaled(windowMean(delta, 2, live)));
  out.set('hr_10m', scaled(windowMean(delta, 10, live)));
  out.set('hr_min_5m', scaled(subtract(windowMin(hr, 5, live), base)));
  out.set('hr_max_5m', scaled(subtract(windowMax(hr, 5, live), base)));
  const centredAndRanked = (name: string, values: Float64Array): void => {
    const logs = mapSeries(values, (v) => Math.log(v + LOG_OFFSET));
    const middle = seriesMedian(logs);
    out.set(name, mapSeries(logs, (v) => v - middle));
    out.set(`${name}_rank`, ranks(logs));
  };
  for (const w of [2, 5, 10, 20]) centredAndRanked(`sd_${w}m`, windowSd(hr, w, live));
  const step = hr.map((v, k) => (k === 0 ? Number.NaN : Math.abs(v - (hr[k - 1] ?? Number.NaN))));
  for (const w of [5, 10]) centredAndRanked(`step_${w}m`, windowMean(step, w, live));
  const logSpread = mapSeries(series.spread, (v) => Math.log(v + LOG_OFFSET));
  const spreadMiddle = seriesMedian(logSpread);
  const spread = mapSeries(logSpread, (v) => v - spreadMiddle);
  out.set('spread', spread);
  out.set('spread_5m', windowMean(spread, 5, live));
  out.set('spread_15m', windowMean(spread, 15, live));
  out.set('level_rank', ranks(windowMean(hr, 5, live)));
}

function motionFeatures(motion: Float64Array, live: boolean, out: Map<string, Float64Array>): void {
  const middle = Math.max(seriesMedian(motion), MOTION_FLOOR_G);
  const level = mapSeries(motion, (v) => Math.log(v / middle + LOG_OFFSET));
  const active = mapSeries(motion, (v) => (Number.isFinite(v) ? Number(v > ACTIVE_RATIO * middle) : Number.NaN));
  out.set('m_0', level);
  for (const w of [1, 2, 5, 10, 20, 60]) out.set(`m_${w}m`, windowMean(level, w, live));
  out.set('m_max_3m', windowMax(level, 3, live));
  out.set('m_max_10m', windowMax(level, 10, live));
  out.set('active_10m', windowMean(active, 10, live));
  out.set('active_30m', windowMean(active, 30, live));
  out.set('quiet_before', since(motion, ACTIVE_RATIO * middle, false));
  out.set('still_before', since(motion, STILL_RATIO * middle, false));
  if (live) return;
  out.set('quiet_after', since(motion, ACTIVE_RATIO * middle, true));
  out.set('still_after', since(motion, STILL_RATIO * middle, true));
}

function clockFeatures(epochs: number, live: boolean, out: Map<string, Float64Array>): void {
  const hours = nanSeries(epochs).map((_, k) => ((k + 0.5) * STAGE_EPOCH_S) / 3600);
  out.set('hours', mapSeries(hours, (h) => Math.min(h, HOURS_CAP)));
  out.set('hours_start', mapSeries(hours, (h) => Math.min(h, HOURS_START_CAP)));
  if (!live) out.set('fraction', hours.map((_, k) => (k + 0.5) / epochs));
}

export function stageFeatures(
  rows: readonly Sample[],
  series: EpochSeries,
  start: number,
  names: readonly string[],
  live: boolean,
): StageFeatures {
  const epochs = series.hr.length;
  const columns = new Map<string, Float64Array>();
  heartRateFeatures(series, live, columns);
  motionFeatures(series.motion, live, columns);
  clockFeatures(epochs, live, columns);
  const beats = beatFeatures(beatMeasures(beatList(rows, start, epochs), epochs, live), epochs);
  for (const [name, column] of beats ?? []) columns.set(name, column);
  const missing = nanSeries(epochs);
  const nFeat = names.length;
  const ordered = new Array<Float64Array>(nFeat);
  for (let j = 0; j < nFeat; j++) ordered[j] = columns.get(itemAt(names, j)) ?? missing;
  const out = new Array<Float64Array>(epochs);
  const scored = new Array<boolean>(epochs);
  const hr = series.hr;
  const motion = series.motion;
  for (let k = 0; k < epochs; k++) {
    out[k] = new Float64Array(nFeat);
    scored[k] = Number.isFinite(hr[k]) && Number.isFinite(motion[k]);
  }
  for (let j = 0; j < nFeat; j++) {
    const column = ordered[j];
    if (column === undefined) throw noItem(j, nFeat);
    for (let k = 0; k < epochs; k++) {
      const v = column[k];
      const row = out[k];
      if (v === undefined || row === undefined) throw noItem(k, epochs);
      row[j] = v;
    }
  }
  return { rows: out, scored };
}
