import type { BandState } from '@openhoop/protocol';

export interface SimSecond {
  heartRate: number;
  rrMs: number[];
  stepCounter: number;
  skinTempC: number;
  auxTempC: number;
  hrQuality: number;
  spo2Byte82: number;
  bandState: BandState;
  dynamicAccelG: number;
}

const TZ_S = 3600;
const DAY_S = 86400;
const BLOCK_S = 600;
const BLOCKS_PER_DAY = DAY_S / BLOCK_S;
const SPO2_PERIOD_S = 1200;
const SPO2_OFFSET_S = 337;
const SPO2_WINDOW_S = 30;
const SPO2_STATUS_CODES: readonly number[] = [16, 32, 128, 160];
const STEPS_PER_DAY = 9000;
const STEPS_SPREAD = 2000;
const UP_S = 600;
const DROPOUT_PERIOD_S = 1800;
const AUX_COOLER_C = 1.8;

const SALT = {
  onset: 1,
  wake: 2,
  workout: 3,
  workoutStart: 4,
  workoutLength: 5,
  workoutHr: 6,
  breath: 7,
  rsaAmp: 8,
  phase: 9,
  nightHr: 10,
  hrNoise: 11,
  hrJitter: 12,
  dayHrNoise: 13,
  moment: 14,
  momentKind: 15,
  dayState: 16,
  walk: 17,
  walkWeight: 18,
  dropoutOn: 19,
  dropoutStart: 20,
  dropoutLength: 21,
  beatCount: 22,
  beatNoise: 23,
  dayRr: 24,
  spo2Base: 25,
  spo2Jitter: 26,
  spo2Status: 27,
  spo2Code: 28,
  tempNoise: 29,
  tempDay: 30,
  stepBase: 31,
  accel: 32,
  workoutHrNoise: 33,
  hrQuality: 34,
} as const;

const UINT32_RANGE = 4294967296;

/** Stays signed: an engine without a JIT then keeps the number out of the heap. */
function mix(input: number): number {
  let h = input | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return h ^ (h >>> 16);
}

let mixedSeed = 0;
let mixedSeedState = mix(0x9e3779b9);

/** What all draws for the same seed and moment have in common. `draw` turns it into one number per salt. */
function drawsAt(seed: number, a: number): number {
  const whole = seed | 0;
  if (whole !== mixedSeed) {
    mixedSeed = whole;
    mixedSeedState = mix(whole ^ 0x9e3779b9);
  }
  return mix(mixedSeedState ^ Math.imul(a | 0, 0x85ebca6b));
}

function drawsWithin(at: number, b: number): number {
  return mix(at ^ Math.imul(b | 0, 0xc2b2ae35));
}

function draw(draws: number, salt: number): number {
  return (mix(draws ^ Math.imul(salt, 0x27d4eb2f)) >>> 0) / UINT32_RANGE;
}

function unit(seed: number, a: number, salt: number): number {
  return draw(drawsWithin(drawsAt(seed, a), 0), salt);
}

/** Keeps the last result, because seconds are nearly always asked for in order. */
function remembered<T>(make: (seed: number, index: number) => T): (seed: number, index: number) => T {
  let last: { seed: number; index: number; value: T } | null = null;
  return (seed, index) => {
    if (last !== null && last.index === index && last.seed === seed) return last.value;
    const value = make(seed, index);
    last = { seed, index, value };
    return value;
  };
}

function smoothNoise(salt: number, period: number): (seed: number, t: number) => number {
  const edges = remembered((seed, i) => {
    const from = unit(seed, i, salt);
    return { from, rise: unit(seed, i + 1, salt) - from };
  });
  return (seed, t) => {
    const x = t / period;
    const i = Math.floor(x);
    const f = x - i;
    const { from, rise } = edges(seed, i);
    return (from + rise * (f * f * (3 - 2 * f))) * 2 - 1;
  };
}

const nightHrNoise = smoothNoise(SALT.hrNoise, 45);
const dayHrNoise = smoothNoise(SALT.dayHrNoise, 60);
const workoutHrNoise = smoothNoise(SALT.workoutHrNoise, 20);
const tempNoise = smoothNoise(SALT.tempNoise, 120);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function localDay(t: number): number {
  return Math.floor((t + TZ_S) / DAY_S);
}

interface NightWindow {
  key: number;
  onset: number;
  wake: number;
}

function nightWindow(seed: number, d: number): NightWindow {
  const onsetLocal = d * DAY_S + 23 * 3600 + 15 * 60 + Math.round((unit(seed, d, SALT.onset) - 0.5) * 80 * 60);
  const wakeLocal = (d + 1) * DAY_S + 7 * 3600 + Math.round((unit(seed, d, SALT.wake) - 0.5) * 60 * 60);
  return { key: d, onset: onsetLocal - TZ_S, wake: wakeLocal - TZ_S };
}

interface Workout {
  start: number;
  end: number;
  hr: number;
}

function workoutFor(seed: number, d: number): Workout | null {
  if (unit(seed, d, SALT.workout) >= 5 / 7) return null;
  const startLocal = d * DAY_S + 17 * 3600 + Math.floor(unit(seed, d, SALT.workoutStart) * 2 * 3600);
  const minutes = 30 + Math.floor(unit(seed, d, SALT.workoutLength) * 31);
  const start = startLocal - TZ_S;
  return { start, end: start + minutes * 60, hr: 130 + Math.floor(unit(seed, d, SALT.workoutHr) * 36) };
}

function isWalkingBlock(seed: number, d: number, block: number): boolean {
  const startS = block * BLOCK_S;
  if (startS < 8 * 3600 || startS >= 22 * 3600) return false;
  return unit(seed, d * BLOCKS_PER_DAY + block, SALT.walk) < 0.28;
}

function blockWeight(seed: number, d: number, block: number, workout: Workout | null): number {
  const mid = d * DAY_S - TZ_S + block * BLOCK_S + BLOCK_S / 2;
  if (workout !== null && mid >= workout.start && mid < workout.end) return 4;
  if (!isWalkingBlock(seed, d, block)) return 0;
  return 0.6 + unit(seed, d * BLOCKS_PER_DAY + block, SALT.walkWeight);
}

const stepCache = new Map<number, { day: number; prefix: Float64Array }>();

/** How much of the day's steps are taken before each block, in weights that `stepCounterAt` scales to the day's total. */
function stepWeights(seed: number, d: number): Float64Array {
  const cached = stepCache.get(seed);
  if (cached !== undefined && cached.day === d) return cached.prefix;
  const workout = workoutFor(seed, d);
  const prefix = new Float64Array(BLOCKS_PER_DAY + 1);
  for (let b = 0; b < BLOCKS_PER_DAY; b++) prefix[b + 1] = (prefix[b] ?? 0) + blockWeight(seed, d, b, workout);
  stepCache.set(seed, { day: d, prefix });
  return prefix;
}

const factsOf = remembered((seed, d) => ({
  lastNight: nightWindow(seed, d - 1),
  tonight: nightWindow(seed, d),
  workout: workoutFor(seed, d),
  stepWeights: stepWeights(seed, d),
  stepsFrom: midnightSteps(seed, d),
  stepsTo: midnightSteps(seed, d + 1),
}));

interface BeatPattern {
  amplitude: number;
  breathHz: number;
  phase: number;
  noiseMs: number;
}

const DAY_BEATS: BeatPattern = { amplitude: 8, breathHz: 0.25, phase: 0, noiseMs: 25 };

const nightFactsOf = remembered((seed, key) => {
  const beats: BeatPattern = {
    amplitude: 38 + 20 * unit(seed, key, SALT.rsaAmp),
    breathHz: (14 + (unit(seed, key, SALT.breath) - 0.5)) / 60,
    phase: unit(seed, key, SALT.phase) * 2 * Math.PI,
    noiseMs: 18,
  };
  return { hrOffset: unit(seed, key, SALT.nightHr) * 2 - 1, beats };
});

const walkingInBlock = remembered((seed, dayBlock) => {
  const d = Math.floor(dayBlock / BLOCKS_PER_DAY);
  return isWalkingBlock(seed, d, dayBlock - d * BLOCKS_PER_DAY);
});

const stillInMinute = remembered((seed, minute) => unit(seed, minute, SALT.dayState) < 0.6);

const beatsInHalfMinute = remembered((seed, halfMinute) => unit(seed, halfMinute, SALT.dayRr) < 0.1);

/** What stays the same for 20 seconds: whether a sleeper stirs, and how clear the heart-rate signal is. */
const momentOf = remembered((seed, i): { stir: BandState | null; clear: number } => ({
  stir: unit(seed, i, SALT.moment) < 0.015 ? (unit(seed, i, SALT.momentKind) < 0.5 ? 'WAKE' : 'STILL') : null,
  clear: unit(seed, i, SALT.hrQuality),
}));

function midnightSteps(seed: number, d: number): number {
  return d * STEPS_PER_DAY + unit(seed, d, SALT.stepBase) * STEPS_SPREAD;
}

function stepCounterAt(prefix: Float64Array, localSec: number, from: number, to: number): number {
  const total = prefix[BLOCKS_PER_DAY] ?? 0;
  const block = Math.min(BLOCKS_PER_DAY - 1, Math.floor(localSec / BLOCK_S));
  const base = prefix[block] ?? 0;
  const next = prefix[block + 1] ?? base;
  const within = base + ((next - base) * (localSec - block * BLOCK_S)) / BLOCK_S;
  const fraction = total > 0 ? within / total : 0;
  return Math.floor(from + (to - from) * fraction) & 0xffff;
}

const dropoutsNear = remembered((seed, w) =>
  [w - 1, w].flatMap((k) => {
    if (unit(seed, k, SALT.dropoutOn) >= 0.35) return [];
    const start = k * DROPOUT_PERIOD_S + Math.floor(unit(seed, k, SALT.dropoutStart) * 1500);
    return [{ start, end: start + 120 + Math.floor(unit(seed, k, SALT.dropoutLength) * 480) }];
  }),
);

function inDropout(seed: number, t: number): boolean {
  const near = dropoutsNear(seed, Math.floor(t / DROPOUT_PERIOD_S));
  return near.length > 0 && near.some(({ start, end }) => t >= start && t < end);
}

function gauss(draws: number, salt: number): number {
  return (draw(draws, salt) + draw(draws, salt + 100) + draw(draws, salt + 200) - 1.5) * 2;
}

/** `at` is `drawsAt` this second and `draws` its first `drawsWithin`. */
function beatIntervals(at: number, draws: number, t: number, hr: number, pattern: BeatPattern): number[] {
  const x = hr / 60;
  const whole = Math.floor(x);
  const n = whole + (draw(draws, SALT.beatCount) < x - whole ? 1 : 0);
  const out: number[] = [];
  const base = 60000 / hr;
  for (let j = 0; j < n; j++) {
    const tb = t + (j + 0.5) / n;
    const rsa = pattern.amplitude * Math.sin(2 * Math.PI * pattern.breathHz * tb + pattern.phase);
    const noise = pattern.noiseMs * gauss(j === 0 ? draws : drawsWithin(at, j), SALT.beatNoise);
    out.push(Math.round(clamp(base + rsa + noise, 320, 1900)));
  }
  return out;
}

export function simulateSecond(seed: number, unixS: number): SimSecond {
  const t = Math.floor(unixS);
  const d = localDay(t);
  const localSec = t + TZ_S - d * DAY_S;
  const block = Math.floor(localSec / BLOCK_S);

  const facts = factsOf(seed, d);
  const { lastNight, tonight, workout } = facts;
  let night: NightWindow | null = null;
  let sinceWake = Number.POSITIVE_INFINITY;
  if (t >= lastNight.wake) sinceWake = t - lastNight.wake;
  else if (t >= lastNight.onset) night = lastNight;
  if (t >= tonight.onset && t < tonight.wake) night = tonight;

  const exercising = night === null && workout !== null && t >= workout.start && t < workout.end;
  const walking = night === null && !exercising && walkingInBlock(seed, d * BLOCKS_PER_DAY + block);
  const moment = momentOf(seed, Math.floor(t / 20));
  const at = drawsAt(seed, t);
  const draws = drawsWithin(at, 0);

  let bandState: BandState;
  if (night !== null) {
    bandState = moment.stir ?? 'SLEEP';
  } else if (sinceWake < UP_S) {
    bandState = 'UP';
  } else if (exercising || walking) {
    bandState = 'WAKE';
  } else {
    bandState = stillInMinute(seed, Math.floor(t / 60)) ? 'STILL' : 'WAKE';
  }

  let hr: number;
  if (night !== null) {
    const p = (t - night.onset) / (night.wake - night.onset);
    hr =
      57 -
      7 * Math.sin(Math.PI * p) +
      nightFactsOf(seed, night.key).hrOffset +
      1.2 * nightHrNoise(seed, t) +
      0.7 * (draw(draws, SALT.hrJitter) * 2 - 1);
    hr = clamp(hr, 46, 60);
  } else {
    hr =
      72 +
      7 * Math.sin((2 * Math.PI * (localSec - 9 * 3600)) / DAY_S) +
      4 * dayHrNoise(seed, t) +
      (draw(draws, SALT.hrJitter) * 2 - 1);
    if (walking) hr += 11;
    if (sinceWake < 1800) hr += 8 * (1 - sinceWake / 1800);
    hr = clamp(hr, 60, 95);
    if (workout !== null) {
      const ramp = clamp(Math.min(t - workout.start, workout.end - t) / 300, 0, 1);
      if (exercising || ramp > 0) {
        const target = workout.hr + 5 * workoutHrNoise(seed, t);
        hr = clamp(hr + (target - hr) * ramp, 60, 175);
      }
    }
  }
  const heartRate = Math.round(hr);

  const dropout = night !== null && inDropout(seed, t);
  let rrMs: number[] = [];
  if (night !== null) {
    if (!dropout) rrMs = beatIntervals(at, draws, t, heartRate, nightFactsOf(seed, night.key).beats);
  } else if (!exercising && beatsInHalfMinute(seed, Math.floor(t / 30))) {
    rrMs = beatIntervals(at, draws, t, heartRate, DAY_BEATS);
  }

  let skin: number;
  if (night !== null) {
    const p = (t - night.onset) / (night.wake - night.onset);
    skin = 32 + 2.5 * Math.min(1, Math.max(0, p)) ** 0.8;
  } else {
    const daily = 32.6 + 0.5 * Math.sin((2 * Math.PI * (localSec - 12 * 3600)) / DAY_S);
    skin = sinceWake < 7200 ? daily + (34.5 - daily) * Math.exp(-sinceWake / 1800) : daily;
  }
  skin += 0.06 * tempNoise(seed, t);
  const skinTempC = Math.round(skin * 100) / 100;

  let spo2Byte82 = 0;
  if (night !== null) {
    const shifted = t - SPO2_OFFSET_S;
    const offset = ((shifted % SPO2_PERIOD_S) + SPO2_PERIOD_S) % SPO2_PERIOD_S;
    if (offset < SPO2_WINDOW_S) {
      const window = Math.floor(shifted / SPO2_PERIOD_S);
      if (draw(draws, SALT.spo2Status) < 0.12) {
        spo2Byte82 = SPO2_STATUS_CODES[Math.floor(draw(draws, SALT.spo2Code) * SPO2_STATUS_CODES.length)] ?? 16;
      } else {
        const base = 94 + Math.floor(unit(seed, window, SALT.spo2Base) * 6);
        spo2Byte82 = base + Math.round((draw(draws, SALT.spo2Jitter) - 0.5) * 2);
      }
    }
  }

  let dynamicAccelG: number;
  const jitter = draw(draws, SALT.accel);
  if (night !== null) {
    dynamicAccelG = bandState === 'SLEEP' ? 0.004 + 0.006 * jitter : 0.12 + 0.1 * jitter;
  } else if (bandState === 'UP') {
    dynamicAccelG = 0.5 + 0.3 * jitter;
  } else if (exercising) {
    dynamicAccelG = 0.7 + 0.4 * jitter;
  } else if (walking) {
    dynamicAccelG = 0.25 + 0.2 * jitter;
  } else {
    dynamicAccelG = 0.03 + 0.04 * jitter;
  }

  const { clear } = moment;
  let hrQuality: number;
  if (night !== null) hrQuality = dropout ? 60 : 250 + Math.round(5 * clear);
  else if (exercising) hrQuality = 150 + Math.round(60 * clear);
  else hrQuality = (dynamicAccelG > 0.1 ? 190 : 215) + Math.round(35 * clear);

  return {
    heartRate,
    rrMs,
    stepCounter: stepCounterAt(facts.stepWeights, localSec, facts.stepsFrom, facts.stepsTo),
    skinTempC,
    auxTempC: Math.round((skinTempC - AUX_COOLER_C) * 10) / 10,
    hrQuality,
    spo2Byte82,
    bandState,
    dynamicAccelG: Math.round(dynamicAccelG * 1000) / 1000,
  };
}
