#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { buildAnalyticsReport } from './analytics-report.mjs';
import { buildAndroidReport } from './android-report.mjs';
import { buildCiReport } from './ci-report.mjs';
import { publishArtifact, resolveGithubContext, writeStepSummary } from './client.mjs';
import { buildIosSimulatorReport, buildIosWidgetsReport } from './ios-report.mjs';
import { runProjectAudit } from './project-audit.mjs';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  const multi = new Set(['attach', 'bench', 'base-bench', 'vitest', 'jest', 'job']);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const eqIdx = arg.indexOf('=');
    const key = eqIdx === -1 ? arg.slice(2) : arg.slice(2, eqIdx);
    let val;
    if (eqIdx !== -1) {
      val = arg.slice(eqIdx + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      val = argv[++i];
    } else {
      val = true;
    }

    if (multi.has(key)) {
      const existing = Array.isArray(flags[key]) ? flags[key] : [];
      existing.push(String(val));
      flags[key] = existing;
    } else {
      flags[key] = val;
    }
  }
  return { command: positionals[0] || 'help', rest: positionals.slice(1), flags };
}

function readChangedFiles(filePath) {
  if (!filePath || !existsSync(filePath)) return [];
  return readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function parseJobs(list) {
  const jobs = {};
  for (const entry of list ?? []) {
    const idx = entry.indexOf('=');
    if (idx > 0) jobs[entry.slice(0, idx)] = entry.slice(idx + 1);
  }
  return jobs;
}

function printHelp() {
  console.log(`OpenHoop Pull Request Artifacts CLI

Usage:
  npm run pr-artifact -- <command> [options]

Commands:
  ci             Build & publish the interactive HTML CI Verification report
  analytics      Build & publish the Analytics & Performance Impact HTML report
  android        Build & publish the Android Build & Emulator Markdown report
  ios-widgets    Build & publish the iOS SwiftUI Widgets visual gallery
  ios-simulator  Build & publish the iOS Simulator visual, BLE & IPA report
  audit          Run OpenHoop's privacy, i18n, architecture & dependency audit (JSON)
  publish <file> Publish any local .md or .html file as a PR artifact

Common options:
  --repo <owner/repo>     GitHub repository (defaults to GITHUB_REPOSITORY)
  --pr <number>           Pull request number (defaults to event payload / PR_NUMBER)
  --commit <sha>          Full 40-char commit OID (defaults to PR head SHA)
  --dry-run               Write generated artifacts locally without calling GitHub
  --out <dir>             Directory to save generated artifacts & metadata
  --name <artifact-name>  Override artifact name (for 'publish')
  --attach <file>         Attach image/video to Markdown artifact (repeatable)
`);
}

async function run() {
  const { command, rest, flags } = parseArgs(process.argv.slice(2));
  if (command === 'help' || command === '--help' || flags.help) {
    printHelp();
    return;
  }

  if (command === 'audit') {
    const filesJson = typeof flags['files-json'] === 'string' ? resolve(flags['files-json']) : '';
    const changedFilesMeta =
      filesJson && existsSync(filesJson) ? JSON.parse(readFileSync(filesJson, 'utf8')) : [];
    const result = runProjectAudit({
      repoRoot: process.cwd(),
      changedFilesMeta,
      baseSha: typeof flags['base-sha'] === 'string' ? flags['base-sha'] : undefined,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  const ctx = resolveGithubContext({
    repo: typeof flags.repo === 'string' ? flags.repo : undefined,
    pullNumber: flags.pr ? Number(flags.pr) : undefined,
    commitOid: typeof flags.commit === 'string' ? flags.commit : undefined,
  });

  const dryRun = Boolean(flags['dry-run']);
  const outDir = typeof flags.out === 'string' ? resolve(flags.out) : undefined;
  const common = {
    owner: ctx.owner,
    repo: ctx.repo,
    pullNumber: ctx.pullNumber,
    commitOid: ctx.commitOid,
    token: ctx.token,
    dryRun,
    outDir,
  };

  const results = [];

  if (command === 'ci') {
    const report = buildCiReport({
      inputDir: typeof flags['input-dir'] === 'string' ? resolve(flags['input-dir']) : undefined,
      vitestFiles: Array.isArray(flags.vitest) ? flags.vitest : undefined,
      jestFiles: Array.isArray(flags.jest) ? flags.jest : undefined,
      bundleStatsFile: typeof flags['bundle-stats'] === 'string' ? resolve(flags['bundle-stats']) : undefined,
      auditFile: typeof flags.audit === 'string' ? resolve(flags.audit) : undefined,
      changedFiles: readChangedFiles(typeof flags['changed-files'] === 'string' ? flags['changed-files'] : ''),
      jobs: parseJobs(Array.isArray(flags.job) ? flags.job : []),
      commitSha: ctx.commitOid,
    });
    const res = await publishArtifact({ ...common, ...report });
    results.push({
      name: res.name,
      type: res.type,
      status: res.status,
      url: res.url,
      detail: `${report.summary.passedTests}/${report.summary.totalTests} tests · i18n ${report.summary.i18nIssues} issues · privacy ${report.summary.privacyWarns} warn`,
    });
  } else if (command === 'analytics') {
    const report = buildAnalyticsReport({
      baseSnapshotFile: typeof flags.base === 'string' ? resolve(flags.base) : undefined,
      headSnapshotFile: typeof flags.head === 'string' ? resolve(flags.head) : undefined,
      benchFiles: Array.isArray(flags.bench) ? flags.bench.map((p) => resolve(p)) : [],
      baseBenchFiles: Array.isArray(flags['base-bench']) ? flags['base-bench'].map((p) => resolve(p)) : [],
      commitSha: ctx.commitOid,
      baseSha: typeof flags['base-sha'] === 'string' ? flags['base-sha'] : undefined,
    });
    const res = await publishArtifact({ ...common, ...report });
    results.push({
      name: res.name,
      type: res.type,
      status: res.status,
      url: res.url,
      detail: `${report.summary.snapshotMissing ? 'snapshot unavailable' : report.summary.notCompared ? 'values NOT compared with base' : `${report.summary.changedCells} metric delta(s)`}, ${report.summary.benchmarksCount} benchmarks (${report.summary.benchRegressions} slower)`,
    });
  } else if (command === 'android') {
    const reportDir = resolve(String(flags['report-dir'] || '.'));
    const bodyDir = outDir || reportDir;
    mkdirSync(bodyDir, { recursive: true });
    const report = buildAndroidReport({ reportDir, commitSha: ctx.commitOid, bodyDir });
    const res = await publishArtifact({ ...common, ...report, bodyDir });
    results.push({
      name: res.name,
      type: res.type,
      status: res.status,
      url: res.url,
      detail: report.summary.hasScreenshot ? 'APK size, permissions, logcat, emulator screenshot' : 'APK size & permissions',
    });
  } else if (command === 'ios-widgets') {
    const widgetsDir = resolve(String(flags['widgets-dir'] || '.'));
    const workDir = outDir || widgetsDir;
    mkdirSync(workDir, { recursive: true });
    const report = buildIosWidgetsReport({ widgetsDir, workDir, bodyDir: workDir, commitSha: ctx.commitOid });
    if (!report) {
      console.log('No iOS widget PNGs found; skipping ios-widgets artifact.');
      return;
    }
    const res = await publishArtifact({ ...common, ...report, bodyDir: workDir });
    results.push({
      name: res.name,
      type: res.type,
      status: res.status,
      url: res.url,
      detail: `${report.summary.widgetCount} SwiftUI widget renders`,
    });
  } else if (command === 'ios-simulator') {
    const suitesRootDir = resolve(String(flags['suites-dir'] || '.'));
    const workDir = outDir || suitesRootDir;
    mkdirSync(workDir, { recursive: true });
    const report = buildIosSimulatorReport({
      suitesRootDir,
      changedFiles: readChangedFiles(typeof flags['changed-files'] === 'string' ? flags['changed-files'] : ''),
      ipaCheckFile: typeof flags['ipa-check'] === 'string' ? resolve(flags['ipa-check']) : undefined,
      workDir,
      bodyDir: workDir,
      commitSha: ctx.commitOid,
    });
    if (!report) {
      console.log('No iOS simulator suite outputs found; skipping ios-simulator artifact.');
      return;
    }
    const res = await publishArtifact({ ...common, ...report, bodyDir: workDir });
    results.push({
      name: res.name,
      type: res.type,
      status: res.status,
      url: res.url,
      detail: `${report.summary.suitesCount} suite(s), ${report.summary.attachedCount} image(s)`,
    });
  } else if (command === 'publish') {
    const filePath = rest[0] || (typeof flags.file === 'string' ? flags.file : '');
    if (!filePath) throw new Error('publish requires a file path: npm run pr-artifact -- publish <file> [--name <name>]');
    const absFile = resolve(filePath);
    const body = readFileSync(absFile, 'utf8');
    const ext = extname(absFile).toLowerCase();
    const type =
      flags.type === 'embedded_html' || flags.type === 'generic'
        ? flags.type
        : ext === '.html' || ext === '.htm'
          ? 'embedded_html'
          : 'generic';
    const name = typeof flags.name === 'string' ? flags.name : basename(absFile, ext);
    const attachments = Array.isArray(flags.attach) ? flags.attach.map((p) => resolve(p)) : [];
    const res = await publishArtifact({
      ...common,
      name,
      type,
      body,
      attachments,
      bodyDir: dirname(absFile),
    });
    results.push({
      name: res.name,
      type: res.type,
      status: res.status,
      url: res.url,
      detail: attachments.length ? `${attachments.length} attachment(s)` : `${Buffer.byteLength(body, 'utf8')} bytes`,
    });
  } else {
    throw new Error(`Unknown command "${command}". Run with --help for usage.`);
  }

  writeStepSummary(results);
  for (const r of results) {
    console.log(`[pr-artifact] ${r.name} (${r.type}): ${r.status}${r.url ? ` -> ${r.url}` : ''}${r.detail ? ` [${r.detail}]` : ''}`);
  }
}

run().catch((err) => {
  console.error(`::warning::PR artifact publish error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
