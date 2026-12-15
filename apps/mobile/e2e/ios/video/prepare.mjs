// @ts-check
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{ name: string, clip: string, at: number }} Still
 * @typedef {{ name: string, clip: string, at: number[], tabBar: boolean }} Scroll
 * @typedef {{ name: string, file: string }} Shot
 * @typedef {{ src: string, width: number, height: number, stops: number[], tabBar: boolean }} Screen
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const FILM = join(HERE, 'film');
const STATUS_BAR = 190;
const TAB_BAR = 352;
const PHONE_WIDTH = 1206;

/** @type {Still[]} */
const STILLS = [
  { name: 'd01-today', clip: 'd01-1-today', at: 84 },
  { name: 'd01-hrv', clip: 'd01-2-hrv', at: 83 },
  { name: 'd09-today', clip: 'd09-1-today', at: 58 },
  { name: 'd09-readiness', clip: 'd09-1-today', at: 62 },
  { name: 'd365-strength', clip: 'd365-5-strength', at: 72.8 },
  { name: 'd365-strength-live', clip: 'd365-5-strength', at: 100 },
  { name: 'd365-you', clip: 'd365-8-you', at: 61.8 },
  { name: 'd365-privacy', clip: 'd365-8-you', at: 64.5 },
  { name: 'story-1', clip: 'd365-7-looking-back', at: 61.5 },
  { name: 'story-2', clip: 'd365-7-looking-back', at: 64.5 },
  { name: 'story-3', clip: 'd365-7-looking-back', at: 68 },
  { name: 'story-4', clip: 'd365-7-looking-back', at: 71.5 },
];

/** @type {Shot[]} */
const SHOTS = [
  { name: 'workout', file: '102-activity-details' },
  { name: 'alarm', file: '210-sleep-alarm' },
  { name: 'widgets', file: '166-home-widgets' },
  { name: 'report', file: '145-health-report' },
  { name: 'coach', file: '119-coach' },
];

/** @type {Scroll[]} */
const SCROLLS = [
  { name: 'd09-hrv', clip: 'd09-2-hrv', at: [55.2, 60.5], tabBar: false },
  { name: 'd36-hrv', clip: 'd36-1-hrv', at: [54.6, 60, 64.6, 72], tabBar: false },
  { name: 'd365-today', clip: 'd365-1-today', at: [31.5, 36], tabBar: true },
  { name: 'd365-sleep', clip: 'd365-3-sleep', at: [56.5, 60.5], tabBar: true },
  { name: 'd365-strength-logged', clip: 'd365-5-strength', at: [124, 130], tabBar: false },
  { name: 'd365-stood-out', clip: 'd365-6-stood-out', at: [72, 76.5], tabBar: false },
];

/** @param {string[]} args @param {string} cwd @returns {Buffer} */
function ffmpeg(args, cwd) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, maxBuffer: 1 << 28 });
}

/** @param {string} file @returns {{ width: number, height: number }} */
function sizeOf(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim();
  const [width, height] = out.split(',').map(Number);
  if (width === undefined || height === undefined || !Number.isFinite(width) || !Number.isFinite(height)) throw new Error(`Cannot read the size of ${file}`);
  return { width, height };
}

/** @param {string} clips @param {string} clip @param {number} at @param {string} out */
function frameAt(clips, clip, at, out) {
  rmSync(join(FILM, out), { force: true });
  ffmpeg(['-i', join(clips, `${clip}.mov`), '-vf', 'fps=30', '-ss', String(at), '-frames:v', '1', out], FILM);
  if (!existsSync(join(FILM, out))) throw new Error(`${clip}.mov has no frame at ${at} s`);
}

/** Rows of a grey frame, each squeezed to a short vector, for comparing scroll positions. @param {string} file @param {number} width @param {number} height @returns {Float32Array[]} */
function rowsOf(file, width, height) {
  const step = 6;
  const raw = ffmpeg(['-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], FILM);
  const left = Math.round(width * 0.06);
  const right = Math.round(width * 0.94);
  const cells = Math.floor((right - left) / step);
  /** @type {Float32Array[]} */
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = new Float32Array(cells);
    for (let c = 0; c < cells; c++) {
      let sum = 0;
      for (let k = 0; k < step; k++) sum += raw[y * width + left + c * step + k] ?? 0;
      row[c] = sum / step;
    }
    rows.push(row);
  }
  return rows;
}

/** How far the content moved up from a to b. @param {Float32Array[]} a @param {Float32Array[]} b @param {number} top @param {number} end @returns {number} */
function offsetBetween(a, b, top, end) {
  let best = 0;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let d = 0; d < end - top - 240; d++) {
    let cost = 0;
    let count = 0;
    for (let y = top; y + d < end; y += 3) {
      const ra = a[y + d];
      const rb = b[y];
      if (ra === undefined || rb === undefined) continue;
      for (let c = 0; c < ra.length; c += 2) cost += Math.abs((ra[c] ?? 0) - (rb[c] ?? 0));
      count++;
    }
    if (count > 0 && cost / count < bestCost) {
      bestCost = cost / count;
      best = d;
    }
  }
  return best;
}

/** @param {string} clips @param {Scroll} scroll @returns {Screen} */
function stitch(clips, scroll) {
  const frames = scroll.at.map((at, n) => {
    const file = join('work', `${scroll.name}-${n}.png`);
    frameAt(clips, scroll.clip, at, file);
    return file;
  });
  const first = frames[0];
  if (first === undefined) throw new Error(`${scroll.name} needs a frame`);
  const { width, height } = sizeOf(join(FILM, first));
  const end = height - (scroll.tabBar ? TAB_BAR : 0);
  const rows = frames.map((file) => rowsOf(join(FILM, file), width, height));
  /** @type {number[]} */
  const moves = [];
  for (let n = 1; n < rows.length; n++) {
    const before = rows[n - 1];
    const after = rows[n];
    if (before === undefined || after === undefined) continue;
    moves.push(offsetBetween(before, after, STATUS_BAR, end));
  }
  const parts = [`[0:v]crop=${width}:${end}:0:0[p0]`];
  let labels = '[p0]';
  moves.forEach((move, n) => {
    if (move === 0) return;
    parts.push(`[${n + 1}:v]crop=${width}:${move}:0:${end - move}[p${n + 1}]`);
    labels += `[p${n + 1}]`;
  });
  const last = frames.length - 1;
  if (end < height) {
    parts.push(`[${last}:v]crop=${width}:${height - end}:0:${end}[tail]`);
    labels += '[tail]';
  }
  const count = labels.split('[').length - 1;
  parts.push(count > 1 ? `${labels}vstack=inputs=${count}[out]` : `${labels}null[out]`);
  const src = `assets/screens/${scroll.name}.png`;
  ffmpeg([...frames.flatMap((file) => ['-i', file]), '-filter_complex', parts.join(';'), '-map', '[out]', '-frames:v', '1', src], FILM);
  /** @type {number[]} */
  const stops = [0];
  for (const move of moves) stops.push((stops[stops.length - 1] ?? 0) + move);
  return { src, width, height: sizeOf(join(FILM, src)).height, stops, tabBar: scroll.tabBar };
}

/** @param {string} fonts */
function copyFonts(fonts) {
  /** @type {[string, string][]} */
  const faces = [
    ['@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf', 'inter-600.ttf'],
    ['@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf', 'inter-500.ttf'],
    ['@expo-google-fonts/barlow-condensed/700Bold/BarlowCondensed_700Bold.ttf', 'barlow-condensed-700.ttf'],
    ['@expo-google-fonts/barlow-condensed/600SemiBold/BarlowCondensed_600SemiBold.ttf', 'barlow-condensed-600.ttf'],
  ];
  for (const [from, to] of faces) copyFileSync(join(fonts, from), join(FILM, 'assets', 'fonts', to));
}

const [clipsArg, shotsArg, fontsArg] = process.argv.slice(2);
if (clipsArg === undefined || shotsArg === undefined) {
  console.error('Usage: node prepare.mjs <clips dir> <screens dir> [apps/mobile/node_modules]');
  process.exit(1);
}
const clips = resolve(clipsArg);
const shots = resolve(shotsArg);
for (const dir of ['work', 'assets/screens', 'assets/fonts']) mkdirSync(join(FILM, dir), { recursive: true });
copyFonts(resolve(fontsArg ?? join(HERE, '..', '..', '..', 'node_modules')));
copyFileSync(join(HERE, '..', '..', '..', '..', '..', 'assets', 'icon.svg'), join(FILM, 'assets', 'icon.svg'));

/** @type {Record<string, Screen>} */
const screens = {};
for (const still of STILLS) {
  const src = `assets/screens/${still.name}.png`;
  frameAt(clips, still.clip, still.at, src);
  const { width, height } = sizeOf(join(FILM, src));
  screens[still.name] = { src, width, height, stops: [0], tabBar: false };
}
for (const shot of SHOTS) {
  const src = `assets/screens/${shot.name}.png`;
  ffmpeg(['-i', join(shots, `${shot.file}.png`), '-vf', `scale=${PHONE_WIDTH}:-2:flags=lanczos`, src], FILM);
  const { width, height } = sizeOf(join(FILM, src));
  screens[shot.name] = { src, width, height, stops: [0], tabBar: false };
}
for (const scroll of SCROLLS) screens[scroll.name] = stitch(clips, scroll);
writeFileSync(join(FILM, 'assets', 'screens.js'), `window.SCREENS = ${JSON.stringify(screens, null, 2)};\n`);
const summary = Object.entries(screens).map(([name, screen]) => `${name} ${screen.width}x${screen.height} stops ${screen.stops.join(',')}`);
console.log(summary.join('\n'));
