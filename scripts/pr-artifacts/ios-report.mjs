import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJunitXml } from './android-report.mjs';
import { MAX_ATTACHMENTS } from './client.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTACT_SHEET_SCRIPT = join(HERE, 'contact-sheet.py');

const CORE_SCREEN_SLUGS = [
  'today',
  'sleep',
  'training',
  'health',
  'looking-back',
  'you',
  'stood-out',
  'recovery-metric-hrv',
  '010-sleep',
  '011-training',
  '012-health',
  '013-after-restart',
];

const SUITE_META = {
  smoke: { label: 'Smoke (iPhone 17 Pro, Light, EN)', device: 'iPhone 17 Pro', mode: 'Light · EN · Large' },
  flows: { label: 'Flows (iPhone 17 Pro, Light, EN)', device: 'iPhone 17 Pro', mode: 'Light · EN · Large' },
  'screens-large': { label: 'Screens — Large iPhone (Light, EN)', device: 'iPhone 17 Pro Max', mode: 'Light · EN · Large' },
  'screens-small': { label: 'Screens — Small iPhone (Dark, NL, XXL)', device: 'iPhone SE (3rd gen)', mode: 'Dark · NL · XXL' },
  band: { label: 'Band BLE Mock Sync (iPhone 17, Dark)', device: 'iPhone 17', mode: 'Dark · EN · Simulated band' },
};

function listFiles(dir, ext) {
  if (!dir || !existsSync(dir)) return [];
  const out = [];
  const visit = (cur) => {
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && (!ext || entry.name.toLowerCase().endsWith(ext))) out.push(full);
    }
  };
  visit(dir);
  return out.sort();
}

function mdRel(bodyDir, filePath) {
  if (!bodyDir) return `./${basename(filePath)}`;
  const rel = relative(bodyDir, filePath).split(sep).join('/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function makeContactSheets(items, outDir, prefix, { cols = 5, rows = 4, thumbW = 240 } = {}) {
  if (!items.length || !existsSync(CONTACT_SHEET_SCRIPT)) return [];
  mkdirSync(outDir, { recursive: true });
  const manifestPath = join(outDir, `${prefix}-manifest.json`);
  writeFileSync(manifestPath, JSON.stringify(items), 'utf8');

  for (const py of ['python3', 'python']) {
    try {
      const stdout = execFileSync(
        py,
        [
          CONTACT_SHEET_SCRIPT,
          manifestPath,
          '--out-dir',
          outDir,
          '--prefix',
          prefix,
          '--cols',
          String(cols),
          '--rows',
          String(rows),
          '--thumb-w',
          String(thumbW),
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      const parsed = JSON.parse(stdout.trim() || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // Try next Python executable or return empty list.
    }
  }
  return [];
}

/**
 * Parses `apps/mobile/scripts/check-ipa.py` stdout into structured pass/fail check entries.
 * @param {string} text
 */
export function parseIpaCheckOutput(text) {
  const checks = [];
  let sizeSummary = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(ok|FAIL)\s+(.+)$/);
    if (m) {
      checks.push({ passed: m[1] === 'ok', description: m[2].trim() });
    } else if (line.startsWith('IPA size:')) {
      sizeSummary = line;
    }
  }
  return {
    checks,
    passedCount: checks.filter((c) => c.passed).length,
    failedCount: checks.filter((c) => !c.passed).length,
    sizeSummary,
  };
}

/**
 * Parses `band.log` from the BLE mock suite to extract protocol write/read activity.
 * @param {string} text
 */
export function parseBandMockLog(text) {
  const lines = String(text || '').split(/\r?\n/).filter(Boolean);
  let writes = 0;
  let reads = 0;
  let connected = false;
  for (const line of lines) {
    if (line.startsWith('write')) writes += 1;
    if (line.startsWith('read') || line.startsWith('notify')) reads += 1;
    if (/simulated band|connected|accept/i.test(line)) connected = true;
  }
  return { totalLines: lines.length, writes, reads, connected, tail: lines.slice(-15) };
}

/**
 * Extracts a normalized route slug from a Maestro route screenshot filename.
 * @param {string} filename
 */
export function screenSlugOf(filename) {
  const stem = basename(filename, '.png');
  return stem.replace(/^\d{3}-/, '');
}

/**
 * Maps changed `apps/mobile/src/app/**` files to Maestro route screenshot slugs.
 * @param {string[]} changedFiles
 * @returns {string[]}
 */
export function changedFilesToRouteSlugs(changedFiles) {
  const slugs = new Set();
  for (const raw of changedFiles ?? []) {
    const file = raw.trim().replace(/\\/g, '/');
    const m = file.match(/^apps\/mobile\/src\/app\/(.+)\.tsx$/);
    if (!m) continue;
    let route = m[1];
    if (route.endsWith('_layout')) continue;
    route = route.replace(/\([^)]+\)\//g, '').replace(/(^|\/)index$/, '');
    if (route === 'day/[day]') {
      slugs.add('day-');
      continue;
    }
    if (route === 'health/vital/[vital]') {
      slugs.add('health-vital-');
      continue;
    }
    if (route === 'recovery/metric/[metric]') {
      slugs.add('recovery-metric-hrv');
      continue;
    }
    const slug = route === '' ? 'today' : route.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    slugs.add(slug);
  }
  return [...slugs];
}

function matchesSlug(screenSlug, targetSlugs) {
  const lower = screenSlug.toLowerCase();
  return targetSlugs.some((t) => (t.endsWith('-') ? lower.startsWith(t) : lower === t));
}

/**
 * Generates the `ios-widgets` Markdown PR artifact displaying all SwiftUI-rendered widgets.
 */
export function buildIosWidgetsReport({ widgetsDir, workDir, bodyDir, commitSha }) {
  const pngs = listFiles(widgetsDir, '.png');
  if (pngs.length === 0) return null;

  const byName = new Map(pngs.map((p) => [basename(p), p]));
  const widgets = new Set();
  const lockScreens = [];

  for (const file of pngs) {
    const name = basename(file);
    if (name.startsWith('lock-')) {
      lockScreens.push(file);
      continue;
    }
    const m = name.match(/^(small-iphone|large-iphone)-(light|dark)-(.+)\.png$/);
    if (m) widgets.add(m[3]);
  }

  const orderedWidgets = [...widgets].sort();
  const lines = [
    '# iOS SwiftUI Widgets',
    '',
    `Rendered directly from OpenHoop's real widget payload and SwiftUI views (${pngs.length} PNGs)${commitSha ? ` at \`${commitSha.slice(0, 7)}\`` : ''}.`,
    '',
  ];

  const attachments = [];
  const effectiveBodyDir = bodyDir || workDir || widgetsDir;

  if (pngs.length <= MAX_ATTACHMENTS) {
    for (const sizeKey of ['small-iphone', 'large-iphone']) {
      const heading = sizeKey === 'small-iphone' ? 'Small iPhone' : 'Large iPhone';
      lines.push(`## ${heading}`, '', '| Widget | Light | Dark |', '| --- | :---: | :---: |');
      for (const w of orderedWidgets) {
        const lightFile = byName.get(`${sizeKey}-light-${w}.png`);
        const darkFile = byName.get(`${sizeKey}-dark-${w}.png`);
        const lightCell = lightFile ? `![${sizeKey} light ${w}](${mdRel(effectiveBodyDir, lightFile)})` : '—';
        const darkCell = darkFile ? `![${sizeKey} dark ${w}](${mdRel(effectiveBodyDir, darkFile)})` : '—';
        if (lightFile) attachments.push(lightFile);
        if (darkFile) attachments.push(darkFile);
        lines.push(`| \`${w}\` | ${lightCell} | ${darkCell} |`);
      }
      lines.push('');
    }

    if (lockScreens.length > 0) {
      lines.push('## Lock Screen Widgets', '', '| Widget | Preview |', '| --- | :---: |');
      for (const file of lockScreens) {
        attachments.push(file);
        const label = basename(file, '.png');
        lines.push(`| \`${label}\` | ![${label}](${mdRel(effectiveBodyDir, file)}) |`);
      }
      lines.push('');
    }
  } else {
    const sheetDir = join(workDir || widgetsDir, 'widget-sheets');
    const sheets = makeContactSheets(
      pngs.map((p) => ({ path: p, label: basename(p, '.png') })),
      sheetDir,
      'widgets',
      { cols: 4, rows: 4, thumbW: 320 },
    );
    for (const s of sheets.slice(0, MAX_ATTACHMENTS)) {
      attachments.push(s.path);
      lines.push(`![iOS widget contact sheet](${mdRel(effectiveBodyDir, s.path)})`, '');
    }
  }

  return {
    name: 'ios-widgets',
    type: 'generic',
    body: lines.join('\n'),
    attachments,
    summary: {
      widgetCount: pngs.length,
      attachedCount: attachments.length,
    },
  };
}

/**
 * Generates the comprehensive `ios-simulator` Markdown PR artifact covering Maestro suites,
 * BLE mock sync stats, IPA audit checks, crash logs, diff-aware side-by-side route screenshots,
 * and labeled contact sheets for full-ios 177-screen runs.
 */
export function buildIosSimulatorReport({ suitesRootDir, changedFiles = [], ipaCheckFile, workDir, bodyDir, commitSha }) {
  if (!suitesRootDir || !existsSync(suitesRootDir)) return null;

  const entries = readdirSync(suitesRootDir, { withFileTypes: true }).filter((e) => e.isDirectory());
  const suiteDirs = [];
  for (const e of entries) {
    const id = e.name.replace(/^ios-/, '');
    if (id === 'widgets' || id.startsWith('simulator-') || id === 'ipa-check') continue;
    suiteDirs.push({ id, dir: join(suitesRootDir, e.name) });
  }

  const autoIpaFile = ipaCheckFile || join(suitesRootDir, 'ios-ipa-check', 'ipa-check.txt');
  const ipaAudit = autoIpaFile && existsSync(autoIpaFile)
    ? parseIpaCheckOutput(readFileSync(autoIpaFile, 'utf8'))
    : null;

  if (suiteDirs.length === 0 && !ipaAudit) return null;

  suiteDirs.sort((a, b) => a.id.localeCompare(b.id));

  const suiteSummaries = [];
  const failureScreenshots = [];
  const allCrashes = [];
  let bandStats = null;
  const screensBySuite = new Map();

  for (const { id, dir } of suiteDirs) {
    const xmlFiles = listFiles(dir, '.xml');
    const suites = xmlFiles.flatMap((f) => {
      try {
        return parseJunitXml(readFileSync(f, 'utf8'));
      } catch {
        return [];
      }
    });
    const tests = suites.reduce((s, x) => s + x.tests, 0);
    const failures = suites.reduce((s, x) => s + x.failures, 0);
    const duration = suites.reduce((s, x) => s + x.time, 0);
    const failedCases = suites.flatMap((s) => s.cases.filter((c) => c.status === 'failed'));

    const crashDir = join(dir, 'crashes');
    const crashFiles = existsSync(crashDir)
      ? listFiles(crashDir).filter((f) => !basename(f).startsWith('.'))
      : [];
    for (const cf of crashFiles) {
      allCrashes.push({
        suite: id,
        file: basename(cf),
        excerpt: readFileSync(cf, 'utf8').slice(0, 3000),
      });
    }

    const bandLogPath = join(dir, 'band.log');
    if (existsSync(bandLogPath)) {
      bandStats = parseBandMockLog(readFileSync(bandLogPath, 'utf8'));
    }

    const lastPng = join(dir, 'last.png');
    if ((failures > 0 || crashFiles.length > 0) && existsSync(lastPng)) {
      failureScreenshots.push({ suite: id, label: `${id} — last screen before exit`, path: lastPng });
    }

    const pngs = listFiles(dir, '.png').filter((p) => basename(p) !== 'last.png');
    const slugMap = new Map();
    for (const p of pngs) {
      const slug = screenSlugOf(p);
      if (!slugMap.has(slug)) slugMap.set(slug, p);
    }
    screensBySuite.set(id, slugMap);

    suiteSummaries.push({
      id,
      meta: SUITE_META[id] ?? { label: id, device: 'Simulator', mode: '' },
      tests,
      failures,
      duration,
      crashes: crashFiles.length,
      screensCount: slugMap.size,
      failedCases,
    });
  }

  const totalTests = suiteSummaries.reduce((s, x) => s + x.tests, 0);
  const totalFailures = suiteSummaries.reduce((s, x) => s + x.failures, 0);
  const totalCrashes = allCrashes.length;
  const overallFailed = totalFailures > 0 || totalCrashes > 0 || (ipaAudit?.failedCount ?? 0) > 0;
  const effectiveBodyDir = bodyDir || workDir || suitesRootDir;

  const lines = [
    '# iOS Simulator Visual, BLE & IPA Report',
    '',
    `> **Status:** ${overallFailed ? 'Failed' : 'Passed'}${commitSha ? ` · **Commit:** \`${commitSha.slice(0, 7)}\`` : ''} · **Suites:** ${suiteSummaries.length} · **Tests:** ${totalTests - totalFailures}/${totalTests} passed`,
    '',
  ];

  if (suiteSummaries.length > 0) {
    lines.push(
      '## Suite Summary',
      '',
      '| Suite | Configuration | Tests | Failed | Crashes | Screens | Duration |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const s of suiteSummaries) {
      lines.push(
        `| **${s.meta.label}** | ${s.meta.mode || s.meta.device} | ${s.tests} | ${s.failures} | ${s.crashes} | ${s.screensCount} | ${s.duration.toFixed(1)} s |`,
      );
    }
    lines.push('');
  }

  if (bandStats) {
    lines.push(
      '## Simulated Band BLE Sync Telemetry',
      '',
      `- **Mock band connected:** ${bandStats.connected ? 'Yes' : 'No'}`,
      `- **BLE protocol writes:** \`${bandStats.writes}\` · **Log lines:** \`${bandStats.totalLines}\``,
      '',
    );
    if (bandStats.tail.length > 0) {
      lines.push('<details><summary>Latest BLE mock log lines</summary>', '', '```text', bandStats.tail.join('\n'), '```', '</details>', '');
    }
  }

  if (ipaAudit && ipaAudit.checks.length > 0) {
    lines.push(
      '## Unsigned IPA Audit (`check-ipa.py`)',
      '',
      `**${ipaAudit.passedCount}/${ipaAudit.checks.length} checks passed**${ipaAudit.sizeSummary ? ` · ${ipaAudit.sizeSummary}` : ''}.`,
      '',
      `<details${ipaAudit.failedCount > 0 ? ' open' : ''}><summary>Inspect all ${ipaAudit.checks.length} IPA &amp; entitlement checks</summary>`,
      '',
      '| Result | Check |',
      '| :---: | --- |',
      ...ipaAudit.checks.map((c) => `| ${c.passed ? 'PASS' : '**FAIL**'} | ${c.description} |`),
      '',
      '</details>',
      '',
    );
  }

  const attachments = [];
  const attachedSet = new Set();
  const canAttach = (n = 1) => attachments.length + n <= MAX_ATTACHMENTS;
  const addAttachment = (absPath) => {
    if (!absPath || attachedSet.has(absPath) || !canAttach(1)) return false;
    attachedSet.add(absPath);
    attachments.push(absPath);
    return true;
  };

  if (overallFailed) {
    lines.push('## Failures & Crashes', '');
    for (const s of suiteSummaries) {
      for (const fc of s.failedCases) {
        lines.push(`<details open><summary><strong>${s.id}</strong> — <code>${fc.name}</code></summary>`, '', '```text', (fc.failure || '(no message)').slice(0, 3000), '```', '</details>', '');
      }
    }
    for (const cr of allCrashes.slice(0, 5)) {
      lines.push(`<details open><summary>Crash report: <code>${cr.suite}/${cr.file}</code></summary>`, '', '```text', cr.excerpt, '```', '</details>', '');
    }
    if (failureScreenshots.length > 0) {
      lines.push('### Failure screenshots', '');
      for (const fs of failureScreenshots) {
        if (addAttachment(fs.path)) {
          lines.push(`#### ${fs.label}`, '', `![${fs.label}](${mdRel(effectiveBodyDir, fs.path)})`, '');
        }
      }
    }
  }

  const touchedSlugs = changedFilesToRouteSlugs(changedFiles);
  const largeMap = screensBySuite.get('screens-large');
  const smallMap = screensBySuite.get('screens-small');

  if (touchedSlugs.length > 0 && (largeMap || smallMap)) {
    const candidateSlugs = [...new Set([...(largeMap?.keys() ?? []), ...(smallMap?.keys() ?? [])])].filter((slug) =>
      matchesSlug(slug, touchedSlugs),
    );
    if (candidateSlugs.length > 0) {
      lines.push('## Screens Touched by This PR (Side-by-Side)', '');
      lines.push('| Screen | Large iPhone (Light · EN) | Small iPhone (Dark · NL · XXL) |');
      lines.push('| --- | :---: | :---: |');
      for (const slug of candidateSlugs.slice(0, 10)) {
        const lPath = largeMap?.get(slug);
        const sPath = smallMap?.get(slug);
        const need = (lPath ? 1 : 0) + (sPath ? 1 : 0);
        if (!canAttach(need)) break;
        const lCell = lPath && addAttachment(lPath) ? `![${slug} large light](${mdRel(effectiveBodyDir, lPath)})` : '—';
        const sCell = sPath && addAttachment(sPath) ? `![${slug} small dark](${mdRel(effectiveBodyDir, sPath)})` : '—';
        lines.push(`| \`${slug}\` | ${lCell} | ${sCell} |`);
      }
      lines.push('');
    }
  }

  for (const id of ['smoke', 'band', 'flows']) {
    const map = screensBySuite.get(id);
    if (!map || map.size === 0) continue;
    const entriesToShow = [...map.entries()].filter(([, p]) => !attachedSet.has(p));
    if (entriesToShow.length === 0) continue;

    lines.push(`## ${SUITE_META[id]?.label ?? id}`, '');
    const selected = entriesToShow.slice(0, 12);
    const cells = [];
    for (const [slug, path] of selected) {
      if (addAttachment(path)) cells.push({ slug, path });
    }
    if (cells.length > 0) {
      lines.push('| Screen | Preview |', '| --- | :---: |');
      for (const c of cells) {
        lines.push(`| \`${c.slug}\` | ![${c.slug}](${mdRel(effectiveBodyDir, c.path)}) |`);
      }
      lines.push('');
    }
  }

  if (largeMap || smallMap) {
    const coreAvailable = CORE_SCREEN_SLUGS.filter((slug) => largeMap?.has(slug) || smallMap?.has(slug)).filter((slug) => {
      const lPath = largeMap?.get(slug);
      const sPath = smallMap?.get(slug);
      return (lPath && !attachedSet.has(lPath)) || (sPath && !attachedSet.has(sPath));
    });

    const sheetReserve = 20;
    if (coreAvailable.length > 0 && attachments.length < MAX_ATTACHMENTS - sheetReserve) {
      lines.push('## Core Screens (Large Light EN vs Small Dark NL XXL)', '');
      lines.push('| Screen | Large iPhone (Light · EN) | Small iPhone (Dark · NL · XXL) |');
      lines.push('| --- | :---: | :---: |');
      for (const slug of coreAvailable.slice(0, 6)) {
        const lPath = largeMap?.get(slug);
        const sPath = smallMap?.get(slug);
        const need = (lPath && !attachedSet.has(lPath) ? 1 : 0) + (sPath && !attachedSet.has(sPath) ? 1 : 0);
        if (attachments.length + need > MAX_ATTACHMENTS - sheetReserve) break;
        const lCell = lPath && addAttachment(lPath) ? `![${slug} large](${mdRel(effectiveBodyDir, lPath)})` : '—';
        const sCell = sPath && addAttachment(sPath) ? `![${slug} small](${mdRel(effectiveBodyDir, sPath)})` : '—';
        lines.push(`| \`${slug}\` | ${lCell} | ${sCell} |`);
      }
      lines.push('');
    }

    const sheetWorkDir = join(workDir || suitesRootDir, 'contact-sheets');
    for (const [suiteId, map] of [
      ['screens-large', largeMap],
      ['screens-small', smallMap],
    ]) {
      if (!map || map.size === 0) continue;
      const items = [...map.entries()].map(([slug, path]) => ({ path, label: slug }));
      const sheets = makeContactSheets(items, sheetWorkDir, suiteId, { cols: 5, rows: 4, thumbW: 220 });
      if (sheets.length > 0) {
        lines.push(`## All Routes Contact Sheets — ${SUITE_META[suiteId]?.label ?? suiteId} (${items.length} screens)`, '');
        for (let i = 0; i < sheets.length; i++) {
          const sheet = sheets[i];
          if (!addAttachment(sheet.path)) break;
          lines.push(
            `<details${i === 0 ? ' open' : ''}><summary>Sheet ${i + 1}/${sheets.length} (${sheet.count} screens: ${sheet.labels.slice(0, 4).join(', ')}…)</summary>`,
            '',
            `![${suiteId} sheet ${i + 1}](${mdRel(effectiveBodyDir, sheet.path)})`,
            '',
            '</details>',
            '',
          );
        }
      }
    }
  }

  return {
    name: 'ios-simulator',
    type: 'generic',
    body: lines.join('\n'),
    attachments,
    summary: {
      overallFailed,
      suitesCount: suiteSummaries.length,
      totalTests,
      totalFailures,
      totalCrashes,
      attachedCount: attachments.length,
      ipaChecksPassed: ipaAudit?.passedCount ?? 0,
      bandWrites: bandStats?.writes ?? 0,
    },
  };
}
