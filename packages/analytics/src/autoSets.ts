export const AUTO_SETS = {
  postureHz: 10,
  smoothS: 0.35,
  bridgeGapS: 3,
  scanMinRepS: 0.8,
  scanMaxRepS: 7,
  scanMinSwingG: 0.08,
  seedSimilarity: 0.6,
  seedSpacingS: 1,
  reachS: 60,
  brokenSimilarity: 0.2,
  brokenS: 8,
  tempoLow: 0.65,
  tempoHigh: 1.5,
  minTempoS: 0.6,
  repPoints: 16,
  chainStep: 2,
  repSimilarity: 0.5,
  repSimilarityFloor: 0.3,
  swingRatio: 2,
  pauseCostPerS: 0.15,
  refinements: 3,
  edgeSimilarity: 0.6,
  otherHoldGain: 0.3,
  minReps: 3,
  minRepS: 1.4,
  fastRepS: 1.6,
  fastSetSimilarity: 0.88,
  setSimilarity: 0.78,
  shortSetReps: 4,
  shortSetSimilarity: 0.87,
  setSwingG: 0.12,
  halfRepSimilarity: 0.5,
  highSimilarity: 0.85,
  highReps: 4,
  closeSilenceS: 10,
  maxSetS: 180,
  doneMatchS: 30,
  doneAheadS: 10,
} as const;

const C = AUTO_SETS;

export interface AccelSecond {
  t: number;
  accel: readonly [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>];
}

export interface Span {
  start: number;
  end: number;
}

export interface RepCount {
  reps: number;
  confidence: 'high' | 'low';
  tutS: number;
  tempoS: number;
  intensityDrop: number | null;
}

export interface FoundSet extends Span {
  count: RepCount;
}

export interface SetScan {
  sets: FoundSet[];
  /** A set still going on at the end of the motion. */
  open: FoundSet | null;
}

export interface SetScanOptions {
  minReps?: number;
  /** Spans that already belong to a set: nothing is found in them. */
  taken?: readonly Span[];
  /** Closes a set that is still going on, as when the wearer says the set is done. */
  closeAt?: number;
  /** The time now, when the motion may have stopped before it. */
  now?: number;
}

/** Where gravity pulls on the band, smoothed over about half a second: the wrist's posture, without the jolts. */
interface Posture {
  start: number;
  n: number;
  xyz: Float64Array;
  /** Running sums of each axis and of the squares, so the mean and spread of any stretch cost nothing. */
  sum: Float64Array;
  power: Float64Array;
}

interface Rep {
  from: number;
  to: number;
  similarity: number;
}

function smooth(x: Float64Array, window: number): Float64Array {
  const half = Math.floor(window / 2);
  const out = new Float64Array(x.length);
  let sum = 0;
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < x.length; i++) {
    const top = Math.min(x.length, i + half + 1);
    const bottom = Math.max(0, i - half);
    while (hi < top) sum += x[hi++] ?? 0;
    while (lo < bottom) sum -= x[lo++] ?? 0;
    out[i] = sum / (hi - lo);
  }
  return out;
}

function runsOf(seconds: readonly AccelSecond[]): AccelSecond[][] {
  const runs: AccelSecond[][] = [];
  for (const s of [...seconds].sort((a, b) => a.t - b.t)) {
    if (s.accel[0].length === 0) continue;
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (run !== undefined && last !== undefined && s.t - last.t <= 1 + C.bridgeGapS) {
      if (s.t > last.t) run.push(s);
    } else {
      runs.push([s]);
    }
  }
  return runs;
}

function postureOf(run: readonly AccelSecond[]): Posture {
  const start = run[0]?.t ?? 0;
  const end = (run[run.length - 1]?.t ?? start) + 1;
  const fine = C.postureHz * 5;
  const nFine = Math.round((end - start) * fine);
  const n = Math.floor(nFine / 5);
  const xyz = new Float64Array(3 * n);
  for (const axis of [0, 1, 2] as const) {
    const sums = new Float64Array(nFine);
    const counts = new Float64Array(nFine);
    for (const s of run) {
      const values = s.accel[axis];
      const offset = (s.t - start) * fine;
      for (let i = 0; i < values.length; i++) {
        const v = values[i] ?? Number.NaN;
        const at = Math.min(nFine - 1, Math.floor(offset + (i * fine) / values.length));
        if (!Number.isFinite(v)) continue;
        sums[at] = (sums[at] ?? 0) + v;
        counts[at] = (counts[at] ?? 0) + 1;
      }
    }
    let known = -1;
    for (let i = 0; i < nFine; i++) {
      const count = counts[i] ?? 0;
      if (count === 0) continue;
      const value = (sums[i] ?? 0) / count;
      sums[i] = value;
      const before = known < 0 ? value : (sums[known] ?? value);
      for (let k = known + 1; k < i; k++) sums[k] = known < 0 ? value : before + ((value - before) * (k - known)) / (i - known);
      known = i;
    }
    for (let k = known + 1; k < nFine; k++) sums[k] = known < 0 ? 0 : (sums[known] ?? 0);
    const window = Math.round(C.smoothS * fine);
    const low = smooth(smooth(sums, window), window);
    for (let i = 0; i < n; i++) xyz[3 * i + axis] = low[5 * i] ?? 0;
  }
  const sum = new Float64Array(3 * (n + 1));
  const power = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    let square = 0;
    for (let k = 0; k < 3; k++) {
      const v = xyz[3 * i + k] ?? 0;
      sum[3 * (i + 1) + k] = (sum[3 * i + k] ?? 0) + v;
      square += v * v;
    }
    power[i + 1] = (power[i] ?? 0) + square;
  }
  return { start, n, xyz, sum, power };
}

interface Repetition {
  /** The best repeat length at each moment, in samples. */
  lag: Int32Array;
  similarity: Float64Array;
  at(index: number, lag: number): number;
}

/**
 * How well the stretch before each moment repeats right after it, for every repeat length a rep can have.
 * 1 is an exact repeat in the same posture, 0 is what two unrelated stretches give.
 */
function repetitionOf(p: Posture): Repetition {
  const { n, xyz, sum, power } = p;
  const minLag = Math.round(C.scanMinRepS * C.postureHz);
  const maxLag = Math.round(C.scanMaxRepS * C.postureHz);
  const lags = maxLag - minLag + 1;
  const table = new Float32Array(n * lags).fill(-1);
  const bestLag = new Int32Array(n);
  const best = new Float64Array(n).fill(-1);
  const difference = new Float64Array(n + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (2 * lag > n) break;
    const leastSpread = 2 * lag * C.scanMinSwingG * C.scanMinSwingG;
    let apart = 0;
    for (let i = 0; i + lag < n; i++) {
      const here = 3 * i;
      const there = here + 3 * lag;
      const x = (xyz[there] ?? 0) - (xyz[here] ?? 0);
      const y = (xyz[there + 1] ?? 0) - (xyz[here + 1] ?? 0);
      const z = (xyz[there + 2] ?? 0) - (xyz[here + 2] ?? 0);
      apart += x * x + y * y + z * z;
      difference[i + 1] = apart;
    }
    for (let t = lag; t + lag <= n; t++) {
      const until = 3 * (t + lag);
      const since = 3 * (t - lag);
      const x = (sum[until] ?? 0) - (sum[since] ?? 0);
      const y = (sum[until + 1] ?? 0) - (sum[since + 1] ?? 0);
      const z = (sum[until + 2] ?? 0) - (sum[since + 2] ?? 0);
      const spread = (power[t + lag] ?? 0) - (power[t - lag] ?? 0) - (x * x + y * y + z * z) / (2 * lag);
      if (spread <= leastSpread) continue;
      const similarity = 1 - ((difference[t] ?? 0) - (difference[t - lag] ?? 0)) / spread;
      table[t * lags + lag - minLag] = similarity;
      if (similarity > (best[t] ?? -1)) {
        best[t] = similarity;
        bestLag[t] = lag;
      }
    }
  }
  const at = (index: number, lag: number): number => (lag < minLag || lag > maxLag || index < 0 || index >= n ? -1 : (table[index * lags + lag - minLag] ?? -1));
  return { lag: bestLag, similarity: best, at };
}

const POINTS = C.repPoints;

function writeRep(p: Posture, from: number, to: number, out: Float64Array): void {
  const step = (to - from) / POINTS;
  for (let m = 0; m < POINTS; m++) {
    const u = Math.min(p.n - 1, Math.max(0, from + (m + 0.5) * step - 0.5));
    const i = Math.min(p.n - 2, Math.floor(u));
    const f = u - i;
    for (let k = 0; k < 3; k++) out[3 * m + k] = (p.xyz[3 * i + k] ?? 0) * (1 - f) + (p.xyz[3 * i + 3 + k] ?? 0) * f;
  }
}

interface Shape {
  points: Float64Array;
  mean: [number, number, number];
  spread: number;
}

/** Which of the three axes a value in a run of x, y, z triples belongs to. */
function axisOf(index: number): 0 | 1 | 2 {
  const axis = index % 3;
  return axis === 0 ? 0 : axis === 1 ? 1 : 2;
}

function shapeOf(points: Float64Array): Shape {
  const mean: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < points.length; i++) mean[axisOf(i)] += (points[i] ?? 0) / POINTS;
  let spread = 0;
  for (let i = 0; i < points.length; i++) spread += ((points[i] ?? 0) - mean[axisOf(i)]) ** 2;
  return { points, mean, spread };
}

function swingG(shape: Shape): number {
  return Math.sqrt(shape.spread / POINTS);
}

function averageRep(p: Posture, spans: readonly { from: number; to: number }[]): Shape {
  const total = new Float64Array(3 * POINTS);
  const one = new Float64Array(3 * POINTS);
  for (const span of spans) {
    writeRep(p, span.from, span.to, one);
    for (let i = 0; i < total.length; i++) total[i] = (total[i] ?? 0) + (one[i] ?? 0) / spans.length;
  }
  return shapeOf(total);
}

/** Where in a rep of `length` samples the points of a shape lie, as offsets into the three axes. */
function pointOffsets(length: number): Int32Array {
  const offsets = new Int32Array(POINTS);
  for (let m = 0; m < POINTS; m++) offsets[m] = 3 * Math.min(length - 1, Math.max(0, Math.round(((m + 0.5) * length) / POINTS - 0.5)));
  return offsets;
}

/** The chain of reps between `from` and `to` that fits `model` best. Reps may differ in tempo, and a pause costs a little. */
function bestChain(p: Posture, model: Shape, from: number, to: number, lag: number): Rep[] {
  const { xyz, sum, power } = p;
  const step = C.chainStep;
  const n = Math.floor((to - from) / step);
  const shortest = Math.max(2, Math.round((C.minTempoS * C.postureHz) / step), Math.round((lag * C.tempoLow) / step));
  const longest = Math.round((lag * C.tempoHigh) / step);
  const score = new Float64Array(n + 1);
  const previous = new Int32Array(n + 1).fill(-1);
  const similarity = new Float64Array(n + 1);
  const offsets: Int32Array[] = [];
  for (let length = 0; length <= longest; length++) offsets.push(pointOffsets(step * length));
  const [mx, my, mz] = model.mean;
  const centred = model.points.map((v, i) => v - (model.mean[axisOf(i)] ?? 0));
  const modelSwing = Math.sqrt(model.spread);
  const leastSpread = model.spread / C.swingRatio ** 2;
  const mostSpread = model.spread * C.swingRatio ** 2;
  const pause = (C.pauseCostPerS * step) / C.postureHz;
  let best = 0;
  let bestAt = 0;
  for (let j = 1; j <= n; j++) {
    let value = Math.max(0, (score[j - 1] ?? 0) - pause);
    let came = value > 0 ? j - 1 : -1;
    const end = from + step * j;
    const sx = sum[3 * end] ?? 0;
    const sy = sum[3 * end + 1] ?? 0;
    const sz = sum[3 * end + 2] ?? 0;
    const sp = power[end] ?? 0;
    for (let i = Math.max(0, j - longest); i <= j - shortest; i++) {
      const before = (score[i] ?? 0) - C.repSimilarity;
      if (before + 1 <= value) continue;
      const begin = from + step * i;
      const length = end - begin;
      const x = (sx - (sum[3 * begin] ?? 0)) / length;
      const y = (sy - (sum[3 * begin + 1] ?? 0)) / length;
      const z = (sz - (sum[3 * begin + 2] ?? 0)) / length;
      const spread = POINTS * ((sp - (power[begin] ?? 0)) / length - x * x - y * y - z * z);
      if (spread < leastSpread || spread > mostSpread) continue;
      const apart = POINTS * ((x - mx) * (x - mx) + (y - my) * (y - my) + (z - mz) * (z - mz));
      const total = spread + model.spread + apart / 2;
      const swings = Math.sqrt(spread) * modelSwing;
      const atMost = 1 - (spread + model.spread + apart - 2 * swings) / total;
      if (atMost <= C.repSimilarityFloor || before + atMost <= value) continue;
      const points = offsets[j - i];
      if (points === undefined) continue;
      let shared = 0;
      for (let m = 0; m < POINTS; m++) {
        const at = 3 * begin + (points[m] ?? 0);
        shared += (xyz[at] ?? 0) * (centred[3 * m] ?? 0) + (xyz[at + 1] ?? 0) * (centred[3 * m + 1] ?? 0) + (xyz[at + 2] ?? 0) * (centred[3 * m + 2] ?? 0);
      }
      const fit = 1 - (spread + model.spread + apart - 2 * Math.min(shared, swings)) / total;
      if (fit <= C.repSimilarityFloor || before + fit <= value) continue;
      value = before + fit;
      came = i;
      similarity[j] = fit;
    }
    score[j] = value;
    previous[j] = came;
    if (value > best) {
      best = value;
      bestAt = j;
    }
  }
  const reps: Rep[] = [];
  for (let j = bestAt; j > 0 && (score[j] ?? 0) > 0; ) {
    const i = previous[j] ?? -1;
    if (i < 0) break;
    if (j - i > 1) reps.push({ from: from + step * i, to: from + step * j, similarity: similarity[j] ?? 0 });
    j = i;
  }
  return reps.reverse();
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
}

function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
}

/** Moves the rep boundary to where the wrist is stillest: a rep starts and ends at a hold. */
function holdNear(speed: Float64Array, at: number, lag: number, n: number): number {
  let best = at;
  let least = Number.POSITIVE_INFINITY;
  for (let k = Math.max(lag, at - Math.floor(lag / 2)); k < Math.min(n - lag, at - Math.floor(lag / 2) + lag); k++) {
    const movement = (speed[k] ?? 0) + (speed[k + lag] ?? 0) + (speed[k - lag] ?? 0);
    if (movement < least) {
      least = movement;
      best = k;
    }
  }
  return best;
}

function speedOf(p: Posture): Float64Array {
  const speed = new Float64Array(p.n);
  for (let i = 1; i < p.n; i++) {
    let d = 0;
    for (let k = 0; k < 3; k++) d += ((p.xyz[3 * i + k] ?? 0) - (p.xyz[3 * i - 3 + k] ?? 0)) ** 2;
    speed[i] = Math.sqrt(d);
  }
  return smooth(speed, 5);
}

/** Walking read as slow reps: each "rep" holds two or three strides, so it already repeats at a fraction of its length. */
function repeatsWithinRep(repetition: Repetition, from: number, to: number, lag: number): boolean {
  const shortest = C.scanMinRepS * C.postureHz;
  for (let part = 2; lag / part >= shortest; part++) {
    for (const inner of new Set([Math.floor(lag / part), Math.ceil(lag / part)])) {
      const values: number[] = [];
      const margin = Math.min(Math.floor(lag / 2), Math.floor((to - from) / 2));
      for (let i = from + margin; i <= to - margin; i++) values.push(repetition.at(i, inner));
      if (values.length > 0 && mean(values) >= C.halfRepSimilarity) return true;
    }
  }
  return false;
}

function withoutLooseEnds(reps: readonly Rep[]): Rep[] {
  const kept = [...reps];
  while (kept.length > C.minReps && (kept[0]?.similarity ?? 1) < C.edgeSimilarity) kept.shift();
  while (kept.length > C.minReps && (kept[kept.length - 1]?.similarity ?? 1) < C.edgeSimilarity) kept.pop();
  return kept;
}

/** Learns the rep shape from the two reps around `at`, then from every rep it finds with it. */
function chainAround(p: Posture, at: number, from: number, to: number, seedLag: number): { reps: Rep[]; model: Shape } {
  let lag = seedLag;
  let model = averageRep(p, [{ from: at - lag, to: at }, { from: at, to: at + lag }]);
  let reps: Rep[] = [];
  for (let pass = 0; pass < C.refinements; pass++) {
    reps = bestChain(p, model, from, to, lag);
    if (reps.length < 2) break;
    model = averageRep(p, reps);
    lag = median(reps.map((r) => r.to - r.from));
  }
  return { reps: withoutLooseEnds(reps), model };
}

function worthOf(reps: readonly Rep[]): number {
  return reps.reduce((sum, rep) => sum + rep.similarity - C.repSimilarity, 0);
}

function intensityDropOf(speed: Float64Array, reps: readonly Rep[]): number | null {
  const effort = reps.map((r) => mean([...speed.subarray(r.from, r.to)]));
  if (effort.length < 4) return null;
  const first = mean(effort.slice(0, 2));
  return first > 0 ? 1 - mean(effort.slice(-2)) / first : null;
}

/** How far from `seed` a set could still go on: up to the next set, or to a stretch where nothing repeats. */
function edgeOf(repetition: Repetition, used: Uint8Array, seed: number, direction: 1 | -1, n: number): number {
  let broken = 0;
  let at = seed;
  for (let k = 0; k < C.reachS * C.postureHz; k++) {
    const next = at + direction;
    if (next < 0 || next >= n || used[next] === 1) break;
    at = next;
    broken = (repetition.similarity[at] ?? -1) < C.brokenSimilarity ? broken + 1 : 0;
    if (broken >= C.brokenS * C.postureHz) break;
  }
  return at;
}

function setsIn(p: Posture, minReps: number, taken: readonly Span[]): FoundSet[] {
  if (p.n < 2 * C.scanMinRepS * C.postureHz) return [];
  const timeOf = (i: number): number => p.start + i / C.postureHz;
  const indexOf = (t: number): number => Math.min(p.n, Math.max(0, Math.round((t - p.start) * C.postureHz)));
  const used = new Uint8Array(p.n + 1);
  for (const span of taken) used.fill(1, indexOf(span.start), indexOf(span.end));
  const repetition = repetitionOf(p);
  const speed = speedOf(p);
  const spacing = Math.round(C.seedSpacingS * C.postureHz);
  const seeds: number[] = [];
  for (let i = 1; i < p.n - 1; i++) {
    const here = repetition.similarity[i] ?? -1;
    if (here < C.seedSimilarity) continue;
    let top = true;
    for (let k = Math.max(0, i - spacing); k <= Math.min(p.n - 1, i + spacing) && top; k++) top = (repetition.similarity[k] ?? -1) <= here;
    if (top) seeds.push(i);
  }
  seeds.sort((a, b) => (repetition.similarity[b] ?? 0) - (repetition.similarity[a] ?? 0));

  const found: FoundSet[] = [];
  for (const seed of seeds) {
    if (used[seed] === 1) continue;
    let lag = repetition.lag[seed] ?? 0;
    if (lag < C.minRepS * C.postureHz * C.tempoLow || repeatsWithinRep(repetition, seed, seed, lag)) continue;
    const hold = holdNear(speed, seed, lag, p.n);
    if (hold - lag < 0 || hold + lag > p.n) continue;
    const from = edgeOf(repetition, used, seed, -1, p.n);
    const to = edgeOf(repetition, used, seed, 1, p.n);
    // A wrist holds still at both ends of a rep. Counted from the wrong end, a set loses its first or last rep.
    const chains = [hold, hold + Math.round(lag / 2), hold - Math.round(lag / 2)].map((at) => chainAround(p, at, from, to, lag));
    const { reps, model } = chains.reduce((a, b) => (worthOf(b.reps) > worthOf(a.reps) + C.otherHoldGain ? b : a));
    lag = median(reps.map((r) => r.to - r.from));
    const first = reps[0];
    const last = reps[reps.length - 1];
    if (first === undefined || last === undefined || reps.length < 2) continue;
    used.fill(1, first.from, last.to);
    const similarity = mean(reps.map((r) => r.similarity));
    if (reps.length < minReps || similarity < (reps.length <= C.shortSetReps ? C.shortSetSimilarity : C.setSimilarity) || swingG(model) < C.setSwingG) continue;
    if (lag < C.minRepS * C.postureHz || (lag < C.fastRepS * C.postureHz && similarity < C.fastSetSimilarity)) continue;
    if (repeatsWithinRep(repetition, first.from, last.to, lag)) continue;
    const tutS = (last.to - first.from) / C.postureHz;
    found.push({
      start: timeOf(first.from),
      end: timeOf(last.to),
      count: {
        reps: reps.length,
        confidence: similarity >= C.highSimilarity && reps.length >= C.highReps ? 'high' : 'low',
        tutS,
        tempoS: tutS / reps.length,
        intensityDrop: intensityDropOf(speed, reps),
      },
    });
  }
  return found.sort((a, b) => a.start - b.start);
}

/**
 * Finds sets by what makes them sets: the same movement, from the same posture, several times in a row.
 * Movement alone says nothing, as resting, walking and changing plates move the wrist as much as lifting does.
 */
export function findSets(seconds: readonly AccelSecond[], options: SetScanOptions = {}): SetScan {
  const { minReps = C.minReps, taken = [], closeAt, now } = options;
  const runs = runsOf(closeAt === undefined ? seconds : seconds.filter((s) => s.t < closeAt));
  const sets = runs.flatMap((run) => setsIn(postureOf(run), minReps, taken));
  const lastRun = runs[runs.length - 1];
  const reached = now ?? (lastRun?.[lastRun.length - 1]?.t ?? 0) + 1;
  const last = sets[sets.length - 1];
  if (last === undefined || closeAt !== undefined || reached - last.end >= C.closeSilenceS || last.end - last.start >= C.maxSetS) return { sets, open: null };
  return { sets: sets.slice(0, -1), open: last };
}

const MATCH_BEFORE_DONE_S = 240;
const TWO_REP_REACH_S = 60;

export interface LoggedSet {
  doneAt: number;
  reps: number;
}

function pairByTime(logged: readonly LoggedSet[], found: readonly FoundSet[]): (FoundSet | null)[] {
  const worth = (set: LoggedSet, candidate: FoundSet): number => {
    const late = set.doneAt - candidate.end;
    const reps = candidate.count.reps;
    if (candidate.start > set.doneAt + C.doneAheadS || late > MATCH_BEFORE_DONE_S) return 0;
    if (reps < C.minReps && (set.reps > C.minReps || late > TWO_REP_REACH_S)) return 0;
    const delay = late >= 0 ? (0.5 * late) / MATCH_BEFORE_DONE_S : 0.5;
    return 2 - Math.abs(reps - set.reps) / Math.max(reps, set.reps) - delay;
  };
  const rows = logged.length;
  const columns = found.length;
  const best = Array.from({ length: rows + 1 }, () => new Float64Array(columns + 1));
  const value = (i: number, j: number): number => best[i]?.[j] ?? 0;
  const paired = (i: number, j: number): number => {
    const set = logged[i];
    const candidate = found[j];
    return set === undefined || candidate === undefined ? 0 : worth(set, candidate);
  };
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      const pair = paired(i, j);
      const row = best[i];
      if (row !== undefined) row[j] = Math.max(value(i + 1, j), value(i, j + 1), pair > 0 ? pair + value(i + 1, j + 1) : 0);
    }
  }
  const out = new Array<FoundSet | null>(rows).fill(null);
  for (let i = 0, j = 0; i < rows && j < columns; ) {
    const pair = paired(i, j);
    if (pair > 0 && value(i, j) === pair + value(i + 1, j + 1)) {
      out[i++] = found[j++] ?? null;
    } else if (value(i, j) === value(i, j + 1)) {
      j++;
    } else {
      i++;
    }
  }
  return out;
}

/**
 * Pairs sets the wearer logged with sets in the motion, in order. A set can be logged late, several at once, or just
 * before it starts. When most of them fit no set in time but the numbers agree, they were typed in after the workout.
 */
export function matchSets(logged: readonly LoggedSet[], found: readonly FoundSet[]): (FoundSet | null)[] {
  const pairs = pairByTime(logged, found);
  const missing = pairs.filter((p) => p === null).length;
  const full = found.filter((f) => f.count.reps >= C.minReps);
  return missing * 2 > logged.length && full.length === logged.length ? full : pairs;
}
