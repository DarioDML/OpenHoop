export const EXAMPLE = {
  sleepScore: 86,
  sleptS: 7 * 3_600 + 24 * 60,
  neededS: 7 * 3_600 + 52 * 60,
  readiness: 72,
  hrvMs: 58,
  restingBpm: 51,
  load: 52,
  targetLow: 45,
  targetHigh: 62,
  runMin: 44,
} as const;

export const EXAMPLE_HOURS = {
  night: ['00', '02', '04', '06'],
  morning: ['08', '10', '12', '14'],
  day: ['16', '18', '20', '22'],
} as const;

export const HOURS_PER_PAGE = 8;

export const EXAMPLE_BED = { from: 0.283 / HOURS_PER_PAGE, to: (7 + 53 / 60) / HOURS_PER_PAGE } as const;

export type ExampleStage = 'light' | 'deep' | 'rem' | 'awake';

export const EXAMPLE_STAGES: ReadonlyArray<readonly [ExampleStage, number]> = [
  ['light', 20.6],
  ['deep', 25.3],
  ['light', 11.3],
  ['rem', 11.3],
  ['light', 25.3],
  ['deep', 21.3],
  ['light', 10.6],
  ['rem', 16],
  ['awake', 4],
  ['light', 34.6],
  ['deep', 12],
  ['rem', 18.6],
  ['light', 30.6],
  ['awake', 4],
  ['light', 27.9],
  ['rem', 16.6],
  ['light', 13.4],
];

export function smoothstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function ramp(h: number, from: number, to: number): number {
  return smoothstep((h - from) / (to - from));
}

function bump(h: number, center: number, width: number, height: number): number {
  return height * Math.exp(-((h - center) ** 2) / (2 * width * width));
}

// A made-up heart rate. Hour 0 is 15:00, so the night page starts at hour 8.
function nightBpm(h: number): number {
  const evening = 72 - 6 * ramp(h, 3, 8);
  const asleep = 57 - 8 * ramp(h, 8.4, 12.6) + 8 * ramp(h, 12.8, 15.8) + 4 * Math.sin(((h - 8.3) * 2 * Math.PI) / 1.55) * ramp(h, 8.6, 9.5);
  const falling = ramp(h, 8.02, 8.8);
  const waking = ramp(h, 15.8, 16.05);
  return (evening * (1 - falling) + asleep * falling) * (1 - waking) + 80 * waking;
}

function dayBpm(h: number): number {
  const base = 72 - 4 * ramp(h, 17, 19) + 8 * (1 - ramp(h, 16, 16.3));
  const morning = bump(h, 16.35, 0.18, 12) + bump(h, 17.35, 0.26, 32) + bump(h, 18.15, 0.12, 10) + bump(h, 19.2, 0.2, 8);
  const afternoon = bump(h, 21.45, 0.24, 34) + bump(h, 22.6, 0.18, 9) + bump(h, 23.6, 0.2, 12) + bump(h, 25.2, 0.2, 12);
  const running = ramp(h, 26.38, 26.78) * (h < 27.2 ? 1 : Math.exp(-(h - 27.2) / 0.22));
  const run = running * (70 + 24 * Math.max(0, Math.min(1, (h - 26.6) / 0.6)) + 4 * Math.sin((h - 26.5) * 14));
  return base + morning + afternoon + run + bump(h, 28, 0.5, 14) * (1 - running) + bump(h, 29.6, 0.2, 9);
}

export function exampleBpm(h: number): number {
  return h < 16 ? nightBpm(h) : dayBpm(h);
}

export function exampleJitter(h: number): number {
  if (h > 8.6 && h < 15.8) return 2.4;
  return h > 26.6 && h < 27.2 ? 5 : 7;
}
