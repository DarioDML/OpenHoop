import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAnalyticsReport, compareBenchmarks, diffSnapshots, parseBenchReports } from '../analytics-report.mjs';
import { buildAndroidReport, extractLogcatHighlights, parseJunitXml } from '../android-report.mjs';
import { analyzeExpoExport } from '../bundle-stats.mjs';
import { buildCiReport, classifyDiffImpact, mergeTestReports } from '../ci-report.mjs';
import {
  MAX_ATTACHMENTS,
  publishArtifact,
  publishViaRest,
  sanitizeArtifactName,
  validateArtifactName,
  validateAttachments,
} from '../client.mjs';
import { escapeHtml, formatBytes, formatDuration, sparkline } from '../html.mjs';
import {
  buildIosSimulatorReport,
  buildIosWidgetsReport,
  changedFilesToRouteSlugs,
  parseBandMockLog,
  parseIpaCheckOutput,
  screenSlugOf,
} from '../ios-report.mjs';
import {
  auditArchitecture,
  auditI18n,
  auditPrivacyAndNetwork,
  auditTestGaps,
  runProjectAudit,
} from '../project-audit.mjs';

const tempDirs = [];

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'openhoop-pr-artifacts-'));
  tempDirs.push(dir);
  return dir;
}

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc000000301010018dd8db00000000049454e44ae426082',
  'hex',
);

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('PR artifact client & validation', () => {
  it('validates and sanitizes artifact names according to GitHub API rules', () => {
    expect(validateArtifactName('ci-verification')).toEqual({ ok: true });
    expect(validateArtifactName('iOS Widgets 2.0')).toEqual({ ok: true });
    expect(validateArtifactName('12345').ok).toBe(false);
    expect(validateArtifactName('').ok).toBe(false);
    expect(validateArtifactName('bad/name').ok).toBe(false);
    expect(sanitizeArtifactName('12345')).toBe('artifact-12345');
    expect(sanitizeArtifactName('My Report (v2)!')).toBe('My Report -v2');
  });

  it('publishes embedded_html via REST API with commit_oid and proper headers', async () => {
    let seenUrl = '';
    let seenInit;
    const mockFetch = async (input, init) => {
      seenUrl = String(input);
      seenInit = init;
      return new Response(JSON.stringify({ number: 7, name: 'ci-verification', type: 'embedded_html' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const sha = 'a'.repeat(40);
    const res = await publishViaRest({
      owner: 'DarioDML',
      repo: 'OpenHoop',
      pullNumber: 42,
      name: 'ci-verification',
      type: 'embedded_html',
      body: '<h1>Report</h1>',
      commitOid: sha,
      token: 'test-token',
      fetchImpl: mockFetch,
    });

    expect(seenUrl).toBe('https://api.github.com/repos/DarioDML/OpenHoop/pulls/42/artifacts/ci-verification');
    expect(seenInit?.method).toBe('PUT');
    const parsedBody = JSON.parse(String(seenInit?.body));
    expect(parsedBody).toEqual({ type: 'embedded_html', body: '<h1>Report</h1>', commit_oid: sha });
    expect(res.status).toBe('created');
    expect(res.url).toBe('https://github.com/DarioDML/OpenHoop/pull/42/artifacts/7');
  });

  it('writes local output and metadata cleanly in dry-run mode', async () => {
    const outDir = makeTempDir();
    const res = await publishArtifact({
      name: 'ci-verification',
      type: 'embedded_html',
      body: '<!DOCTYPE html><p>ok</p>',
      commitOid: 'b'.repeat(40),
      dryRun: true,
      outDir,
    });

    expect(res.status).toBe('dry-run');
    expect(readFileSync(join(outDir, 'ci-verification.html'), 'utf8')).toContain('<p>ok</p>');
    const meta = JSON.parse(readFileSync(join(outDir, 'ci-verification.meta.json'), 'utf8'));
    expect(meta.type).toBe('embedded_html');
  });

  it('enforces the 50-attachment limit and skips missing or unsupported files', () => {
    const dir = makeTempDir();
    const files = [];
    for (let i = 0; i < MAX_ATTACHMENTS + 3; i++) {
      const p = join(dir, `img-${i}.png`);
      writeFileSync(p, TINY_PNG);
      files.push(p);
    }
    const badExt = join(dir, 'notes.txt');
    writeFileSync(badExt, 'hello');
    files.push(badExt, join(dir, 'missing.png'));

    const { valid, skipped } = validateAttachments(files);
    expect(valid).toHaveLength(MAX_ATTACHMENTS);
    expect(skipped).toHaveLength(5);
  });
});

describe('HTML helpers', () => {
  it('escapes HTML injection payloads and renders sparklines', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(formatBytes(1_572_864)).toBe('1.50 MB');
    expect(formatDuration(1500)).toBe('1.50 s');
    expect(sparkline([50, 62, 71, 68])).toContain('<polyline');
  });
});

describe('OpenHoop project audit engine', () => {
  it('detects missing keys and placeholder mismatches in EN/NL translations', () => {
    const root = makeTempDir();
    mkdirSync(join(root, 'apps/mobile/src/i18n/sections'), { recursive: true });
    writeFileSync(
      join(root, 'apps/mobile/src/i18n/en.json'),
      JSON.stringify({ greeting: 'Hello {name}', missingNl: 'Only EN' }),
    );
    writeFileSync(
      join(root, 'apps/mobile/src/i18n/nl.json'),
      JSON.stringify({ greeting: 'Hallo {user}', orphanNl: 'Only NL' }),
    );

    const res = auditI18n(root);
    expect(res.filesChecked).toBe(1);
    expect(res.missingInNl).toEqual(['app/core: missingNl']);
    expect(res.missingInEn).toEqual(['app/core: orphanNl']);
    expect(res.placeholderMismatches).toHaveLength(1);
    expect(res.issueCount).toBe(3);
  });

  it('flags direct fetch calls and unknown external hosts outside apps/mobile/src/net', () => {
    const root = makeTempDir();
    mkdirSync(join(root, 'apps/mobile/src/net'), { recursive: true });
    mkdirSync(join(root, 'apps/mobile/src/ui'), { recursive: true });
    writeFileSync(
      join(root, 'apps/mobile/src/net/features.ts'),
      "export const FEATURE_HOSTS = { coach: ['api.anthropic.com'] };",
    );
    writeFileSync(
      join(root, 'apps/mobile/src/ui/Card.tsx'),
      "export async function leak() { return fetch('https://tracker.evil.example/ping'); }",
    );

    const res = auditPrivacyAndNetwork(root, ['apps/mobile/src/ui/Card.tsx']);
    expect(res.allowedHosts).toEqual(['api.anthropic.com']);
    expect(res.findings.some((f) => f.kind === 'direct-network-call')).toBe(true);
    expect(res.findings.some((f) => f.kind === 'external-url' && f.detail.includes('tracker.evil.example'))).toBe(true);
  });

  it('audits real OpenHoop architecture, schema version, and untested source files', () => {
    const arch = auditArchitecture(process.cwd(), []);
    expect(arch.violations).toEqual([]);
    expect(arch.schemaVersion).toBeGreaterThanOrEqual(24);
    expect(arch.appVersion).toBeTruthy();

    const gaps = auditTestGaps([
      { filename: 'packages/analytics/src/hrv.ts', status: 'modified', additions: 40, deletions: 10 },
      { filename: 'packages/analytics/src/sleep.ts', status: 'modified', additions: 15, deletions: 2 },
      { filename: 'packages/analytics/test/hrv.test.ts', status: 'modified', additions: 20, deletions: 0 },
    ]);
    expect(gaps.untestedSourceFiles.map((f) => f.filename)).toEqual(['packages/analytics/src/sleep.ts']);
    expect(gaps.totalAdditions).toBe(75);
  });
});

describe('CI verification report & bundle stats', () => {
  it('merges sharded Vitest/Jest JSON reports, includes OpenHoop audits, and analyzes Expo export', () => {
    const dir = makeTempDir();
    const vitestShard1 = join(dir, 'vitest-1.json');
    const jestShard1 = join(dir, 'jest-1.json');
    const exportDir = join(dir, 'export');
    mkdirSync(join(exportDir, '_expo/static/js/android'), { recursive: true });
    mkdirSync(join(exportDir, '_expo/static/js/ios'), { recursive: true });
    mkdirSync(join(exportDir, 'assets'), { recursive: true });

    writeFileSync(join(exportDir, '_expo/static/js/android/entry-abc.hbc'), Buffer.concat([Buffer.from('c61fbc03c103191f', 'hex'), Buffer.alloc(4096)]));
    writeFileSync(join(exportDir, '_expo/static/js/ios/entry-def.hbc'), Buffer.concat([Buffer.from('c61fbc03c103191f', 'hex'), Buffer.alloc(3072)]));
    writeFileSync(join(exportDir, 'assets/icon.png'), TINY_PNG);

    const bundleStats = analyzeExpoExport(exportDir);
    expect(bundleStats.byPlatform.android).toBe(4104);
    expect(bundleStats.byPlatform.ios).toBe(3080);
    expect(bundleStats.bundles.every((b) => b.hermes)).toBe(true);
    const bundleStatsFile = join(dir, 'bundle-stats.json');
    writeFileSync(bundleStatsFile, JSON.stringify(bundleStats));

    writeFileSync(
      vitestShard1,
      JSON.stringify({
        testResults: [
          {
            name: '/repo/packages/analytics/test/hrv.test.ts',
            status: 'passed',
            startTime: 1000,
            endTime: 1450,
            assertionResults: [{ fullName: 'computes HRV', status: 'passed', duration: 12 }],
          },
        ],
      }),
    );

    writeFileSync(
      jestShard1,
      JSON.stringify({
        testResults: [
          {
            name: '/repo/apps/mobile/__tests__/today.test.tsx',
            status: 'failed',
            startTime: 2000,
            endTime: 2600,
            assertionResults: [
              { fullName: 'renders ring', status: 'passed', duration: 50 },
              { fullName: 'escapes <script>', status: 'failed', duration: 30, failureMessages: ['Expected <ok>'] },
            ],
          },
        ],
      }),
    );

    const merged = mergeTestReports([jestShard1], 'Jest');
    expect(merged.passedTests).toBe(1);
    expect(merged.failedTests).toBe(1);

    const impact = classifyDiffImpact([
      'packages/protocol/src/commands.ts',
      'packages/analytics/src/hrv.ts',
      'apps/mobile/ios-widgets/WidgetViews.swift',
    ]);
    expect(impact.layers.map((l) => l.key)).toEqual(['protocol', 'analytics', 'ios-widgets']);
    expect(impact.cues.length).toBeGreaterThanOrEqual(2);

    const audit = runProjectAudit({
      repoRoot: process.cwd(),
      changedFilesMeta: [
        { filename: 'packages/analytics/src/hrv.ts', status: 'modified', additions: 10, deletions: 2 },
      ],
    });

    const report = buildCiReport({
      vitestFiles: [vitestShard1],
      jestFiles: [jestShard1],
      bundleStatsFile,
      audit,
      changedFiles: ['packages/analytics/src/hrv.ts', 'apps/mobile/src/app/(tabs)/index.tsx'],
      jobs: { 'Lint and typecheck': 'success', 'Mobile tests': 'failure' },
      commitSha: 'c'.repeat(40),
    });

    expect(report.name).toBe('ci-verification');
    expect(report.type).toBe('embedded_html');
    expect(report.summary.overallPass).toBe(false);
    expect(report.summary.failedTests).toBe(1);
    expect(report.body).toContain('Privacy &amp; Permissions');
    expect(report.body).toContain('i18n (EN/NL)');
    expect(report.body).toContain('Expected &lt;ok&gt;');
    expect(report.body).not.toContain('escapes <script>');
  });
});

describe('Analytics impact report', () => {
  it('diffs full DayRecord snapshots and compares base vs head Vitest benchmarks', () => {
    const dir = makeTempDir();
    const base = {
      seed: 42,
      elapsedMs: 1200,
      samplesSeeded: 1000,
      days: [
        {
          day: '2026-06-14',
          readiness: 78.0,
          readinessCalibrating: false,
          load: 42.5,
          sleepScore: 84.0,
          asleepMin: 450,
          inBedMin: 480,
          hrv: 64.2,
          restingHr: 51.0,
          respiratoryRate: 14.2,
          spo2: 97.5,
          skinTempC: 33.4,
          skinTempDevC: 0.1,
          sleepNeedMin: 465,
          sleepDebtMin: 15,
          sleepConsistency: 88,
          sleepRegularity: 90,
          hrDipPct: 12.5,
          stageWakeMin: 20,
          stageLightMin: 240,
          stageDeepMin: 95,
          stageRemMin: 115,
          contribHrv: 0.4,
          contribSleep: 0.3,
          contribRhr: 0.3,
          steps: 9200,
          workoutsCount: 1,
          activeMin: 45,
          stressAvg: 1.2,
          wornHours: 23.8,
          flags: [],
        },
      ],
    };
    const head = {
      ...base,
      days: [{ ...base.days[0], readiness: 80.5, stageDeepMin: 102 }],
    };

    const baseFile = join(dir, 'base.json');
    const headFile = join(dir, 'head.json');
    const baseBenchFile = join(dir, 'base-bench.json');
    const headBenchFile = join(dir, 'head-bench.json');
    writeFileSync(baseFile, JSON.stringify(base));
    writeFileSync(headFile, JSON.stringify(head));

    const mkBench = (mean, hz) =>
      JSON.stringify({
        testResults: [
          {
            name: '/repo/packages/analytics/bench/analytics.bench.ts',
            assertionResults: [
              {
                title: 'respiratory',
                benchmarks: [
                  {
                    name: 'respiratory',
                    tasks: [
                      {
                        name: 'respiratoryRate, 8 h night',
                        latency: { mean, p75: mean * 1.1, p99: mean * 1.3, rme: 4.2, samplesCount: 75 },
                        throughput: { mean: hz },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
    writeFileSync(baseBenchFile, mkBench(20.0, 50.0));
    writeFileSync(headBenchFile, mkBench(25.0, 40.0));

    const diff = diffSnapshots(base, head);
    expect(diff.changedCells).toBe(2);
    expect(diff.rows[0]?.cells.readiness.delta).toBe(2.5);
    expect(diff.rows[0]?.cells.stageDeepMin.delta).toBe(7);

    const cmp = compareBenchmarks(parseBenchReports([baseBenchFile]), parseBenchReports([headBenchFile]));
    expect(cmp.regressions).toBe(1);
    expect(cmp.rows[0]?.latencyDeltaPct).toBeCloseTo(25.0, 1);

    const report = buildAnalyticsReport({
      baseSnapshotFile: baseFile,
      headSnapshotFile: headFile,
      benchFiles: [headBenchFile],
      baseBenchFiles: [baseBenchFile],
      commitSha: 'd'.repeat(40),
      baseSha: 'e'.repeat(40),
    });
    expect(report.name).toBe('analytics-impact');
    expect(report.summary.changedCells).toBe(2);
    expect(report.summary.benchRegressions).toBe(1);
    expect(report.body).toContain('+25.0% slower');
    expect(report.body).toContain('Sleep Stages &amp; Need');
  });

  it('says the values were not compared when there is no base snapshot', () => {
    const dir = makeTempDir();
    const headFile = join(dir, 'head.json');
    writeFileSync(headFile, JSON.stringify({ seed: 42, days: [{ day: '2026-06-14', readiness: 78, flags: [] }] }));
    const emptyFile = join(dir, 'empty.json');
    writeFileSync(emptyFile, JSON.stringify({ seed: 42, days: [] }));

    for (const baseSnapshotFile of [undefined, join(dir, 'missing.json'), emptyFile]) {
      const report = buildAnalyticsReport({ baseSnapshotFile, headSnapshotFile: headFile });
      expect(report.summary.notCompared).toBe(true);
      expect(report.body).toContain('NOT compared');
      expect(report.body).not.toContain('0 Δ');
      expect(report.body).not.toContain('No score drift');
      expect(report.body).not.toContain('unchanged');
    }
  });

  it('does not warn when the change needed no snapshot at all', () => {
    const report = buildAnalyticsReport({});
    expect(report.summary.notCompared).toBe(false);
    expect(report.body).not.toContain('NOT compared');
  });

  it('does not claim unchanged values when the snapshot of the change is missing', () => {
    const dir = makeTempDir();
    const baseFile = join(dir, 'base.json');
    writeFileSync(baseFile, JSON.stringify({ seed: 42, days: [{ day: '2026-06-14', readiness: 78, flags: [] }] }));

    for (const opts of [{}, { headSnapshotFile: join(dir, 'missing.json') }, { baseSnapshotFile: baseFile }]) {
      const report = buildAnalyticsReport(opts);
      expect(report.summary.snapshotMissing).toBe(true);
      expect(report.body).toContain('Snapshot unavailable');
      expect(report.body).not.toContain('No score drift');
      expect(report.body).not.toContain('0 Δ');
    }
  });
});

describe('Android & iOS visual reports', () => {
  it('parses JUnit XML, logcat highlights, and builds Android report with permissions & screenshot', () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, 'junit'), { recursive: true });
    writeFileSync(
      join(dir, 'apk-size.json'),
      JSON.stringify({
        mainSizeMb: 44.2,
        buzzSizeMb: 1.8,
        warnMb: 70,
        abis: { 'arm64-v8a': 18_500_000, x86_64: 19_200_000 },
        largestEntries: [{ name: 'lib/arm64-v8a/libhermes.so', bytes: 6_400_000 }],
      }),
    );
    writeFileSync(join(dir, 'permissions.txt'), 'Both manifests hold only the permissions they should.');
    writeFileSync(
      join(dir, 'manifest-permissions.json'),
      JSON.stringify({ openhoop: ['android.permission.BLUETOOTH_CONNECT'], buzz: ['app.openhoop.permission.BUZZ'] }),
    );
    writeFileSync(join(dir, 'emulator-status.json'), JSON.stringify({ passed: true, outcome: 'success' }));
    writeFileSync(join(dir, 'android-emulator.png'), TINY_PNG);
    writeFileSync(
      join(dir, 'logcat.txt'),
      '01-01 12:00:00.000 I ReactNativeJS: OpenHoop ready\n01-01 12:00:01.000 W ReactNativeJS: Warning: deprecated prop\n',
    );
    writeFileSync(
      join(dir, 'junit/TEST-BuzzTest.xml'),
      '<testsuite name="BuzzTest" tests="2" failures="0" time="0.45"><testcase name="connects" time="0.2"/><testcase name="buzzes" time="0.25"/></testsuite>',
    );

    const parsed = parseJunitXml(readFileSync(join(dir, 'junit/TEST-BuzzTest.xml'), 'utf8'));
    expect(parsed[0]?.tests).toBe(2);

    const hl = extractLogcatHighlights(readFileSync(join(dir, 'logcat.txt'), 'utf8'));
    expect(hl.jsWarnings).toHaveLength(1);
    expect(hl.appLines).toHaveLength(1);

    const report = buildAndroidReport({ reportDir: dir, bodyDir: dir, commitSha: 'f'.repeat(40) });
    expect(report.name).toBe('android-build');
    expect(report.attachments).toHaveLength(1);
    expect(report.body).toContain('44.2 MB');
    expect(report.body).toContain('android.permission.BLUETOOTH_CONNECT');
    expect(report.body).toContain('React Native JS warnings (1)');
  });

  it('builds iOS widgets, parses IPA checks & BLE band logs, and respects 50-attachment cap', () => {
    const dir = makeTempDir();
    const widgetsDir = join(dir, 'ios-widgets');
    mkdirSync(widgetsDir, { recursive: true });
    for (const name of [
      'small-iphone-light-readiness.png',
      'small-iphone-dark-readiness.png',
      'large-iphone-light-readiness.png',
      'large-iphone-dark-readiness.png',
      'lock-circular.png',
    ]) {
      writeFileSync(join(widgetsDir, name), TINY_PNG);
    }

    const widgetsReport = buildIosWidgetsReport({ widgetsDir, workDir: dir, bodyDir: dir, commitSha: '1'.repeat(40) });
    expect(widgetsReport?.name).toBe('ios-widgets');
    expect(widgetsReport?.attachments).toHaveLength(5);

    const ipaParsed = parseIpaCheckOutput('ok  bundle id is app.openhoop.mobile\nFAIL plain http is not allowed\nIPA size: 32.4 MB, 120 files\n');
    expect(ipaParsed.passedCount).toBe(1);
    expect(ipaParsed.failedCount).toBe(1);
    expect(ipaParsed.sizeSummary).toContain('32.4 MB');

    const bandParsed = parseBandMockLog('simulated band ready\nwrite 01\nwrite 02\n');
    expect(bandParsed.connected).toBe(true);
    expect(bandParsed.writes).toBe(2);

    expect(changedFilesToRouteSlugs(['apps/mobile/src/app/(tabs)/index.tsx', 'apps/mobile/src/app/sleep/edit.tsx'])).toEqual([
      'today',
      'sleep-edit',
    ]);
    expect(screenSlugOf('105-sleep-edit.png')).toBe('sleep-edit');

    const suitesDir = join(dir, 'ios-suites');
    const largeDir = join(suitesDir, 'ios-screens-large');
    const smallDir = join(suitesDir, 'ios-screens-small');
    const bandDir = join(suitesDir, 'ios-band');
    const ipaDir = join(suitesDir, 'ios-ipa-check');
    mkdirSync(largeDir, { recursive: true });
    mkdirSync(smallDir, { recursive: true });
    mkdirSync(bandDir, { recursive: true });
    mkdirSync(ipaDir, { recursive: true });
    writeFileSync(join(largeDir, 'routes.xml'), '<testsuite name="routes" tests="2" failures="0" time="12.5"><testcase name="routes" time="12.5"/></testsuite>');
    writeFileSync(join(smallDir, 'routes.xml'), '<testsuite name="routes" tests="2" failures="0" time="14.1"><testcase name="routes" time="14.1"/></testsuite>');
    writeFileSync(join(bandDir, 'band.log'), 'simulated band listening\nwrite frame1\nwrite frame2\n');
    writeFileSync(join(ipaDir, 'ipa-check.txt'), 'ok  bundle id is app.openhoop.mobile\nIPA size: 31.0 MB, 110 files\n');
    writeFileSync(join(largeDir, '100-today.png'), TINY_PNG);
    writeFileSync(join(smallDir, '100-today.png'), TINY_PNG);
    writeFileSync(join(largeDir, '105-sleep-edit.png'), TINY_PNG);
    writeFileSync(join(smallDir, '105-sleep-edit.png'), TINY_PNG);

    const simReport = buildIosSimulatorReport({
      suitesRootDir: suitesDir,
      changedFiles: ['apps/mobile/src/app/sleep/edit.tsx'],
      workDir: dir,
      bodyDir: dir,
      commitSha: '1'.repeat(40),
    });

    expect(simReport?.name).toBe('ios-simulator');
    expect(simReport?.body).toContain('Screens Touched by This PR');
    expect(simReport?.body).toContain('Simulated Band BLE Sync Telemetry');
    expect(simReport?.body).toContain('Unsigned IPA Audit');
    expect(simReport?.attachments.length ?? 0).toBeLessThanOrEqual(MAX_ATTACHMENTS);
  });
});
