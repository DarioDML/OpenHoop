#!/usr/bin/env node
/* global process, console, Atomics, SharedArrayBuffer, Int32Array */
// apps/mobile/scripts/perf/abba-bench.mjs
//
// Alternating A-B-B-A Android emulator runner for OpenHoop (`app.openhoop.mobile.perf`).
// Pass the same APK for --apk-a and --apk-b to measure BEFORE-vs-BEFORE noise.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareDeviceDocs } from '../../../../scripts/perf/bootstrap-stats.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FLOWS_SCRIPT = resolve(HERE, 'device-flows.mjs');
const PKG = process.env.OPENHOOP_PERF_PKG ?? 'app.openhoop.mobile.perf';

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[k] = true;
      else {
        opts[k] = next;
        i += 1;
      }
    }
  }
  return opts;
}

const adb = (...args) =>
  execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

function installApk(apkPath, label, fresh) {
  console.log(`[abba] installing ${label}: ${apkPath}`);
  if (fresh) {
    try {
      adb('uninstall', PKG);
    } catch {
      // not installed yet
    }
    execFileSync('adb', ['install', apkPath], { stdio: 'inherit' });
    execFileSync(process.execPath, [FLOWS_SCRIPT, 'setup-demo'], { stdio: 'inherit' });
  } else {
    execFileSync('adb', ['install', '-r', '-d', apkPath], { stdio: 'inherit' });
    adb('shell', 'am', 'force-stop', PKG);
    adb('shell', 'am', 'start', '-W', '-n', `${PKG}/app.openhoop.mobile.MainActivity`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  }
}

function runFlowBlock(flow, runs, warmup, label, outFile) {
  const args = [FLOWS_SCRIPT];
  if (flow === 'cold') {
    args.push('cold', '--runs', String(runs), '--warmup', String(warmup), '--label', label, '--out', outFile);
  } else {
    args.push('run', flow, '--runs', String(runs), '--warmup', String(warmup), '--label', label, '--out', outFile);
  }
  console.log(`[abba] running ${label} / ${flow} (warmup=${warmup}, measured=${runs})`);
  execFileSync(process.execPath, args, { stdio: 'inherit' });
  return JSON.parse(readFileSync(outFile, 'utf8'));
}

function mergeDocs(label, docs) {
  return { label, at: new Date().toISOString(), runs: docs.flatMap((d) => d.runs ?? []) };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const apkA = resolve(opts['apk-a']);
  const apkB = resolve(opts['apk-b']);
  const labelA = opts['label-a'] ?? 'BEFORE';
  const labelB = opts['label-b'] ?? 'AFTER';
  const totalRuns = Number(opts.runs ?? 10);
  const halfRuns = Math.ceil(totalRuns / 2);
  const warmup = Number(opts.warmup ?? 1);
  const flows = String(opts.flows ?? 'cold,resume,tab-switches,scroll-today,open-heart-rate,open-sleep-ranges,open-training-trends,open-looking-back,live-workout-20s,idle-today-20s')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const outDir = resolve(opts['out-dir'] ?? 'perf/android-abba');
  const noiseFile = opts.noise ? resolve(opts.noise) : null;
  mkdirSync(outDir, { recursive: true });

  const sameApk = apkA === apkB;
  const schedule = [
    { slot: 'A1', side: 'A', apk: apkA, label: labelA, reinstall: true, fresh: true },
    { slot: 'B1', side: 'B', apk: apkB, label: labelB, reinstall: !sameApk, fresh: false },
    { slot: 'B2', side: 'B', apk: apkB, label: labelB, reinstall: false, fresh: false },
    { slot: 'A2', side: 'A', apk: apkA, label: labelA, reinstall: !sameApk, fresh: false },
  ];

  const aDocs = [];
  const bDocs = [];

  for (const step of schedule) {
    if (step.reinstall) installApk(step.apk, `${step.label} (${step.slot})`, step.fresh);
    for (const flow of flows) {
      const flowRuns = flow.includes('20s') ? Math.max(2, Math.ceil(halfRuns / 2)) : halfRuns;
      const outFile = join(outDir, `${step.slot}-${flow}.json`);
      const doc = runFlowBlock(flow, flowRuns, warmup, `${step.label}-${step.slot}`, outFile);
      if (step.side === 'A') aDocs.push(doc);
      else bDocs.push(doc);
      writeFileSync(join(outDir, 'combined-A.json'), JSON.stringify(mergeDocs(labelA, aDocs), null, 1));
      writeFileSync(join(outDir, 'combined-B.json'), JSON.stringify(mergeDocs(labelB, bDocs), null, 1));
    }
  }

  const combinedA = mergeDocs(labelA, aDocs);
  const combinedB = mergeDocs(labelB, bDocs);
  const noiseDoc = noiseFile && existsSync(noiseFile) ? JSON.parse(readFileSync(noiseFile, 'utf8')) : null;
  const comparison = compareDeviceDocs(combinedA, combinedB, { resamples: 10000, noiseDoc });
  writeFileSync(join(outDir, 'comparison.json'), JSON.stringify(comparison, null, 2));
  console.log(`[abba] done -> ${join(outDir, 'comparison.json')}`);
}

main();
