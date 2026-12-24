import { existsSync, readFileSync } from 'node:fs';
import { bar, escapeHtml, formatDuration, pill, renderHtmlDocument, sparkline } from './html.mjs';

const CORE_METRICS = [
  { key: 'readiness', label: 'Readiness', unit: '', digits: 1 },
  { key: 'load', label: 'Load', unit: '', digits: 2 },
  { key: 'sleepScore', label: 'Sleep', unit: '', digits: 1 },
  { key: 'asleepMin', label: 'Asleep', unit: 'm', digits: 0 },
  { key: 'hrv', label: 'HRV', unit: ' ms', digits: 1 },
  { key: 'restingHr', label: 'RHR', unit: ' bpm', digits: 1 },
  { key: 'respiratoryRate', label: 'Resp', unit: ' /m', digits: 2 },
  { key: 'spo2', label: 'SpO₂', unit: '%', digits: 1 },
  { key: 'skinTempC', label: 'Skin', unit: '°C', digits: 2 },
  { key: 'skinTempDevC', label: 'Skin Δ', unit: '°C', digits: 2 },
];

const SLEEP_METRICS = [
  { key: 'inBedMin', label: 'In Bed', unit: 'm', digits: 0 },
  { key: 'sleepNeedMin', label: 'Need', unit: 'm', digits: 0 },
  { key: 'sleepDebtMin', label: 'Debt', unit: 'm', digits: 0 },
  { key: 'sleepConsistency', label: 'Consist.', unit: '', digits: 1 },
  { key: 'sleepRegularity', label: 'Regular.', unit: '', digits: 1 },
  { key: 'hrDipPct', label: 'HR Dip', unit: '%', digits: 1 },
  { key: 'stageWakeMin', label: 'Wake', unit: 'm', digits: 0 },
  { key: 'stageLightMin', label: 'Light', unit: 'm', digits: 0 },
  { key: 'stageDeepMin', label: 'Deep', unit: 'm', digits: 0 },
  { key: 'stageRemMin', label: 'REM', unit: 'm', digits: 0 },
];

const ACTIVITY_METRICS = [
  { key: 'contribHrv', label: 'Rdy HRV', unit: '', digits: 2 },
  { key: 'contribSleep', label: 'Rdy Sleep', unit: '', digits: 2 },
  { key: 'contribRhr', label: 'Rdy RHR', unit: '', digits: 2 },
  { key: 'steps', label: 'Steps', unit: '', digits: 0 },
  { key: 'workoutsCount', label: 'Workouts', unit: '', digits: 0 },
  { key: 'activeMin', label: 'Active', unit: 'm', digits: 1 },
  { key: 'stressAvg', label: 'Stress', unit: '', digits: 2 },
  { key: 'wornHours', label: 'Worn', unit: 'h', digits: 2 },
];

const ALL_METRICS = [...CORE_METRICS, ...SLEEP_METRICS, ...ACTIVITY_METRICS];

/**
 * Computes day-by-day deltas across all DayRecord metrics between a base and head snapshot.
 * @param {any} baseSnapshot
 * @param {any} headSnapshot
 */
export function diffSnapshots(baseSnapshot, headSnapshot) {
  const headDays = Array.isArray(headSnapshot?.days) ? headSnapshot.days : [];
  const baseByDay = new Map((Array.isArray(baseSnapshot?.days) ? baseSnapshot.days : []).map((d) => [d.day, d]));

  let changedCells = 0;
  let changedDays = 0;
  const maxAbsDelta = Object.fromEntries(ALL_METRICS.map((m) => [m.key, 0]));

  const rows = headDays.map((head) => {
    const base = baseByDay.get(head.day) ?? null;
    const cells = {};
    let dayChanged = false;

    for (const m of ALL_METRICS) {
      const hVal = head[m.key] ?? null;
      const bVal = base ? (base[m.key] ?? null) : null;
      let delta = null;
      let changed = false;

      if (base !== null) {
        if (typeof hVal === 'number' && typeof bVal === 'number') {
          delta = Number((hVal - bVal).toFixed(4));
          changed = Math.abs(delta) > 1e-6;
          if (changed) maxAbsDelta[m.key] = Math.max(maxAbsDelta[m.key], Math.abs(delta));
        } else if (hVal !== bVal) {
          changed = true;
        }
      }

      if (changed) {
        changedCells += 1;
        dayChanged = true;
      }
      cells[m.key] = { base: bVal, head: hVal, delta, changed };
    }

    const baseFlags = base?.flags ?? [];
    const headFlags = head.flags ?? [];
    const flagsChanged = base !== null && JSON.stringify(baseFlags) !== JSON.stringify(headFlags);
    if (flagsChanged) dayChanged = true;
    if (dayChanged) changedDays += 1;

    return {
      day: head.day,
      calibrating: Boolean(head.readinessCalibrating),
      cells,
      baseFlags,
      headFlags,
      flagsChanged,
      dayChanged,
    };
  });

  return {
    hasBaseline: baseByDay.size > 0,
    dayCount: rows.length,
    changedDays,
    changedCells,
    maxAbsDelta,
    rows,
  };
}

/**
 * Extracts Vitest 5 benchmark task results from one or more `--reporter=json` benchmark outputs.
 * @param {string[]} files
 */
export function parseBenchReports(files) {
  const tasks = [];
  for (const file of files) {
    if (!file || !existsSync(file)) continue;
    let report;
    try {
      report = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    for (const tr of report?.testResults ?? []) {
      const suiteFile = String(tr.name || '').replace(/\\/g, '/').replace(/^.*?(packages\/)/, '$1');
      for (const ar of tr.assertionResults ?? []) {
        for (const bench of ar.benchmarks ?? []) {
          for (const task of bench.tasks ?? []) {
            const meanMs = Number(task.latency?.mean ?? 0);
            const p75Ms = Number(task.latency?.p75 ?? 0);
            const p99Ms = Number(task.latency?.p99 ?? 0);
            const rme = Number(task.latency?.rme ?? 0);
            const hz = Number(task.throughput?.mean ?? (meanMs > 0 ? 1000 / meanMs : 0));
            tasks.push({
              file: suiteFile,
              group: bench.name || ar.title || 'bench',
              name: task.name,
              hz,
              meanMs,
              p75Ms,
              p99Ms,
              rme,
              samples: Number(task.latency?.samplesCount ?? 0),
            });
          }
        }
      }
    }
  }
  return tasks;
}

/**
 * Compares base vs head benchmark runs by task name.
 * Positive latencyDeltaPct means slower (regression); negative means faster (speedup).
 */
export function compareBenchmarks(baseTasks, headTasks) {
  const baseMap = new Map(baseTasks.map((t) => [`${t.file}::${t.name}`, t]));
  let regressions = 0;
  let improvements = 0;

  const rows = headTasks.map((head) => {
    const base = baseMap.get(`${head.file}::${head.name}`) ?? null;
    let latencyDeltaPct = null;
    if (base && base.meanMs > 0) {
      latencyDeltaPct = ((head.meanMs - base.meanMs) / base.meanMs) * 100;
      if (latencyDeltaPct > 10) regressions += 1;
      else if (latencyDeltaPct < -10) improvements += 1;
    }
    return { ...head, baseMeanMs: base?.meanMs ?? null, latencyDeltaPct };
  });

  return { hasBaseline: baseTasks.length > 0, regressions, improvements, rows };
}

function formatMetricCell(cell, digits, unit) {
  const valText = cell.head === null ? '—' : `${Number(cell.head).toFixed(digits)}${unit}`;
  if (!cell.changed) {
    return `<span>${escapeHtml(valText)}</span>`;
  }
  if (typeof cell.delta === 'number') {
    const sign = cell.delta > 0 ? '+' : '';
    const cls = cell.delta > 0 ? 'delta-pos' : 'delta-neg';
    return `<strong>${escapeHtml(valText)}</strong> <span class="${cls}">(${sign}${cell.delta.toFixed(digits)})</span>`;
  }
  const from = cell.base === null ? 'null' : String(cell.base);
  return `<strong>${escapeHtml(valText)}</strong> <span class="delta-chg">(was ${escapeHtml(from)})</span>`;
}

function formatHz(hz) {
  if (!Number.isFinite(hz) || hz <= 0) return '—';
  if (hz >= 1000) return `${Math.round(hz).toLocaleString('en-US')} ops/s`;
  return `${hz.toFixed(2)} ops/s`;
}

function formatMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  if (ms < 0.1) return `${(ms * 1000).toFixed(2)} µs`;
  if (ms < 1000) return `${ms.toFixed(3)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function renderMetricTable(rows, metrics, includeFlags = false) {
  return `
<div class="table-wrap">
  <table>
    <thead>
      <tr>
        <th>Day</th>
        ${metrics.map((m) => `<th class="num">${escapeHtml(m.label)}</th>`).join('')}
        ${includeFlags ? '<th>Flags</th>' : ''}
      </tr>
    </thead>
    <tbody>
      ${rows
        .map(
          (r) => `<tr>
        <td class="mono">${escapeHtml(r.day)}${r.calibrating ? ' <span class="muted">*</span>' : ''}</td>
        ${metrics.map((m) => `<td class="num">${formatMetricCell(r.cells[m.key], m.digits, m.unit)}</td>`).join('')}
        ${includeFlags ? `<td class="mono">${escapeHtml(r.headFlags.join(', ') || '—')}${r.flagsChanged ? ` ${pill('warn', 'changed')}` : ''}</td>` : ''}
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`;
}

function countDeltasInGroup(rows, metrics) {
  let count = 0;
  for (const r of rows) {
    for (const m of metrics) {
      if (r.cells[m.key]?.changed) count += 1;
    }
  }
  return count;
}

/**
 * Generates the comprehensive `analytics-impact` (`embedded_html`) PR artifact combining
 * full DayRecord simulated-band diffs (base vs head) and base-vs-head Vitest benchmarks.
 *
 * @param {{
 *   baseSnapshotFile?: string,
 *   headSnapshotFile?: string,
 *   benchFiles?: string[],
 *   baseBenchFiles?: string[],
 *   commitSha?: string,
 *   baseSha?: string,
 * }} opts
 */
export function buildAnalyticsReport(opts = {}) {
  const readJson = (file) => {
    if (!file || !existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  };

  const baseSnapshot = readJson(opts.baseSnapshotFile);
  const headSnapshot = readJson(opts.headSnapshotFile);
  const diff = diffSnapshots(baseSnapshot, headSnapshot);
  const notCompared = headSnapshot !== null && !diff.hasBaseline;
  const snapshotMissing = headSnapshot === null;
  const deltaBadge = (count) => (snapshotMissing ? 'no snapshot' : notCompared ? 'not compared' : `${count} Δ`);
  const headBenchmarks = parseBenchReports(opts.benchFiles ?? []);
  const baseBenchmarks = parseBenchReports(opts.baseBenchFiles ?? []);
  const benchCmp = compareBenchmarks(baseBenchmarks, headBenchmarks);

  const coreDeltas = countDeltasInGroup(diff.rows, CORE_METRICS);
  const sleepDeltas = countDeltasInGroup(diff.rows, SLEEP_METRICS);
  const activityDeltas = countDeltasInGroup(diff.rows, ACTIVITY_METRICS);

  const trendCards = [...CORE_METRICS.slice(0, 6), ...SLEEP_METRICS.slice(6, 10)]
    .map((m) => {
      const series = diff.rows.map((r) => r.cells[m.key].head);
      const valid = series.filter((v) => typeof v === 'number');
      const latest = valid.length ? valid[valid.length - 1] : null;
      const maxD = diff.maxAbsDelta[m.key] ?? 0;
      return `<tr>
        <td><strong>${escapeHtml(m.label)}</strong></td>
        <td class="num">${latest === null ? '—' : escapeHtml(`${latest.toFixed(m.digits)}${m.unit}`)}</td>
        <td class="num">${notCompared ? '<span class="muted">not compared</span>' : maxD > 0 ? `<span class="delta-chg">±${maxD.toFixed(m.digits)}${escapeHtml(m.unit)}</span>` : '<span class="delta-zero">unchanged</span>'}</td>
        <td>${sparkline(series)}</td>
      </tr>`;
    })
    .join('');

  const coreHtml = headSnapshot
    ? `
<div class="callout ${notCompared || diff.changedCells > 0 ? 'callout-warn' : 'callout-pass'}">
  ${
    !diff.hasBaseline
      ? `<strong>Head snapshot computed (${diff.dayCount} simulated days, seed ${headSnapshot.seed}).</strong> The values were NOT compared with the base branch, because no base snapshot was produced. See the warning on the workflow run.`
      : diff.changedCells === 0
        ? `<strong>Exact metric parity across all ${ALL_METRICS.length} metrics and ${diff.dayCount} simulated days.</strong> Every score, sleep stage, vital, and contribution matches ${escapeHtml((opts.baseSha || '').slice(0, 7) || 'base')}.`
        : `<strong>${diff.changedCells} metric value${diff.changedCells === 1 ? '' : 's'} shifted across ${diff.changedDays} of ${diff.dayCount} simulated days</strong> compared with ${escapeHtml((opts.baseSha || '').slice(0, 7) || 'base')}.`
  }
</div>
<h2>Summary &amp; 10-day trends</h2>
<div class="table-wrap">
  <table>
    <thead><tr><th>Metric</th><th class="num">Latest day</th><th class="num">Max |Δ| vs base</th><th>10-day trend</th></tr></thead>
    <tbody>${trendCards}</tbody>
  </table>
</div>
<h2>Core scores &amp; vitals (seed ${headSnapshot.seed})</h2>
${renderMetricTable(diff.rows, CORE_METRICS, true)}
<p class="muted" style="margin-top:8px;font-size:12px;">* Readiness is calibrating during the initial nights. Computed in ${escapeHtml(formatDuration(headSnapshot.elapsedMs ?? 0))} from ${Number(headSnapshot.samplesSeeded ?? 0).toLocaleString('en-US')} deterministic simulated samples.</p>`
    : '<div class="callout">Simulated physiological snapshot was not generated for this run.</div>';

  const sleepHtml = headSnapshot
    ? `<h2>Sleep need, debt, consistency, HR dip &amp; sleep stages</h2>${renderMetricTable(diff.rows, SLEEP_METRICS)}`
    : '<div class="callout">No sleep snapshot available.</div>';

  const activityHtml = headSnapshot
    ? `<h2>Readiness contributions, activity, stress &amp; wear time</h2>${renderMetricTable(diff.rows, ACTIVITY_METRICS)}`
    : '<div class="callout">No activity snapshot available.</div>';

  const maxMean = Math.max(0.001, ...benchCmp.rows.map((b) => b.meanMs));
  const benchHtml =
    benchCmp.rows.length > 0
      ? `
${
  benchCmp.hasBaseline
    ? `<div class="callout ${benchCmp.regressions > 0 ? 'callout-fail' : benchCmp.improvements > 0 ? 'callout-pass' : ''}">
  <strong>Base vs PR head benchmark comparison:</strong> ${benchCmp.regressions} regression(s) (&gt;10% slower), ${benchCmp.improvements} speedup(s) (&gt;10% faster) across ${benchCmp.rows.length} benchmarks.
</div>`
    : ''
}
<div class="table-wrap">
  <table>
    <thead>
      <tr>
        <th>Benchmark</th>
        <th>Suite</th>
        <th class="num">Throughput</th>
        <th class="num">Mean (head)</th>
        ${benchCmp.hasBaseline ? '<th class="num">Mean (base)</th><th class="num">Latency Δ</th>' : ''}
        <th class="num">p99</th>
        <th class="num">RME</th>
        <th style="width:120px">Latency</th>
      </tr>
    </thead>
    <tbody>
      ${benchCmp.rows
        .map((b) => {
          const deltaCell =
            b.latencyDeltaPct === null
              ? '<span class="muted">—</span>'
              : b.latencyDeltaPct > 10
                ? `<span class="delta-neg">+${b.latencyDeltaPct.toFixed(1)}% slower</span>`
                : b.latencyDeltaPct < -10
                  ? `<span class="delta-pos">${b.latencyDeltaPct.toFixed(1)}% faster</span>`
                  : `<span class="delta-zero">${b.latencyDeltaPct >= 0 ? '+' : ''}${b.latencyDeltaPct.toFixed(1)}%</span>`;
          return `<tr>
        <td><strong>${escapeHtml(b.name)}</strong></td>
        <td class="mono muted">${escapeHtml(b.file)}</td>
        <td class="num">${escapeHtml(formatHz(b.hz))}</td>
        <td class="num">${escapeHtml(formatMs(b.meanMs))}</td>
        ${benchCmp.hasBaseline ? `<td class="num muted">${b.baseMeanMs !== null ? escapeHtml(formatMs(b.baseMeanMs)) : '—'}</td><td class="num">${deltaCell}</td>` : ''}
        <td class="num">${escapeHtml(formatMs(b.p99Ms))}</td>
        <td class="num">±${b.rme.toFixed(1)}%</td>
        <td>${bar((Math.log10(b.meanMs + 1) / Math.log10(maxMean + 1)) * 100, b.latencyDeltaPct !== null && b.latencyDeltaPct > 10 ? 'fail' : 'accent')}</td>
      </tr>`;
        })
        .join('')}
    </tbody>
  </table>
</div>`
      : '<div class="callout">No Vitest benchmarks ran for the packages modified in this pull request.</div>';

  const status = benchCmp.regressions > 0 ? 'fail' : snapshotMissing ? 'info' : notCompared || diff.changedCells > 0 ? 'warn' : 'pass';
  const statusLabel =
    benchCmp.regressions > 0
      ? `${benchCmp.regressions} perf regression(s)`
      : snapshotMissing
        ? 'Snapshot unavailable'
        : notCompared
          ? 'Values NOT compared with base'
          : diff.changedCells > 0
            ? `${diff.changedCells} metric delta${diff.changedCells === 1 ? '' : 's'}`
            : 'No score drift';

  const html = renderHtmlDocument({
    title: 'OpenHoop Analytics & Performance Impact',
    subtitle: `Full ${ALL_METRICS.length}-metric simulated-band scoring diff (base vs PR head) and package benchmarks`,
    status,
    statusLabel,
    commitSha: opts.commitSha,
    cards: [
      {
        label: 'Metrics Tracked',
        value: `${ALL_METRICS.length}`,
        sub: `${diff.dayCount} simulated days (seed ${headSnapshot?.seed ?? 42})`,
        tone: 'info',
      },
      {
        label: 'Score / Vital Deltas',
        value: snapshotMissing || notCompared ? '—' : `${diff.changedCells}`,
        sub: snapshotMissing ? 'Snapshot unavailable' : notCompared ? 'NOT compared with base' : diff.hasBaseline ? `${diff.changedDays} day(s) shifted` : 'No baseline',
        tone: snapshotMissing ? 'neutral' : notCompared || diff.changedCells > 0 ? 'warn' : 'pass',
      },
      {
        label: 'Benchmarks',
        value: `${benchCmp.rows.length}`,
        sub: benchCmp.hasBaseline
          ? `${benchCmp.regressions} slower · ${benchCmp.improvements} faster`
          : [...new Set(benchCmp.rows.map((b) => b.file.split('/')[1]))].join(', ') || 'None',
        tone: benchCmp.regressions > 0 ? 'fail' : benchCmp.improvements > 0 ? 'pass' : 'neutral',
      },
    ],
    sections: [
      {
        id: 'core',
        title: 'Core Scores & Vitals',
        badge: deltaBadge(coreDeltas),
        html: coreHtml,
      },
      {
        id: 'sleep',
        title: 'Sleep Stages & Need',
        badge: deltaBadge(sleepDeltas),
        html: sleepHtml,
      },
      {
        id: 'activity',
        title: 'Drivers, Activity & Stress',
        badge: deltaBadge(activityDeltas),
        html: activityHtml,
      },
      {
        id: 'benchmarks',
        title: 'Benchmarks (Base vs Head)',
        badge: benchCmp.regressions > 0 ? `${benchCmp.regressions} slower` : `${benchCmp.rows.length}`,
        html: benchHtml,
      },
    ],
    footerNote: 'Runs automatically when packages/protocol, packages/analytics, packages/core, or packages/sim change.',
  });

  return {
    name: 'analytics-impact',
    type: 'embedded_html',
    body: html,
    summary: {
      changedCells: diff.changedCells,
      changedDays: diff.changedDays,
      notCompared,
      snapshotMissing,
      benchmarksCount: benchCmp.rows.length,
      benchRegressions: benchCmp.regressions,
    },
  };
}
