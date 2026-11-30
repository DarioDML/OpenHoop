import { exampleBpm, exampleJitter, HOURS_PER_PAGE, smoothstep } from './example';
import type { HoopHero, WelcomeFit } from './fit';
import { hoopGaps } from './hoop';

export interface Point {
  x: number;
  y: number;
}

const DESIGN_WIDTH = 390;
const DESIGN_CENTER = DESIGN_WIDTH / 2;
const STEP = 4;
const PAGES_OF_HEART_RATE = 4;
const LOW_BPM = 45;
const HIGH_BPM = 168;
const SHEET_CLEARANCE = 4;
const PILL_CLEARANCE = 4;
const PAGE_MARGIN = 15;
const HOOP_STEP = 5;
const START_HOOP_RADIUS = 132;
const END_HOOP_RADIUS = 106;
const DOTS_AFTER = 18;

const BEAT: ReadonlyArray<readonly [number, number]> = [
  [100, 0],
  [118, 0],
  [128, -5],
  [136, -2],
  [144, -8],
  [152, -30],
  [158, -46],
  [164, -50],
  [171, -34],
  [179, -12],
  [186, 4],
  [192, 0],
  [200, -9],
  [208, -5],
  [216, -16],
  [222, -22],
  [229, -10],
  [237, -3],
  [246, -8],
  [254, -2],
  [266, 0],
  [300, 0],
];

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function noise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296 - 0.5;
  };
}

function heartRateLevels(): readonly number[] {
  const next = noise(7);
  return Array.from({ length: (DESIGN_WIDTH * PAGES_OF_HEART_RATE) / STEP + 1 }, (_, i) => {
    const h = (i * STEP * HOURS_PER_PAGE) / DESIGN_WIDTH;
    const bpm = exampleBpm(h) + next() * exampleJitter(h);
    return Math.log(bpm / LOW_BPM) / Math.log(HIGH_BPM / LOW_BPM);
  });
}

const LEVELS = heartRateLevels();

function levelAt(x: number): number {
  const i = Math.min(LEVELS.length - 1, Math.floor(x / STEP));
  const a = LEVELS[i] ?? 0;
  const b = LEVELS[i + 1] ?? a;
  return a + (b - a) * (x / STEP - i);
}

function beat(x: number): number {
  const i = BEAT.findIndex(([at]) => at >= x);
  const from = BEAT[i - 1];
  const to = BEAT[i];
  if (from === undefined || to === undefined) return 0;
  return from[1] + (to[1] - from[1]) * smoothstep((x - from[0]) / (to[0] - from[0]));
}

function chartY(fit: WelcomeFit, level: number): number {
  return fit.score.lineBottom - level * (fit.score.lineBottom - fit.score.lineTop);
}

export function joinHeights(fit: WelcomeFit): readonly number[] {
  return [0, 1, 2, 3].map((page) => {
    const natural = chartY(fit, levelAt((page + 1) * DESIGN_WIDTH));
    const here = fit.sheetTops[page] ?? natural;
    const next = fit.sheetTops[page + 1] ?? natural;
    return Math.min(natural, here - SHEET_CLEARANCE, next - SHEET_CLEARANCE);
  });
}

function inverseSmoothstep(s: number): number {
  return 0.5 - Math.sin(Math.asin(1 - 2 * clamp01(s)) / 3);
}

// How wide the line takes to reach a join. What climbs higher than the pills does so beside them, in the page margin.
function bendWidth(fit: WelcomeFit, delta: number, join: number): number {
  const wide = Math.max(40, Math.min(DESIGN_WIDTH * 0.3, Math.abs(delta) * 1.2));
  const above = fit.score.pillsTop + fit.score.pillHeight + PILL_CLEARANCE - join;
  if (above <= 0 || delta >= 0) return wide;
  const margin = (PAGE_MARGIN * DESIGN_WIDTH) / fit.width;
  return Math.min(wide, margin / Math.max(0.01, 1 - inverseSmoothstep(1 - above / -delta)));
}

function chartLine(page: number, fit: WelcomeFit, start: number, end: number): Point[] {
  const from = page * DESIGN_WIDTH;
  const xs = [0];
  for (let x = Math.ceil((from + 1.5) / STEP) * STEP; x < from + DESIGN_WIDTH - 1; x += STEP) xs.push(x - from);
  xs.push(DESIGN_WIDTH);
  const natural = (x: number): number => chartY(fit, levelAt(from + x));
  const startBy = start - natural(0);
  const endBy = end - natural(DESIGN_WIDTH);
  const startBend = bendWidth(fit, startBy, start);
  const endBend = bendWidth(fit, endBy, end);
  return xs.map((x) => ({
    x: (x / DESIGN_WIDTH) * fit.width,
    y: natural(x) + startBy * (1 - smoothstep(x / startBend)) + endBy * smoothstep(1 - (DESIGN_WIDTH - x) / endBend),
  }));
}

function startLine(fit: WelcomeFit, end: number): Point[] {
  const { cx, cy, size } = fit.start;
  const scale = size / 2 / START_HOOP_RADIUS;
  const gaps = hoopGaps(size);
  const left = DESIGN_CENTER - START_HOOP_RADIUS;
  const right = DESIGN_CENTER + START_HOOP_RADIUS;
  const edge = cx + size / 2;
  const next = noise(11);
  const points: Point[] = [];
  for (let d = 0; d <= DESIGN_WIDTH; d += HOOP_STEP) {
    const wave = next();
    const ripple = next();
    const base = cy + gaps.left + (gaps.right - gaps.left) * clamp01((d - left) / (right - left));
    if (d < left) {
      points.push({ x: (d / left) * (cx - size / 2), y: base + (ripple * 5 + 5 * Math.sin(d / 7)) * clamp01((left - 4 - d) / 20) });
    } else if (d <= right) {
      const inside = clamp01((d - left - 44) / 22) * clamp01((right - 44 - d) / 22);
      points.push({ x: cx + (d - DESIGN_CENTER) * scale, y: base + (beat(d) + wave * 4) * inside * scale });
    } else {
      const t = (d - right) / (DESIGN_WIDTH - right);
      points.push({ x: edge + t * (fit.width - edge), y: cy + gaps.right + (end - cy - gaps.right) * smoothstep(t) });
    }
  }
  return points;
}

function endLine(fit: WelcomeFit, start: number): Point[] {
  const { cx, cy, size } = fit.end;
  const scale = size / 2 / END_HOOP_RADIUS;
  const gaps = hoopGaps(size);
  const left = DESIGN_CENTER - END_HOOP_RADIUS;
  const next = noise(5);
  const points: Point[] = [];
  for (let d = 0; d <= DESIGN_CENTER; d += HOOP_STEP) {
    if (d <= left) {
      points.push({ x: (d / left) * (cx - size / 2), y: start + (cy + gaps.left - start) * smoothstep(d / left) });
    } else {
      const shake = (next() * 7 + 4 * Math.sin(d / 6)) * clamp01((d - left - 38) / 16) * clamp01((190 - d) / 14);
      const across = (d - left) / (2 * END_HOOP_RADIUS);
      points.push({ x: cx + (d - DESIGN_CENTER) * scale, y: cy + gaps.left + (gaps.right - gaps.left) * across + shake * scale });
    }
  }
  return points;
}

export function heartRateLine(fit: WelcomeFit): readonly (readonly Point[])[] {
  const joins = joinHeights(fit);
  const join = (index: number): number => joins[index] ?? fit.score.lineBottom;
  return [startLine(fit, join(0)), ...[1, 2, 3].map((page) => chartLine(page, fit, join(page - 1), join(page))), endLine(fit, join(3))];
}

function n(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export function smoothPath(points: readonly Point[]): string {
  const first = points[0];
  if (first === undefined) return '';
  let path = `M${n(first.x)} ${n(first.y)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const b = points[i];
    const c = points[i + 1];
    if (b === undefined || c === undefined) break;
    const a = points[i - 1] ?? b;
    const e = points[i + 2] ?? c;
    path += `C${n(b.x + (c.x - a.x) / 6)} ${n(b.y + (c.y - a.y) / 6)} ${n(c.x - (e.x - b.x) / 6)} ${n(c.y - (e.y - b.y) / 6)} ${n(c.x)} ${n(c.y)}`;
  }
  return path;
}

function withNeighbours(lines: readonly (readonly Point[])[], page: number, width: number): readonly Point[] {
  const before = lines[page - 1]?.at(-2);
  const after = lines[page + 1]?.[1];
  return [...(before === undefined ? [] : [{ x: before.x - width, y: before.y }]), ...(lines[page] ?? []), ...(after === undefined ? [] : [{ x: after.x + width, y: after.y }])];
}

export function linePath(lines: readonly (readonly Point[])[], page: number, width: number): string {
  return smoothPath(withNeighbours(lines, page, width));
}

export function areaPath(lines: readonly (readonly Point[])[], page: number, width: number, floor: number): string {
  const points = withNeighbours(lines, page, width);
  const left = points[0]?.x ?? 0;
  const right = points.at(-1)?.x ?? width;
  return `${smoothPath(points)}L${n(right)} ${n(floor)}L${n(left)} ${n(floor)}Z`;
}

export function dottedAhead(hero: HoopHero, width: number, from: Point): string {
  const right = hero.cy + hoopGaps(hero.size).right;
  return `M${n(from.x + DOTS_AFTER)} ${n(from.y)}L${n(hero.cx + hero.size / 2)} ${n(right)}L${n(width)} ${n(right)}`;
}
