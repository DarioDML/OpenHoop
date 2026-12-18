#!/usr/bin/env node
/* global process, console, Atomics, SharedArrayBuffer, Int32Array */
// apps/mobile/scripts/perf/device-flows.mjs
//
// Drives the installed OpenHoop perf build (`app.openhoop.mobile.perf`) over adb
// and records per-flow frame times (`dumpsys gfxinfo framestats`), CPU per thread
// (`/proc/<pid>/task/*/stat`), memory (`dumpsys meminfo`), cold-start `TotalTime`,
// and logcat timings. Never touches `app.openhoop.mobile`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const PKG = process.env.OPENHOOP_PERF_PKG ?? 'app.openhoop.mobile.perf';
if (PKG === 'app.openhoop.mobile') {
  throw new Error('Refusing to drive production app.openhoop.mobile; use app.openhoop.mobile.perf');
}
const ACTIVITY = `${PKG}/app.openhoop.mobile.MainActivity`;
const SCHEME = process.env.OPENHOOP_PERF_SCHEME ?? 'openhoop-perf';
const FRAME_BUDGET_MS = 1000 / 60;

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[arg.slice(2)] = true;
      else {
        opts[arg.slice(2)] = next;
        i += 1;
      }
    } else positional.push(arg);
  }
  return { positional, opts };
}

const adb = (...args) =>
  execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).replace(/\r/g, '');
const shell = (cmd) => adb('shell', cmd);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function parseUiDump(xml) {
  const nodes = [];
  for (const match of xml.matchAll(/<node\b([^>]*?)\/?>/g)) {
    const attrs = match[1];
    const id = /resource-id="([^"]*)"/.exec(attrs)?.[1] ?? '';
    const text = /text="([^"]*)"/.exec(attrs)?.[1] ?? '';
    const desc = /content-desc="([^"]*)"/.exec(attrs)?.[1] ?? '';
    const bounds = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(attrs);
    if (!bounds) continue;
    const [x1, y1, x2, y2] = bounds.slice(1).map(Number);
    nodes.push({ id, text, desc, x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), y1, y2 });
  }
  return nodes;
}

const lastSeen = new Map();

function dumpUi() {
  try {
    const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
    if (!xml.includes('<hierarchy')) return null;
    const nodes = parseUiDump(xml);
    for (const node of nodes) {
      if (node.id.startsWith('tab-')) lastSeen.set(node.id, [node.x, node.y]);
    }
    return nodes;
  } catch {
    return null;
  }
}

const find = (id, nodes) => nodes.find((node) => (node.id === id || node.id.endsWith(`:id/${id}`)) && node.y2 > node.y1 && node.y > 0) ?? null;

function waitFor(id, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  const ids = id.split('|');
  for (;;) {
    const nodes = dumpUi();
    if (nodes !== null) {
      for (const candidate of ids) {
        const node = find(candidate, nodes);
        if (node) return node;
      }
    }
    if (Date.now() > deadline) throw new Error(`"${id}" did not appear within ${timeoutMs} ms`);
    sleep(350);
  }
}

const tapXY = (x, y) => shell(`input tap ${x} ${y}`);

function tap(id, { optional = false, timeoutMs = 20000 } = {}) {
  const seen = lastSeen.get(id);
  if (seen) {
    tapXY(seen[0], seen[1]);
    return true;
  }
  let node;
  try {
    node = waitFor(id, optional ? 2500 : timeoutMs);
  } catch (err) {
    if (optional) return false;
    throw err;
  }
  tapXY(node.x, node.y);
  return true;
}

const key = (code) => shell(`input keyevent ${code}`);
function swipe(direction, ms = 350) {
  const [x, top, bottom] = [540, 650, 1750];
  if (direction === 'up') shell(`input swipe ${x} ${bottom} ${x} ${top} ${ms}`);
  else shell(`input swipe ${x} ${top} ${x} ${bottom} ${ms}`);
}

function deepLink(path) {
  const uri = `${SCHEME}://${path}`;
  adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', uri, PKG);
}

const STEP = {
  tap: (id, options) => tap(id, options),
  wait: (id, timeoutMs) => waitFor(id, timeoutMs),
  swipe: (direction, ms) => swipe(direction, ms),
  deepLink: (path) => deepLink(path),
  back: () => key(4),
  home: () => key(3),
  sleep: (ms) => sleep(ms),
  resume: () => adb('shell', 'am', 'start', '-W', '-n', ACTIVITY),
};

const pidOf = () => shell(`pidof ${PKG}`).trim().split(/\s+/)[0] ?? '';

export function parseThreadCpu(statLines) {
  const byName = {};
  for (const line of statLines.split('\n')) {
    const open = line.indexOf('(');
    const close = line.lastIndexOf(')');
    if (open < 0 || close < 0) continue;
    const name = line.slice(open + 1, close);
    const rest = line.slice(close + 2).split(' ');
    const ticks = Number(rest[11]) + Number(rest[12]);
    if (Number.isFinite(ticks)) byName[name] = (byName[name] ?? 0) + ticks * 10;
  }
  return byName;
}

function threadCpu(pid) {
  if (!pid) return {};
  try {
    return parseThreadCpu(shell(`cat /proc/${pid}/task/*/stat 2>/dev/null`));
  } catch {
    return {};
  }
}

const THREAD_GROUPS = [
  ['js', /^mqt_v_js$/],
  ['ui', new RegExp(`^${PKG.slice(0, 15).replace(/\./g, '\\.')}$`)],
  ['render', /^(RenderThread|hwuiTask\d*)$/],
  ['gc', /^hades$/],
  ['native_modules', /^mqt_v_native$/],
];

export function cpuDelta(before, after) {
  const out = { js: 0, ui: 0, render: 0, gc: 0, native_modules: 0, other: 0, total: 0 };
  for (const [name, ms] of Object.entries(after)) {
    const delta = ms - (before[name] ?? 0);
    if (delta <= 0) continue;
    const group = THREAD_GROUPS.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other';
    out[group] += delta;
    out.total += delta;
  }
  return out;
}

const percentile = (sorted, p) => (sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]);
const round1 = (value) => (value === null || value === undefined ? null : Math.round(value * 10) / 10);

export function parseFramestats(output) {
  const total = Number(/Total frames rendered:\s*(\d+)/.exec(output)?.[1] ?? 0);
  const janky = /Janky frames:\s*(\d+)\s*\(([\d.]+)%\)/.exec(output);
  const frames = [];
  const blocks = output.split('---PROFILEDATA---');
  for (let i = 1; i < blocks.length; i += 2) {
    const lines = blocks[i].trim().split('\n');
    const header = lines[0].split(',');
    const [flags, intended, vsync, syncQueued, syncStart, completed] = ['Flags', 'IntendedVsync', 'Vsync', 'SyncQueued', 'SyncStart', 'FrameCompleted'].map((name) => header.indexOf(name));
    for (const line of lines.slice(1)) {
      const cells = line.split(',');
      if (cells.length < header.length - 1 || cells[flags] !== '0') continue;
      const ns = (index) => Number(cells[index]);
      if (!(ns(completed) > 0)) continue;
      frames.push({ total: (ns(completed) - ns(intended)) / 1e6, ui: (ns(syncQueued) - ns(vsync)) / 1e6, render: (ns(completed) - ns(syncStart)) / 1e6 });
    }
  }
  const sortedBy = (field) => frames.map((frame) => frame[field]).sort((a, b) => a - b);
  const totals = sortedBy('total');
  const ui = sortedBy('ui');
  const render = sortedBy('render');
  return {
    frames: total,
    jankyPct: janky ? Number(janky[2]) : 0,
    sampled: frames.length,
    over2xPct: frames.length ? round1((100 * totals.filter((ms) => ms > 2 * FRAME_BUDGET_MS).length) / frames.length) : 0,
    frozen: totals.filter((ms) => ms > 700).length,
    p50: round1(percentile(totals, 50)),
    p90: round1(percentile(totals, 90)),
    p99: round1(percentile(totals, 99)),
    max: round1(totals.at(-1)),
    uiP50: round1(percentile(ui, 50)),
    uiP90: round1(percentile(ui, 90)),
    uiMax: round1(ui.at(-1)),
    renderP90: round1(percentile(render, 90)),
  };
}

export function parseMeminfo(output) {
  const kb = (label) => Number(new RegExp(`${label}:\\s+(\\d+)`).exec(output)?.[1] ?? 0);
  return {
    totalPssKb: Number(/TOTAL PSS:\s+(\d+)/.exec(output)?.[1] ?? 0),
    javaHeapKb: kb('Java Heap'),
    nativeHeapKb: kb('Native Heap'),
    graphicsKb: kb('Graphics'),
    views: kb('\\bViews'),
    viewRootImpl: kb('ViewRootImpl'),
  };
}

const meminfo = () => parseMeminfo(shell(`dumpsys meminfo ${PKG}`));

function runSteps(steps) {
  for (const [name, ...args] of steps) {
    STEP[name](...args);
  }
}

function measure(name, steps) {
  const beginAt = steps.findIndex(([step]) => step === 'begin');
  const endAt = steps.findIndex(([step]) => step === 'end');
  const record = { name };
  if (beginAt > 0) runSteps(steps.slice(0, beginAt));
  const pid = pidOf();
  shell(`dumpsys gfxinfo ${PKG} reset`);
  const cpuBefore = threadCpu(pid);
  const startedAt = Date.now();
  runSteps(steps.slice(beginAt + 1, endAt < 0 ? steps.length : endAt));
  record.wallMs = Date.now() - startedAt;
  record.cpu = cpuDelta(cpuBefore, threadCpu(pid));
  record.gfx = parseFramestats(shell(`dumpsys gfxinfo ${PKG} framestats`));
  record.mem = meminfo();
  if (endAt >= 0) runSteps(steps.slice(endAt + 1));
  return record;
}

export const FLOWS = {
  resume: [['home'], ['sleep', 2000], ['begin'], ['resume'], ['sleep', 1500], ['end']],
  'tab-switches': [
    ['begin'],
    ['tap', 'tab-sleep'], ['sleep', 1200],
    ['tap', 'tab-training'], ['sleep', 1200],
    ['tap', 'tab-health'], ['sleep', 1200],
    ['tap', 'tab-index'], ['sleep', 1000],
    ['tap', 'tab-sleep'], ['sleep', 800],
    ['tap', 'tab-training'], ['sleep', 800],
    ['tap', 'tab-health'], ['sleep', 800],
    ['tap', 'tab-index'], ['sleep', 800],
    ['end'],
  ],
  'scroll-today': [
    ['begin'],
    ['swipe', 'up', 350], ['sleep', 500],
    ['swipe', 'up', 350], ['sleep', 500],
    ['swipe', 'down', 350], ['sleep', 500],
    ['swipe', 'down', 350], ['sleep', 500],
    ['end'],
  ],
  'open-heart-rate': [
    ['begin'],
    ['deepLink', '/health/heart-rate'],
    ['wait', 'health-heart-rate', 20000],
    ['sleep', 1000],
    ['tap', 'hr-tab-sleep', { optional: true }], ['sleep', 900],
    ['tap', 'hr-tab-workouts', { optional: true }], ['sleep', 700],
    ['tap', 'hr-tab-resting', { optional: true }], ['sleep', 700],
    ['tap', 'hr-tab-24h', { optional: true }], ['sleep', 700],
    ['end'],
    ['deepLink', '/'], ['sleep', 800],
  ],
  'open-sleep-ranges': [
    ['begin'],
    ['tap', 'tab-sleep'],
    ['wait', 'sleep', 20000],
    ['sleep', 800],
    ['tap', 'range-week', { optional: true }], ['sleep', 900],
    ['tap', 'range-month', { optional: true }], ['sleep', 900],
    ['tap', 'range-all', { optional: true }], ['sleep', 1200],
    ['swipe', 'up', 350], ['sleep', 600],
    ['swipe', 'down', 350], ['sleep', 600],
    ['end'],
    ['tap', 'range-day', { optional: true }], ['sleep', 500],
    ['tap', 'tab-index'], ['sleep', 800],
  ],
  'open-training-trends': [
    ['begin'],
    ['tap', 'tab-training'],
    ['wait', 'training', 20000],
    ['sleep', 800],
    ['tap', 'range-month', { optional: true }], ['sleep', 900],
    ['tap', 'range-all', { optional: true }], ['sleep', 1200],
    ['swipe', 'up', 350], ['sleep', 600],
    ['swipe', 'down', 350], ['sleep', 600],
    ['end'],
    ['tap', 'range-day', { optional: true }], ['sleep', 500],
    ['tap', 'tab-index'], ['sleep', 800],
  ],
  'open-looking-back': [
    ['begin'],
    ['deepLink', '/you/looking-back'],
    ['wait', 'looking-back-screen', 20000],
    ['sleep', 1200],
    ['swipe', 'up', 350], ['sleep', 600],
    ['swipe', 'down', 350], ['sleep', 600],
    ['end'],
    ['deepLink', '/'], ['sleep', 800],
  ],
  'live-workout-20s': [
    ['deepLink', '/strength/live'],
    ['wait', 'strength-live', 20000],
    ['sleep', 1000],
    ['begin'],
    ['sleep', 20000],
    ['end'],
    ['deepLink', '/'], ['sleep', 800],
  ],
  'idle-today-20s': [
    ['begin'],
    ['sleep', 20000],
    ['end'],
  ],
};

function setupDemo() {
  shell(`am force-stop ${PKG}`);
  sleep(1000);
  const startedAt = Date.now();
  adb('shell', 'am', 'start', '-W', '-n', ACTIVITY);
  // Wait for welcome-demo or home (already onboarded)
  const first = waitFor('welcome-demo|welcome-skip|home|home-empty', 60000);
  if (first.id === 'welcome-skip') {
    tapXY(first.x, first.y);
    sleep(800);
    const demo = waitFor('welcome-demo|home|home-empty', 20000);
    if (demo.id === 'welcome-demo') tapXY(demo.x, demo.y);
  } else if (first.id === 'welcome-demo') {
    tapXY(first.x, first.y);
  }
  // Wait for Today with data (ring-readiness or ring-sleep or card-vitals) after demo sync finishes
  waitFor('ring-readiness|ring-sleep|card-vitals', 300000);
  const demoLoadMs = Date.now() - startedAt;
  tap('update-offer-no', { optional: true });
  sleep(1500);
  // Populate tab coordinates cache
  dumpUi();
  return { name: 'demo-first-load', wallMs: demoLoadMs, mem: meminfo() };
}

function coldStart() {
  shell(`am force-stop ${PKG}`);
  sleep(1500);
  const startedAt = Date.now();
  const out = adb('shell', 'am', 'start', '-W', '-n', ACTIVITY);
  const firstFrameMs = Number(/TotalTime:\s*(\d+)/.exec(out)?.[1] ?? NaN);
  waitFor('ring-readiness|ring-sleep|home', 30000);
  const toTodayMs = Date.now() - startedAt;
  sleep(1500);
  return {
    name: 'cold-start',
    firstFrameMs,
    wallMs: toTodayMs,
    cpu: cpuDelta({}, threadCpu(pidOf())),
    mem: meminfo(),
  };
}

function restartApp() {
  shell(`am force-stop ${PKG}`);
  sleep(1200);
  adb('shell', 'am', 'start', '-W', '-n', ACTIVITY);
  waitFor('home|tab-index', 30000);
  sleep(1500);
}

function main() {
  const { positional, opts } = parseArgs(process.argv.slice(2));
  const [command, target] = positional;
  const runs = Number(opts.runs ?? 5);
  const warmup = Number(opts.warmup ?? 1);
  const results = [];

  if (command === 'setup-demo') {
    const rec = setupDemo();
    console.log(`demo-first-load wallMs=${rec.wallMs} pssKb=${rec.mem.totalPssKb}`);
    results.push(rec);
  } else if (command === 'cold') {
    for (let w = 0; w < warmup; w += 1) coldStart();
    for (let i = 0; i < runs; i += 1) results.push(coldStart());
  } else if (command === 'run') {
    const names = target === 'all' ? Object.keys(FLOWS) : [target];
    for (const name of names) {
      if (!FLOWS[name]) throw new Error(`Unknown flow ${name}`);
      for (let w = 0; w < warmup; w += 1) {
        try {
          measure(name, FLOWS[name]);
        } catch (err) {
          console.log(`${name} warmup ${w + 1} failed: ${String(err).slice(0, 140)}`);
          restartApp();
        }
      }
      for (let i = 0; i < runs; i += 1) {
        try {
          results.push(measure(name, FLOWS[name]));
        } catch (err) {
          console.log(`${name} run ${i + 1} failed: ${String(err).slice(0, 140)}`);
          restartApp();
        }
      }
    }
  } else {
    throw new Error('Usage: device-flows.mjs setup-demo | cold | run <flow|all> [--runs N] [--warmup N] [--out file.json]');
  }

  if (opts.out) {
    mkdirSync(dirname(resolve(String(opts.out))), { recursive: true });
    writeFileSync(String(opts.out), JSON.stringify({ label: opts.label ?? null, pkg: PKG, at: new Date().toISOString(), runs: results }, null, 1));
  }
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('device-flows.mjs')) main();
