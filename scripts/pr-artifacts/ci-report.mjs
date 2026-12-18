import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { bar, escapeHtml, formatBytes, formatDuration, pill, renderHtmlDocument } from './html.mjs';

const LAYER_RULES = [
  { key: 'protocol', label: 'BLE Protocol', match: (f) => f.startsWith('packages/protocol/'), attention: 'Wire protocol / command safety' },
  { key: 'analytics', label: 'Analytics', match: (f) => f.startsWith('packages/analytics/'), attention: 'Physiological metrics & scoring' },
  { key: 'core', label: 'Core & Storage', match: (f) => f.startsWith('packages/core/'), attention: 'Sync engine / DB schema / pipeline' },
  { key: 'sim', label: 'Simulated Band', match: (f) => f.startsWith('packages/sim/') },
  { key: 'ble-node', label: 'Node BLE', match: (f) => f.startsWith('packages/ble-node/') },
  { key: 'cli', label: 'CLI', match: (f) => f.startsWith('apps/cli/') },
  { key: 'ios-widgets', label: 'iOS Widgets', match: (f) => f.startsWith('apps/mobile/ios-widgets/'), attention: 'SwiftUI widget extension' },
  { key: 'buzz-addon', label: 'Buzz Add-on', match: (f) => f.startsWith('apps/mobile/buzz-addon/'), attention: 'Android notification add-on' },
  { key: 'native', label: 'Mobile Native / Plugins', match: (f) => /^apps\/mobile\/(plugins|modules|app\.json|app\.config\.ts)\b/.test(f), attention: 'Permissions / native config' },
  { key: 'i18n', label: 'Translations (EN/NL)', match: (f) => /^apps\/mobile\/(src\/i18n|locales)\//.test(f), attention: 'Bilingual copy parity' },
  { key: 'mobile', label: 'Mobile App', match: (f) => f.startsWith('apps/mobile/') },
  { key: 'ci', label: 'CI & Tooling', match: (f) => f.startsWith('.github/') || f.startsWith('scripts/') },
  { key: 'docs', label: 'Docs & Assets', match: (f) => f.startsWith('docs/') || f.startsWith('assets/') || f.endsWith('.md') },
];

const SENSITIVE_PATTERNS = [
  { re: /^apps\/mobile\/(app\.json|app\.config\.ts|plugins\/|modules\/|buzz-addon\/)/, note: 'Native config, entitlements, or Android permissions touched — App builds & manifest audits apply.' },
  { re: /^packages\/protocol\/src\/(commands|lock|framing|decode|encode)/, note: 'Band protocol / safety lock code touched — verify command safety and frame decoding.' },
  { re: /^packages\/core\/src\/store\/migrations/, note: 'Database schema migration touched — verify backward compatibility and encrypted backup restore.' },
  { re: /^apps\/mobile\/src\/net\//, note: 'Network gate touched — verify default-off privacy guarantees in PRIVACY.md.' },
  { re: /^(PRIVACY\.md|SECURITY\.md|LEGAL\.md)/, note: 'Privacy, security, or legal policy documentation updated.' },
  { re: /^packages\/(analytics|core\/src\/day|core\/src\/pipeline)/, note: 'Metric calculation or pipeline touched — inspect the Analytics Impact artifact for score deltas.' },
];

function normalizePath(rawPath) {
  const norm = String(rawPath || '').replace(/\\/g, '/');
  const markers = ['packages/', 'apps/', 'scripts/'];
  for (const m of markers) {
    const idx = norm.indexOf(m);
    if (idx !== -1) return norm.slice(idx);
  }
  return norm.split('/').slice(-3).join('/');
}

function packageOfFile(filePath) {
  const norm = normalizePath(filePath);
  const match = norm.match(/^((?:packages|apps)\/[^/]+)/);
  if (match) return match[1];
  if (norm.startsWith('scripts/')) return 'scripts';
  return 'root';
}

function collectFiles(rootDir, ext, matcher) {
  if (!rootDir || !existsSync(rootDir)) return [];
  const out = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile() && entry.name.endsWith(ext)) {
        const rel = relative(rootDir, full).split(sep).join('/');
        if (!matcher || matcher(rel, entry.name)) out.push(full);
      }
    }
  };
  visit(rootDir);
  return out.sort();
}

/**
 * Parses and merges multiple Vitest or Jest JSON report files (e.g. from sharded CI jobs).
 * @param {string[]} files
 * @param {string} suiteLabel
 */
export function mergeTestReports(files, suiteLabel) {
  let totalTests = 0;
  let passedTests = 0;
  let failedTests = 0;
  let skippedTests = 0;
  let totalFiles = 0;
  let failedFiles = 0;
  let totalDurationMs = 0;

  const testFiles = [];
  const failures = [];
  const byPackage = new Map();

  for (const file of files) {
    let report;
    try {
      report = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const results = Array.isArray(report?.testResults) ? report.testResults : [];
    for (const tr of results) {
      const relFile = normalizePath(tr.name);
      const pkg = packageOfFile(relFile);
      const assertions = Array.isArray(tr.assertionResults) ? tr.assertionResults : [];
      const durationMs =
        typeof tr.endTime === 'number' && typeof tr.startTime === 'number' && tr.endTime >= tr.startTime
          ? tr.endTime - tr.startTime
          : assertions.reduce((sum, a) => sum + (Number(a.duration) || 0), 0);

      let fPassed = 0;
      let fFailed = 0;
      let fSkipped = 0;

      for (const a of assertions) {
        if (a.status === 'passed') fPassed += 1;
        else if (a.status === 'failed') {
          fFailed += 1;
          failures.push({
            suite: suiteLabel,
            file: relFile,
            name: a.fullName || a.title || '(unnamed test)',
            messages: Array.isArray(a.failureMessages) ? a.failureMessages.map(String) : [],
          });
        } else {
          fSkipped += 1;
        }
      }

      if (tr.status === 'failed' && fFailed === 0) {
        failures.push({
          suite: suiteLabel,
          file: relFile,
          name: `${relFile} (suite error)`,
          messages: tr.message ? [String(tr.message)] : ['Test file failed to load or threw during setup/teardown.'],
        });
      }

      totalFiles += 1;
      if (tr.status === 'failed' || fFailed > 0) failedFiles += 1;
      totalTests += fPassed + fFailed + fSkipped;
      passedTests += fPassed;
      failedTests += fFailed;
      skippedTests += fSkipped;
      totalDurationMs += durationMs;

      testFiles.push({
        file: relFile,
        pkg,
        status: tr.status === 'failed' || fFailed > 0 ? 'failed' : 'passed',
        passed: fPassed,
        failed: fFailed,
        skipped: fSkipped,
        durationMs,
      });

      const entry = byPackage.get(pkg) ?? { pkg, files: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 };
      entry.files += 1;
      entry.passed += fPassed;
      entry.failed += fFailed;
      entry.skipped += fSkipped;
      entry.durationMs += durationMs;
      byPackage.set(pkg, entry);
    }
  }

  testFiles.sort((a, b) => b.durationMs - a.durationMs);
  const packages = [...byPackage.values()].sort((a, b) => b.failed - a.failed || b.passed - a.passed || a.pkg.localeCompare(b.pkg));

  return {
    suiteLabel,
    shardsLoaded: files.length,
    totalFiles,
    failedFiles,
    totalTests,
    passedTests,
    failedTests,
    skippedTests,
    totalDurationMs,
    packages,
    slowestFiles: testFiles.slice(0, 15),
    failures,
  };
}

/**
 * Classifies changed files into OpenHoop architectural layers and attention cues.
 * @param {string[]} changedFiles
 */
export function classifyDiffImpact(changedFiles) {
  const counts = new Map();
  const cues = new Set();

  for (const raw of changedFiles) {
    const file = raw.trim().replace(/\\/g, '/');
    if (!file) continue;

    let matched = false;
    for (const rule of LAYER_RULES) {
      if (rule.match(file)) {
        const current = counts.get(rule.key) ?? { key: rule.key, label: rule.label, files: [], attention: rule.attention };
        current.files.push(file);
        counts.set(rule.key, current);
        matched = true;
        break;
      }
    }
    if (!matched) {
      const current = counts.get('other') ?? { key: 'other', label: 'Repository Root', files: [] };
      current.files.push(file);
      counts.set('other', current);
    }

    for (const pat of SENSITIVE_PATTERNS) {
      if (pat.re.test(file)) cues.add(pat.note);
    }
  }

  const layers = [...counts.values()].sort((a, b) => b.files.length - a.files.length);
  return { totalFiles: changedFiles.filter(Boolean).length, layers, cues: [...cues] };
}

function statusTone(result) {
  if (!result || result === 'skipped') return 'neutral';
  if (result === 'success' || result === 'passed') return 'pass';
  if (result === 'failure' || result === 'failed') return 'fail';
  return 'warn';
}

function renderCheckLogs(logs) {
  if (!logs || logs.length === 0) return '';
  return `
<h2>Static check diagnostics</h2>
${logs
  .map(
    (l) => `<details open>
  <summary>${pill(l.failed ? 'fail' : 'warn', l.label)}</summary>
  <pre>${escapeHtml(l.content.slice(0, 8000))}</pre>
</details>`,
  )
  .join('')}`;
}

function renderPackageTable(tableId, suites) {
  const rows = suites.flatMap((s) =>
    s.packages.map((p) => ({
      runner: s.suiteLabel,
      ...p,
    })),
  );
  if (rows.length === 0) {
    return '<div class="callout">No structured test JSON reports were uploaded for this run.</div>';
  }

  return `
<div class="toolbar">
  <input class="search" type="search" placeholder="Filter packages..." data-filter-target="${escapeHtml(tableId)}">
</div>
<div class="table-wrap">
  <table id="${escapeHtml(tableId)}">
    <thead>
      <tr>
        <th>Package</th>
        <th>Runner</th>
        <th class="num">Files</th>
        <th class="num">Passed</th>
        <th class="num">Failed</th>
        <th class="num">Skipped</th>
        <th class="num">Duration</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${rows
        .map(
          (r) => `<tr>
        <td class="mono">${escapeHtml(r.pkg)}</td>
        <td>${escapeHtml(r.runner)}</td>
        <td class="num">${r.files}</td>
        <td class="num">${r.passed}</td>
        <td class="num">${r.failed > 0 ? `<strong>${r.failed}</strong>` : '0'}</td>
        <td class="num">${r.skipped}</td>
        <td class="num">${escapeHtml(formatDuration(r.durationMs))}</td>
        <td>${pill(r.failed > 0 ? 'fail' : 'pass', r.failed > 0 ? 'failed' : 'passed')}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`;
}

function renderSlowestTable(suites) {
  const files = suites
    .flatMap((s) => s.slowestFiles.map((f) => ({ ...f, runner: s.suiteLabel })))
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 15);
  if (files.length === 0) return '';
  const maxMs = Math.max(1, files[0].durationMs);

  return `
<h2>Slowest test files</h2>
<div class="table-wrap">
  <table>
    <thead>
      <tr>
        <th>Test file</th>
        <th>Runner</th>
        <th class="num">Tests</th>
        <th class="num">Duration</th>
        <th style="width:160px">Share</th>
      </tr>
    </thead>
    <tbody>
      ${files
        .map(
          (f) => `<tr>
        <td class="mono">${escapeHtml(f.file)}</td>
        <td>${escapeHtml(f.runner)}</td>
        <td class="num">${f.passed + f.failed + f.skipped}</td>
        <td class="num">${escapeHtml(formatDuration(f.durationMs))}</td>
        <td>${bar((f.durationMs / maxMs) * 100, f.failed > 0 ? 'fail' : 'accent')}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`;
}

function renderFailures(failures) {
  if (failures.length === 0) {
    return '<div class="callout callout-pass"><strong>All executed tests passed.</strong> Zero failing assertions across workspace and mobile suites.</div>';
  }
  return `
<div class="callout callout-fail"><strong>${failures.length} failing test${failures.length === 1 ? '' : 's'} detected.</strong> Expand any item below to inspect the assertion trace.</div>
${failures
  .slice(0, 40)
  .map(
    (f) => `<details open>
  <summary>${pill('fail', f.suite)} <span class="mono">${escapeHtml(f.file)}</span> — ${escapeHtml(f.name)}</summary>
  <pre>${escapeHtml(f.messages.join('\n\n').slice(0, 6000) || '(no error stack captured)')}</pre>
</details>`,
  )
  .join('')}`;
}

function renderPrivacyPanel(privacy) {
  if (!privacy) {
    return '<div class="callout">Privacy &amp; network-gate audit data was not collected for this run.</div>';
  }
  const warnCount = (privacy.findings ?? []).filter((f) => f.severity === 'warn').length;
  const infoCount = (privacy.findings ?? []).length - warnCount;
  const perms = privacy.appPermissions;

  return `
<div class="callout ${warnCount > 0 ? 'callout-warn' : 'callout-pass'}">
  ${
    warnCount > 0
      ? `<strong>${warnCount} direct network call${warnCount === 1 ? '' : 's'} found outside <code>apps/mobile/src/net/</code></strong> (${privacy.filesScanned} changed source files scanned). Verify all network traffic stays gated behind user opt-in.`
      : `<strong>Network gate respected across ${privacy.filesScanned} scanned source file${privacy.filesScanned === 1 ? '' : 's'}.</strong>${infoCount > 0 ? ` (${infoCount} external URL mention${infoCount === 1 ? '' : 's'} noted below for review.)` : ''}`
  }
</div>
${
  (privacy.touchedConfigFiles ?? []).length > 0
    ? `<div class="callout callout-warn"><strong>Privacy / native config files modified:</strong> <span class="mono">${escapeHtml(privacy.touchedConfigFiles.join(', '))}</span></div>`
    : ''
}
${
  (privacy.findings ?? []).length > 0
    ? `<h2>Scan findings</h2>
<div class="table-wrap">
  <table>
    <thead><tr><th>Severity</th><th>Kind</th><th>Location</th><th>Detail</th></tr></thead>
    <tbody>
      ${privacy.findings
        .map(
          (f) => `<tr>
        <td>${pill(f.severity === 'warn' ? 'warn' : 'info', f.severity)}</td>
        <td class="mono">${escapeHtml(f.kind)}</td>
        <td class="mono">${escapeHtml(f.file)}:${f.line}</td>
        <td class="mono">${escapeHtml(f.detail)}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`
    : ''
}
<h2>Authoritative allowed network hosts (<code>FEATURE_HOSTS</code>)</h2>
<div class="card">
  ${(privacy.allowedHosts ?? []).map((h) => `<span class="pill pill-info mono" style="margin:2px 4px 2px 0">${escapeHtml(h)}</span>`).join('') || '<span class="muted">None detected</span>'}
</div>
${
  perms
    ? `<h2>Mobile permissions &amp; entitlements snapshot (<code>app.json</code>)</h2>
<div class="kpi-grid">
  <div class="kpi-card"><div class="kpi-label">Android Permissions</div><div class="kpi-value">${perms.androidPermissions.length}</div><div class="kpi-sub">allowBackup=${String(perms.androidAllowBackup)}</div></div>
  <div class="kpi-card"><div class="kpi-label">Android Blocked</div><div class="kpi-value">${perms.androidBlockedPermissions.length}</div><div class="kpi-sub">explicitly stripped</div></div>
  <div class="kpi-card"><div class="kpi-label">iOS Background Modes</div><div class="kpi-value">${perms.iosBackgroundModes.length}</div><div class="kpi-sub">${escapeHtml(perms.iosBackgroundModes.join(', '))}</div></div>
  <div class="kpi-card"><div class="kpi-label">iOS Entitlements</div><div class="kpi-value">${perms.iosEntitlements.length}</div><div class="kpi-sub">HealthKit &amp; App Group</div></div>
</div>
<details>
  <summary>Inspect declared &amp; blocked permissions</summary>
  <pre>Android allowed (${perms.androidPermissions.length}):\n${escapeHtml(perms.androidPermissions.join('\n'))}\n\nAndroid blocked (${perms.androidBlockedPermissions.length}):\n${escapeHtml(perms.androidBlockedPermissions.join('\n'))}\n\niOS entitlements (${perms.iosEntitlements.length}):\n${escapeHtml(perms.iosEntitlements.join('\n'))}</pre>
</details>`
    : ''
}`;
}

function renderI18nPanel(i18n) {
  if (!i18n) {
    return '<div class="callout">EN ↔ NL translation audit data was not collected for this run.</div>';
  }
  const ok = i18n.issueCount === 0;
  return `
<div class="callout ${ok ? 'callout-pass' : 'callout-fail'}">
  ${
    ok
      ? `<strong>100% EN ↔ NL parity across ${i18n.filesChecked} translation pairs (${i18n.totalEnKeys.toLocaleString('en-US')} keys).</strong> Zero missing keys, empty values, or placeholder mismatches.`
      : `<strong>${i18n.issueCount} translation parity issue${i18n.issueCount === 1 ? '' : 's'} detected</strong> across ${i18n.filesChecked} file pairs.`
  }
</div>
<div class="kpi-grid">
  <div class="kpi-card"><div class="kpi-label">File Pairs Audited</div><div class="kpi-value">${i18n.filesChecked}</div><div class="kpi-sub">app, sections &amp; native locales</div></div>
  <div class="kpi-card"><div class="kpi-label">English Keys</div><div class="kpi-value">${i18n.totalEnKeys.toLocaleString('en-US')}</div></div>
  <div class="kpi-card"><div class="kpi-label">Dutch Keys</div><div class="kpi-value">${i18n.totalNlKeys.toLocaleString('en-US')}</div></div>
  <div class="kpi-card ${ok ? 'kpi-pass' : 'kpi-fail'}"><div class="kpi-label">Parity Issues</div><div class="kpi-value">${i18n.issueCount}</div><div class="kpi-sub">${i18n.placeholderMismatches.length} placeholder mismatch(es)</div></div>
</div>
${
  i18n.unpairedFiles.length > 0
    ? `<h2>Unpaired translation files</h2><pre>${escapeHtml(i18n.unpairedFiles.map((u) => `${u.label} (missing ${u.missing})`).join('\n'))}</pre>`
    : ''
}
${
  i18n.missingInNl.length > 0
    ? `<details open><summary>Missing in Dutch (${i18n.missingInNl.length})</summary><pre>${escapeHtml(i18n.missingInNl.join('\n'))}</pre></details>`
    : ''
}
${
  i18n.missingInEn.length > 0
    ? `<details open><summary>Missing in English / orphan NL keys (${i18n.missingInEn.length})</summary><pre>${escapeHtml(i18n.missingInEn.join('\n'))}</pre></details>`
    : ''
}
${
  i18n.placeholderMismatches.length > 0
    ? `<h2>Placeholder mismatches</h2>
<div class="table-wrap">
  <table>
    <thead><tr><th>Scope</th><th>Key</th><th>EN placeholders</th><th>NL placeholders</th></tr></thead>
    <tbody>
      ${i18n.placeholderMismatches
        .map(
          (m) => `<tr><td class="mono">${escapeHtml(m.scope)}</td><td class="mono">${escapeHtml(m.key)}</td><td class="mono">${escapeHtml(m.en.join(', ') || '—')}</td><td class="mono">${escapeHtml(m.nl.join(', ') || '—')}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`
    : ''
}
${
  i18n.emptyValues.length > 0
    ? `<details open><summary>Empty translation strings (${i18n.emptyValues.length})</summary><pre>${escapeHtml(i18n.emptyValues.join('\n'))}</pre></details>`
    : ''
}`;
}

function renderBundlePanel(bundleStats) {
  if (!bundleStats) {
    return '<div class="callout">Metro bundle stats were not collected for this run (e.g. mobile bundle step did not complete).</div>';
  }

  const maxBundle = Math.max(1, ...(bundleStats.bundles ?? []).map((b) => b.bytes));
  const maxAsset = Math.max(1, ...(bundleStats.largestAssets ?? []).map((a) => a.bytes));

  return `
<div class="kpi-grid">
  <div class="kpi-card kpi-info">
    <div class="kpi-label">Android JS/Hermes</div>
    <div class="kpi-value">${escapeHtml(formatBytes(bundleStats.byPlatform?.android ?? 0))}</div>
    <div class="kpi-sub">Metro export</div>
  </div>
  <div class="kpi-card kpi-info">
    <div class="kpi-label">iOS JS/Hermes</div>
    <div class="kpi-value">${escapeHtml(formatBytes(bundleStats.byPlatform?.ios ?? 0))}</div>
    <div class="kpi-sub">Metro export</div>
  </div>
  <div class="kpi-card">
    <div class="kpi-label">Static Assets</div>
    <div class="kpi-value">${escapeHtml(formatBytes(bundleStats.assetBytes ?? 0))}</div>
    <div class="kpi-sub">${bundleStats.assetCount ?? 0} files</div>
  </div>
  <div class="kpi-card">
    <div class="kpi-label">Total Export</div>
    <div class="kpi-value">${escapeHtml(formatBytes(bundleStats.totalBytes ?? 0))}</div>
    <div class="kpi-sub">${bundleStats.fileCount ?? 0} files total</div>
  </div>
</div>
<h2>JavaScript bundles</h2>
<div class="table-wrap">
  <table>
    <thead>
      <tr>
        <th>Platform</th>
        <th>Bundle</th>
        <th>Bytecode</th>
        <th class="num">Size</th>
        <th style="width:160px">Relative</th>
      </tr>
    </thead>
    <tbody>
      ${(bundleStats.bundles ?? [])
        .map(
          (b) => `<tr>
        <td>${pill('info', b.platform)}</td>
        <td class="mono">${escapeHtml(b.path)}</td>
        <td>${b.hermes ? pill('pass', 'Hermes') : pill('neutral', 'JS')}</td>
        <td class="num">${escapeHtml(formatBytes(b.bytes))}</td>
        <td>${bar((b.bytes / maxBundle) * 100, 'accent')}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>
${
  (bundleStats.largestAssets ?? []).length > 0
    ? `<h2>Largest exported assets</h2>
<div class="table-wrap">
  <table>
    <thead>
      <tr>
        <th>Asset</th>
        <th class="num">Size</th>
        <th style="width:160px">Relative</th>
      </tr>
    </thead>
    <tbody>
      ${bundleStats.largestAssets
        .map(
          (a) => `<tr>
        <td class="mono">${escapeHtml(a.path)}</td>
        <td class="num">${escapeHtml(formatBytes(a.bytes))}</td>
        <td>${bar((a.bytes / maxAsset) * 100, 'accent')}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`
    : ''
}`;
}

function renderImpactPanel(impact, audit) {
  const diff = audit?.diff;
  const arch = audit?.architecture;
  const deps = audit?.dependencies;

  const archHtml = arch
    ? `<h2>Architecture, Schema &amp; Release State</h2>
<div class="kpi-grid">
  <div class="kpi-card ${arch.violations.length > 0 ? 'kpi-fail' : 'kpi-pass'}">
    <div class="kpi-label">Package Boundaries &amp; Licenses</div>
    <div class="kpi-value">${arch.violations.length === 0 ? 'Clean' : `${arch.violations.length} issue(s)`}</div>
    <div class="kpi-sub">Apache-2.0 packages / GPL-3.0 apps</div>
  </div>
  <div class="kpi-card ${arch.migrationTouched ? 'kpi-warn' : 'kpi-neutral'}">
    <div class="kpi-label">DB Schema Version</div>
    <div class="kpi-value">v${arch.schemaVersion ?? '?'}</div>
    <div class="kpi-sub">${arch.migrationTouched ? 'migrations.ts modified' : 'migrations unchanged'}</div>
  </div>
  <div class="kpi-card ${arch.changelogHasVersion === false ? 'kpi-warn' : 'kpi-neutral'}">
    <div class="kpi-label">App Version</div>
    <div class="kpi-value">${escapeHtml(arch.appVersion ?? '—')}</div>
    <div class="kpi-sub">${arch.changelogHasVersion === true ? 'CHANGELOG section present' : arch.changelogHasVersion === false ? 'No CHANGELOG section yet' : 'n/a'}</div>
  </div>
  ${
    diff
      ? `<div class="kpi-card">
    <div class="kpi-label">Diff Volume</div>
    <div class="kpi-value">+${diff.totalAdditions} / -${diff.totalDeletions}</div>
    <div class="kpi-sub">${diff.changedTestsCount} test file(s) changed</div>
  </div>`
      : ''
  }
</div>
${arch.violations.length > 0 ? `<div class="callout callout-fail"><ul>${arch.violations.map((v) => `<li>${escapeHtml(v)}</li>`).join('')}</ul></div>` : ''}`
    : '';

  const depsHtml =
    deps && deps.changes.length > 0
      ? `<h2>Dependency Changes (${deps.changes.length})</h2>
<div class="table-wrap">
  <table>
    <thead><tr><th>Manifest</th><th>Package</th><th>Change</th><th>Before</th><th>After</th></tr></thead>
    <tbody>
      ${deps.changes
        .map(
          (d) => `<tr>
        <td class="mono">${escapeHtml(d.manifest)}</td>
        <td class="mono"><strong>${escapeHtml(d.name)}</strong></td>
        <td>${pill(d.kind === 'added' ? 'info' : d.kind === 'removed' ? 'warn' : 'neutral', d.kind)}</td>
        <td class="mono">${escapeHtml(d.before ?? '—')}</td>
        <td class="mono">${escapeHtml(d.after ?? '—')}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`
      : '';

  const untestedHtml =
    diff && diff.untestedSourceFiles.length > 0
      ? `<h2>Changed Source Files Without Matching Test Updates (${diff.untestedSourceFiles.length})</h2>
<div class="table-wrap">
  <table>
    <thead><tr><th>Source file</th><th class="num">+Lines</th><th class="num">-Lines</th></tr></thead>
    <tbody>
      ${diff.untestedSourceFiles
        .slice(0, 25)
        .map(
          (u) => `<tr><td class="mono">${escapeHtml(u.filename)}</td><td class="num delta-pos">+${u.additions}</td><td class="num delta-neg">-${u.deletions}</td></tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>`
      : diff && diff.sourceFilesChanged > 0
        ? '<div class="callout callout-pass"><strong>Every changed source file has a corresponding test update in this PR.</strong></div>'
        : '';

  if ((!impact || impact.totalFiles === 0) && !archHtml) {
    return '<div class="callout">No changed file list was supplied for this run.</div>';
  }

  const maxCount = Math.max(1, ...(impact?.layers ?? []).map((l) => l.files.length));
  return `
${archHtml}
${depsHtml}
${untestedHtml}
${impact && impact.cues.length > 0 ? `<div class="callout callout-warn"><strong>Review focus areas</strong><ul>${impact.cues.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul></div>` : ''}
${
  impact && impact.layers.length > 0
    ? `<h2>Changed areas (${impact.totalFiles} files)</h2>
<div class="table-wrap">
  <table>
    <thead>
      <tr>
        <th>Area</th>
        <th class="num">Files</th>
        <th style="width:180px">Distribution</th>
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>
      ${impact.layers
        .map(
          (l) => `<tr>
        <td><strong>${escapeHtml(l.label)}</strong></td>
        <td class="num">${l.files.length}</td>
        <td>${bar((l.files.length / maxCount) * 100, l.attention ? 'warn' : 'accent')}</td>
        <td class="muted">${escapeHtml(l.attention ?? '')}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
</div>
${impact.layers
  .map(
    (l) => `<details${l.files.length <= 8 ? ' open' : ''}>
  <summary>${escapeHtml(l.label)} (${l.files.length})</summary>
  <pre>${escapeHtml(l.files.join('\n'))}</pre>
</details>`,
  )
  .join('')}`
    : ''
}`;
}

/**
 * Generates the comprehensive interactive HTML CI Verification report (`embedded_html`).
 *
 * @param {{
 *   inputDir?: string,
 *   vitestFiles?: string[],
 *   jestFiles?: string[],
 *   bundleStatsFile?: string,
 *   auditFile?: string,
 *   audit?: any,
 *   changedFiles?: string[],
 *   jobs?: Record<string, string>,
 *   commitSha?: string,
 * }} opts
 */
export function buildCiReport(opts = {}) {
  const vitestFiles = opts.vitestFiles ?? collectFiles(opts.inputDir, '.json', (rel) => rel.includes('vitest'));
  const jestFiles = opts.jestFiles ?? collectFiles(opts.inputDir, '.json', (rel) => rel.includes('jest'));

  const loadJson = (path) => {
    if (!path || !existsSync(path) || !statSync(path).isFile()) return null;
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return null;
    }
  };

  const bundleStats = loadJson(opts.bundleStatsFile ?? collectFiles(opts.inputDir, '.json', (rel) => rel.includes('bundle'))[0]);
  const audit = opts.audit ?? loadJson(opts.auditFile ?? collectFiles(opts.inputDir, '.json', (rel) => rel.includes('project-audit'))[0]);

  // Capture any lint/typecheck failure log files uploaded by workspace-checks or mobile-checks
  const logFiles = collectFiles(opts.inputDir, '.log', (rel) => rel.includes('check-log') || rel.includes('lint') || rel.includes('tsc'));
  const checkLogs = logFiles
    .map((f) => {
      const content = readFileSync(f, 'utf8').trim();
      const label = relative(opts.inputDir || '', f).split(sep).join('/');
      return content ? { label, content, failed: true } : null;
    })
    .filter(Boolean);

  const workspace = mergeTestReports(vitestFiles, 'Vitest');
  const mobile = mergeTestReports(jestFiles, 'Jest');
  const suites = [workspace, mobile].filter((s) => s.totalFiles > 0 || s.shardsLoaded > 0);
  const allFailures = [...workspace.failures, ...mobile.failures];
  const totalTests = workspace.totalTests + mobile.totalTests;
  const passedTests = workspace.passedTests + mobile.passedTests;
  const failedTests = workspace.failedTests + mobile.failedTests;
  const skippedTests = workspace.skippedTests + mobile.skippedTests;

  const jobs = opts.jobs ?? {};
  const jobEntries = Object.entries(jobs).filter(([, v]) => Boolean(v));
  const anyJobFailed = jobEntries.some(([, v]) => v === 'failure' || v === 'cancelled' || v === 'timed_out');
  const i18nIssues = audit?.i18n?.issueCount ?? 0;
  const archViolations = audit?.architecture?.violations?.length ?? 0;
  const privacyWarns = (audit?.privacy?.findings ?? []).filter((f) => f.severity === 'warn').length;
  const overallPass =
    !anyJobFailed && failedTests === 0 && workspace.failedFiles === 0 && mobile.failedFiles === 0 && archViolations === 0;

  const impact = classifyDiffImpact(opts.changedFiles ?? []);

  const jobsTableHtml =
    jobEntries.length > 0
      ? `<h2>Workflow checks</h2>
<div class="table-wrap">
  <table>
    <thead><tr><th>Check</th><th>Outcome</th></tr></thead>
    <tbody>
      ${jobEntries
        .map(([name, outcome]) => `<tr><td><strong>${escapeHtml(name)}</strong></td><td>${pill(statusTone(outcome), outcome)}</td></tr>`)
        .join('')}
    </tbody>
  </table>
</div>`
      : '';

  const overviewHtml = `
${renderFailures(allFailures)}
${renderCheckLogs(checkLogs)}
${jobsTableHtml}
<h2>Package breakdown</h2>
${renderPackageTable('pkg-table', suites)}
${renderSlowestTable(suites)}`;

  const sections = [
    {
      id: 'overview',
      title: 'Tests & Checks',
      badge: failedTests > 0 ? `${failedTests} failed` : `${passedTests} passed`,
      html: overviewHtml,
    },
    {
      id: 'privacy',
      title: 'Privacy & Permissions',
      badge: privacyWarns > 0 ? `${privacyWarns} warn` : 'clean',
      html: renderPrivacyPanel(audit?.privacy),
    },
    {
      id: 'i18n',
      title: 'i18n (EN/NL)',
      badge: audit?.i18n ? (i18nIssues === 0 ? `${audit.i18n.totalEnKeys}` : `${i18nIssues} issues`) : 'n/a',
      html: renderI18nPanel(audit?.i18n),
    },
    {
      id: 'bundles',
      title: 'Mobile Bundles',
      badge: bundleStats ? formatBytes(bundleStats.bundleBytes ?? 0) : 'n/a',
      html: renderBundlePanel(bundleStats),
    },
    {
      id: 'impact',
      title: 'PR Impact, Deps & Schema',
      badge: impact.totalFiles ? `${impact.totalFiles} files` : undefined,
      html: renderImpactPanel(impact, audit),
    },
  ];

  const html = renderHtmlDocument({
    title: 'OpenHoop CI Verification',
    subtitle: 'Workspace & mobile tests, privacy/network gate, EN/NL parity, Hermes bundles, dependencies & schema audit',
    status: overallPass ? (privacyWarns > 0 || i18nIssues > 0 ? 'warn' : 'pass') : 'fail',
    statusLabel: overallPass ? (privacyWarns > 0 || i18nIssues > 0 ? 'Passed with notes' : 'All checks passed') : 'Attention needed',
    commitSha: opts.commitSha,
    cards: [
      {
        label: 'Workspace + Mobile Tests',
        value: `${passedTests}/${totalTests}`,
        sub: `${workspace.totalFiles + mobile.totalFiles} files · ${formatDuration(workspace.totalDurationMs + mobile.totalDurationMs)}`,
        tone: failedTests > 0 || workspace.failedFiles > 0 || mobile.failedFiles > 0 ? 'fail' : 'pass',
      },
      {
        label: 'Privacy & Network Gate',
        value: audit?.privacy ? (privacyWarns === 0 ? 'Clean' : `${privacyWarns} warning(s)`) : '—',
        sub: audit?.privacy ? `${audit.privacy.filesScanned} file(s) scanned · ${audit.privacy.allowedHosts.length} allowed hosts` : 'Not collected',
        tone: privacyWarns > 0 ? 'warn' : 'pass',
      },
      {
        label: 'i18n Parity (EN/NL)',
        value: audit?.i18n ? (i18nIssues === 0 ? `${audit.i18n.totalEnKeys.toLocaleString('en-US')} keys` : `${i18nIssues} issue(s)`) : '—',
        sub: audit?.i18n ? `${audit.i18n.filesChecked} translation pairs` : 'Not collected',
        tone: i18nIssues > 0 ? 'fail' : 'pass',
      },
      {
        label: 'JS Bundles (Android / iOS)',
        value: bundleStats
          ? `${formatBytes(bundleStats.byPlatform?.android ?? 0)} / ${formatBytes(bundleStats.byPlatform?.ios ?? 0)}`
          : '—',
        sub: bundleStats ? `${bundleStats.assetCount ?? 0} assets (${formatBytes(bundleStats.assetBytes ?? 0)})` : 'Not collected',
        tone: 'info',
      },
      {
        label: 'Scope & Schema',
        value: impact.totalFiles ? `${impact.totalFiles} files` : '—',
        sub: audit?.architecture?.schemaVersion
          ? `DB v${audit.architecture.schemaVersion} · app ${audit.architecture.appVersion ?? ''}`
          : `${skippedTests} skipped tests`,
        tone: impact.cues.length > 0 || archViolations > 0 ? 'warn' : 'neutral',
      },
    ],
    sections,
    footerNote: 'Published to GitHub Pull Request Artifacts by OpenHoop CI.',
  });

  return {
    name: 'ci-verification',
    type: 'embedded_html',
    body: html,
    summary: {
      overallPass,
      totalTests,
      passedTests,
      failedTests,
      skippedTests,
      changedFiles: impact.totalFiles,
      i18nIssues,
      privacyWarns,
      archViolations,
    },
  };
}
