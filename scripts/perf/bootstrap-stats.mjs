#!/usr/bin/env node
// scripts/perf/bootstrap-stats.mjs
//
// Deterministic statistical comparator for OpenHoop BEFORE vs AFTER and
// BEFORE vs BEFORE (noise) measurements. Uses a seeded Mulberry32 PRNG so
// 95% bootstrap confidence intervals are reproducible across runs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[idx];
}

export function median(values) {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

const r3 = (v) => (v === null || v === undefined ? null : Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);

export function summarize(values) {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const sum = clean.reduce((acc, v) => acc + v, 0);
  return {
    n: clean.length,
    min: r3(clean[0]),
    p50: r3(median(clean)),
    p90: r3(quantile(clean, 0.9)),
    p95: r3(quantile(clean, 0.95)),
    p99: r3(quantile(clean, 0.99)),
    max: r3(clean[clean.length - 1]),
    mean: r3(sum / clean.length),
  };
}

/**
 * Bootstrap 95% CI of speedup factor:
 *   lowerIsBetter=true  => factor = median(before) / median(after)  (> 1 means faster/smaller)
 *   lowerIsBetter=false => factor = median(after) / median(before)
 */
export function bootstrapFactorCI(
  beforeRaw,
  afterRaw,
  { resamples = 10000, seed = 20261219, lowerIsBetter = true } = {},
) {
  const before = beforeRaw.filter((v) => Number.isFinite(v));
  const after = afterRaw.filter((v) => Number.isFinite(v));
  if (before.length === 0 || after.length === 0) return null;

  const bStats = summarize(before);
  const aStats = summarize(after);
  const ratio = (bMed, aMed) => {
    if (lowerIsBetter) {
      if (aMed === 0) return bMed === 0 ? 1 : Infinity;
      return bMed / aMed;
    }
    if (bMed === 0) return aMed === 0 ? 1 : Infinity;
    return aMed / bMed;
  };

  const point = ratio(bStats.p50, aStats.p50);
  if (before.length === 1 && after.length === 1) {
    return { before: bStats, after: aStats, factor: r3(point), ciLow: r3(point), ciHigh: r3(point) };
  }

  const rng = mulberry32(seed);
  const factors = new Float64Array(resamples);
  const bSample = new Array(before.length);
  const aSample = new Array(after.length);

  for (let r = 0; r < resamples; r += 1) {
    for (let i = 0; i < before.length; i += 1) bSample[i] = before[Math.floor(rng() * before.length)];
    for (let i = 0; i < after.length; i += 1) aSample[i] = after[Math.floor(rng() * after.length)];
    factors[r] = ratio(median(bSample), median(aSample));
  }
  factors.sort();
  const ciLow = factors[Math.floor(0.025 * resamples)];
  const ciHigh = factors[Math.min(resamples - 1, Math.floor(0.975 * resamples))];
  return {
    before: bStats,
    after: aStats,
    factor: r3(point),
    ciLow: r3(ciLow),
    ciHigh: r3(ciHigh),
  };
}

export function noiseBandFrom(beforeA, beforeB, opts = {}) {
  const cmp = bootstrapFactorCI(beforeA, beforeB, opts);
  if (!cmp) return null;
  const invLow = cmp.ciLow > 0 ? 1 / cmp.ciLow : 1;
  const worst = Math.max(cmp.ciHigh, invLow, 1.0);
  return { factor: cmp.factor, ciLow: cmp.ciLow, ciHigh: cmp.ciHigh, band: r3(worst) };
}

export function verdictFor(comparison, { noiseBand = 1.0, floor = null, target = 20 } = {}) {
  if (!comparison) return 'not proven';
  const { factor, ciLow, ciHigh, after } = comparison;
  const minGood = Math.max(1.0, noiseBand);
  const maxBad = 1 / minGood;
  if (ciHigh < maxBad) return 'regressed';
  if (!(ciLow > minGood)) {
    if (floor !== null && after?.p50 !== null && after.p50 <= floor * 1.2) return 'at floor';
    return 'not proven';
  }
  if (factor >= target) return '20x reached';
  if (floor !== null && after?.p50 !== null && after.p50 <= floor * 1.2) return 'at floor';
  return 'improved';
}

export function compareMetricSuites(beforeSuite, afterSuite, { noiseSuite = null, resamples = 10000 } = {}) {
  const bMetrics = beforeSuite?.metrics ?? {};
  const aMetrics = afterSuite?.metrics ?? {};
  const nMetrics = noiseSuite?.metrics ?? {};
  const keys = [...new Set([...Object.keys(bMetrics), ...Object.keys(aMetrics)])];
  const out = {};

  for (const key of keys) {
    const b = bMetrics[key];
    const a = aMetrics[key];
    if (!b || !a) continue;
    const bVals = Array.isArray(b.samples) ? b.samples : [b.value];
    const aVals = Array.isArray(a.samples) ? a.samples : [a.value];
    const lowerIsBetter = b.lowerIsBetter !== false;
    const cmp = bootstrapFactorCI(bVals, aVals, { resamples, lowerIsBetter });
    let noise = null;
    const n = nMetrics[key];
    if (n && Array.isArray(n.blockA) && Array.isArray(n.blockB)) {
      noise = noiseBandFrom(n.blockA, n.blockB, { resamples, lowerIsBetter });
    } else if (n && Array.isArray(n.samples) && n.samples.length >= 4) {
      const half = Math.floor(n.samples.length / 2);
      noise = noiseBandFrom(n.samples.slice(0, half), n.samples.slice(half), { resamples, lowerIsBetter });
    }
    const floor = typeof a.floor === 'number' ? a.floor : typeof b.floor === 'number' ? b.floor : null;
    out[key] = {
      unit: b.unit ?? a.unit ?? 'ms',
      historyDays: b.historyDays ?? a.historyDays ?? null,
      ...cmp,
      noise,
      floor,
      verdict: verdictFor(cmp, { noiseBand: noise?.band ?? 1.0, floor }),
    };
  }
  return out;
}

function getField(obj, path) {
  return path.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

const DEFAULT_DEVICE_METRICS = [
  'firstFrameMs',
  'wallMs',
  'gfx.frames',
  'gfx.jankyPct',
  'gfx.p50',
  'gfx.p90',
  'gfx.uiP90',
  'gfx.uiMax',
  'gfx.renderP90',
  'cpu.js',
  'cpu.ui',
  'cpu.render',
  'cpu.gc',
  'cpu.total',
  'mem.totalPssKb',
  'mem.nativeHeapKb',
  'mem.views',
];

function groupRuns(doc) {
  const runs = Array.isArray(doc?.runs) ? doc.runs : Array.isArray(doc) ? doc : [];
  const byFlow = new Map();
  for (const run of runs) {
    const key = run.name ?? 'default';
    if (!byFlow.has(key)) byFlow.set(key, []);
    byFlow.get(key).push(run);
  }
  return byFlow;
}

export function compareDeviceDocs(beforeDoc, afterDoc, { resamples = 10000, noiseDoc = null } = {}) {
  const bMap = groupRuns(beforeDoc);
  const aMap = groupRuns(afterDoc);
  const nMap = noiseDoc ? groupRuns(noiseDoc) : null;
  const flows = [...new Set([...bMap.keys(), ...aMap.keys()])];
  const report = {};

  for (const flow of flows) {
    const bRuns = bMap.get(flow) ?? [];
    const aRuns = aMap.get(flow) ?? [];
    const nRuns = nMap?.get(flow) ?? null;
    const flowReport = {};
    for (const metric of DEFAULT_DEVICE_METRICS) {
      const bVals = bRuns.map((r) => getField(r, metric)).filter((v) => Number.isFinite(v));
      const aVals = aRuns.map((r) => getField(r, metric)).filter((v) => Number.isFinite(v));
      if (bVals.length === 0 || aVals.length === 0) continue;
      const cmp = bootstrapFactorCI(bVals, aVals, { resamples });
      let noise = null;
      if (nRuns && nRuns.length >= 4) {
        const nVals = nRuns.map((r) => getField(r, metric)).filter((v) => Number.isFinite(v));
        const half = Math.floor(nVals.length / 2);
        if (half >= 2) {
          noise = noiseBandFrom(nVals.slice(0, half), nVals.slice(half), { resamples });
        }
      }
      flowReport[metric] = {
        ...cmp,
        noise,
        verdict: verdictFor(cmp, { noiseBand: noise?.band ?? 1.0 }),
      };
    }
    report[flow] = flowReport;
  }
  return report;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  const pos = [];
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i].startsWith('--')) {
      const k = rest[i].slice(2);
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) opts[k] = true;
      else {
        opts[k] = next;
        i += 1;
      }
    } else pos.push(rest[i]);
  }
  return { cmd, opts, pos };
}

function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  if (cmd === 'compare-suite') {
    const beforeDoc = JSON.parse(readFileSync(resolve(opts.before), 'utf8'));
    const afterDoc = JSON.parse(readFileSync(resolve(opts.after), 'utf8'));
    const noiseDoc = opts.noise ? JSON.parse(readFileSync(resolve(opts.noise), 'utf8')) : null;
    const resamples = Number(opts.resamples ?? 10000);
    const report = compareMetricSuites(beforeDoc, afterDoc, { noiseSuite: noiseDoc, resamples });
    for (const [key, row] of Object.entries(report)) {
      const nTxt = row.noise ? ` noise=±${((row.noise.band - 1) * 100).toFixed(1)}%` : '';
      const fTxt = row.floor !== null ? ` floor=${row.floor}` : '';
      console.log(
        `${key.padEnd(40)} ${String(row.before.p50).padStart(9)} -> ${String(row.after.p50).padStart(9)} ${row.unit.padEnd(6)} | ${String(row.factor).padStart(7)}x [${row.ciLow}x, ${row.ciHigh}x]${nTxt}${fTxt} => ${row.verdict}`,
      );
    }
    if (opts.out) {
      mkdirSync(dirname(resolve(opts.out)), { recursive: true });
      writeFileSync(resolve(opts.out), JSON.stringify(report, null, 2));
    }
    return;
  }
  if (cmd === 'compare-device') {
    const beforeDoc = JSON.parse(readFileSync(resolve(opts.before), 'utf8'));
    const afterDoc = JSON.parse(readFileSync(resolve(opts.after), 'utf8'));
    const noiseDoc = opts.noise ? JSON.parse(readFileSync(resolve(opts.noise), 'utf8')) : null;
    const resamples = Number(opts.resamples ?? 10000);
    const report = compareDeviceDocs(beforeDoc, afterDoc, { resamples, noiseDoc });
    for (const [flow, metrics] of Object.entries(report)) {
      console.log(`\n=== ${flow} ===`);
      for (const [metric, row] of Object.entries(metrics)) {
        const nTxt = row.noise ? ` noise=±${((row.noise.band - 1) * 100).toFixed(1)}%` : '';
        console.log(
          `  ${metric.padEnd(20)} BEFORE=${row.before.p50} (p90 ${row.before.p90}) -> AFTER=${row.after.p50} (p90 ${row.after.p90}) | ${row.factor}x [${row.ciLow}x, ${row.ciHigh}x]${nTxt} => ${row.verdict}`,
        );
      }
    }
    if (opts.out) {
      mkdirSync(dirname(resolve(opts.out)), { recursive: true });
      writeFileSync(resolve(opts.out), JSON.stringify(report, null, 2));
    }
    return;
  }
  console.error('Usage: bootstrap-stats.mjs compare-suite|compare-device --before a.json --after b.json [--noise n.json] [--out f.json]');
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
