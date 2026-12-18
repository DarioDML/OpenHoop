import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { formatBytes } from './html.mjs';

function collectFiles(dir, predicate) {
  if (!dir || !existsSync(dir)) return [];
  const out = [];
  const visit = (cur) => {
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && predicate(full, entry.name)) out.push(full);
    }
  };
  visit(dir);
  return out.sort();
}

/**
 * Lightweight JUnit XML parser for Gradle and Maestro XML reports.
 * Handles `<testsuite>` and `<testcase>` elements without external XML dependencies.
 * @param {string} xmlText
 */
export function parseJunitXml(xmlText) {
  const suites = [];
  const suiteRe = /<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g;
  const attr = (attrs, key) => {
    const m = attrs.match(new RegExp(`\\b${key}="([^"]*)"`));
    return m ? m[1] : '';
  };
  const unescapeXml = (s) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');

  let match;
  while ((match = suiteRe.exec(xmlText)) !== null) {
    const [, attrs, body] = match;
    const cases = [];
    const caseRe = /<testcase\b([^>]*)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
    let cm;
    while ((cm = caseRe.exec(body)) !== null) {
      const [, cAttrs, cBody = ''] = cm;
      const failMatch = cBody.match(/<(?:failure|error)\b([^>]*)>([\s\S]*?)<\/(?:failure|error)>/);
      const skipped = /<skipped\b/.test(cBody);
      const failureMsg = failMatch
        ? unescapeXml([attr(failMatch[1], 'message'), failMatch[2].trim()].filter(Boolean).join('\n'))
        : null;
      cases.push({
        name: unescapeXml(attr(cAttrs, 'name') || '(unnamed)'),
        classname: unescapeXml(attr(cAttrs, 'classname')),
        time: Number(attr(cAttrs, 'time') || 0),
        status: failMatch ? 'failed' : skipped ? 'skipped' : 'passed',
        failure: failureMsg,
      });
    }

    const total = Number(attr(attrs, 'tests') || cases.length);
    const failures = Number(attr(attrs, 'failures') || 0) + Number(attr(attrs, 'errors') || 0);
    const skipped = Number(attr(attrs, 'skipped') || 0);
    suites.push({
      name: unescapeXml(attr(attrs, 'name') || 'suite'),
      tests: total,
      failures: failures || cases.filter((c) => c.status === 'failed').length,
      skipped: skipped || cases.filter((c) => c.status === 'skipped').length,
      time: Number(attr(attrs, 'time') || 0),
      cases,
    });
  }

  return suites;
}

/**
 * Extracts React Native JS warnings/errors and OpenHoop highlights from Android logcat output.
 * @param {string} logcatText
 */
export function extractLogcatHighlights(logcatText) {
  if (!logcatText) return { jsErrors: [], jsWarnings: [], appLines: [] };
  const jsErrors = [];
  const jsWarnings = [];
  const appLines = [];

  for (const line of logcatText.split(/\r?\n/)) {
    if (/FATAL EXCEPTION|ReactNativeJS:.*(?:Error|Exception)|ANR in app\.openhoop/i.test(line)) {
      jsErrors.push(line.trim());
    } else if (/ReactNativeJS:.*(?:Warn|Warning|deprecated)/i.test(line)) {
      jsWarnings.push(line.trim());
    } else if (/ReactNativeJS:|OpenHoop/i.test(line)) {
      appLines.push(line.trim());
    }
  }
  return {
    jsErrors: jsErrors.slice(0, 25),
    jsWarnings: jsWarnings.slice(0, 20),
    appLines: appLines.slice(0, 25),
  };
}

/**
 * Generates the comprehensive `android-build` Markdown PR artifact with APK breakdown,
 * declared manifest permissions, Gradle tests, logcat diagnostics, and emulator screenshot.
 *
 * @param {{
 *   reportDir: string,
 *   commitSha?: string,
 *   bodyDir?: string,
 * }} opts
 */
export function buildAndroidReport({ reportDir, commitSha, bodyDir }) {
  const apkMetaPath = join(reportDir, 'apk-size.json');
  const permPath = join(reportDir, 'permissions.txt');
  const manifestPermsPath = join(reportDir, 'manifest-permissions.json');
  const smokeMetaPath = join(reportDir, 'emulator-status.json');
  const screenshotPath =
    collectFiles(reportDir, (_, name) => name === 'android-emulator.png')[0] ?? null;
  const crashLogPath =
    collectFiles(reportDir, (_, name) => name === 'logcat-crash.txt')[0] ?? null;
  const logcatPath =
    collectFiles(reportDir, (_, name) => name === 'logcat.txt')[0] ?? null;
  const junitFiles = collectFiles(reportDir, (full, name) => name.endsWith('.xml') && full.includes('junit'));

  const apkMeta = existsSync(apkMetaPath) ? JSON.parse(readFileSync(apkMetaPath, 'utf8')) : null;
  const permText = existsSync(permPath) ? readFileSync(permPath, 'utf8').trim() : '';
  const manifestPerms = existsSync(manifestPermsPath) ? JSON.parse(readFileSync(manifestPermsPath, 'utf8')) : null;
  const smokeMeta = existsSync(smokeMetaPath) ? JSON.parse(readFileSync(smokeMetaPath, 'utf8')) : null;
  const crashLog = crashLogPath && existsSync(crashLogPath) ? readFileSync(crashLogPath, 'utf8').trim() : '';
  const logcatHighlights = logcatPath && existsSync(logcatPath)
    ? extractLogcatHighlights(readFileSync(logcatPath, 'utf8'))
    : null;

  const gradleSuites = junitFiles.flatMap((f) => {
    try {
      return parseJunitXml(readFileSync(f, 'utf8'));
    } catch {
      return [];
    }
  });

  const totalTests = gradleSuites.reduce((sum, s) => sum + s.tests, 0);
  const failedTests = gradleSuites.reduce((sum, s) => sum + s.failures, 0);
  const gradleFailures = gradleSuites.flatMap((s) => s.cases.filter((c) => c.status === 'failed'));

  const overallFailed =
    failedTests > 0 ||
    smokeMeta?.passed === false ||
    apkMeta?.permissionsPassed === false;

  const lines = [
    '# Android Build & Emulator Check',
    '',
    `> **Status:** ${overallFailed ? 'Failed' : 'Passed'}${commitSha ? ` · **Commit:** \`${commitSha.slice(0, 7)}\`` : ''}`,
    '',
  ];

  if (apkMeta) {
    const mainMb = Number(apkMeta.mainSizeMb ?? (apkMeta.mainBytes || 0) / 1e6);
    const buzzMb = Number(apkMeta.buzzSizeMb ?? (apkMeta.buzzBytes || 0) / 1e6);
    const warnMb = Number(apkMeta.warnMb ?? 70);
    const overBudget = mainMb > warnMb;

    lines.push('## APK Sizes', '');
    lines.push('| Artifact | Size | Status |');
    lines.push('| --- | ---: | --- |');
    lines.push(
      `| \`OpenHoop-android.apk\` | **${mainMb.toFixed(1)} MB** | ${overBudget ? `Above ${warnMb} MB budget` : `Within ${warnMb} MB budget`} |`,
    );
    if (buzzMb > 0) {
      lines.push(`| \`OpenHoop-Buzz-android.apk\` | **${buzzMb.toFixed(2)} MB** | OK |`);
    }
    lines.push('');

    if (apkMeta.abis && Object.keys(apkMeta.abis).length > 0) {
      lines.push('### Native libraries by ABI', '', '| ABI | Compressed size |', '| --- | ---: |');
      for (const [abi, bytes] of Object.entries(apkMeta.abis).sort()) {
        lines.push(`| \`${abi}\` | ${formatBytes(Number(bytes))} |`);
      }
      lines.push('');
    }

    if (Array.isArray(apkMeta.largestEntries) && apkMeta.largestEntries.length > 0) {
      lines.push('<details><summary>Largest APK entries</summary>', '', '| Entry | Compressed size |', '| --- | ---: |');
      for (const entry of apkMeta.largestEntries.slice(0, 12)) {
        lines.push(`| \`${entry.name}\` | ${(Number(entry.bytes) / 1e6).toFixed(2)} MB |`);
      }
      lines.push('', '</details>', '');
    }
  }

  if (permText || manifestPerms) {
    lines.push('## Manifest & Permission Audit', '');
    if (permText) {
      lines.push('```text', permText.slice(0, 2000), '```', '');
    }
    if (manifestPerms) {
      const mainList = Array.isArray(manifestPerms.openhoop) ? manifestPerms.openhoop : [];
      const buzzList = Array.isArray(manifestPerms.buzz) ? manifestPerms.buzz : [];
      lines.push(
        `<details><summary>Declared APK permissions (OpenHoop: ${mainList.length}, Buzz add-on: ${buzzList.length})</summary>`,
        '',
        '```text',
        `OpenHoop (${mainList.length}):`,
        ...(mainList.length ? mainList : ['(none)']),
        '',
        `OpenHoop Buzz add-on (${buzzList.length}):`,
        ...(buzzList.length ? buzzList : ['(none)']),
        '```',
        '</details>',
        '',
      );
    }
  }

  if (gradleSuites.length > 0) {
    lines.push('## Phone Buzz & Add-on Unit Tests', '');
    lines.push(`**${totalTests - failedTests}/${totalTests} passed** across ${gradleSuites.length} Gradle suite${gradleSuites.length === 1 ? '' : 's'}.`, '');
    lines.push('| Suite | Tests | Failed | Duration |');
    lines.push('| --- | ---: | ---: | ---: |');
    for (const s of gradleSuites) {
      lines.push(`| \`${s.name}\` | ${s.tests} | ${s.failures} | ${s.time.toFixed(2)} s |`);
    }
    lines.push('');

    if (gradleFailures.length > 0) {
      lines.push('### Failed unit tests', '');
      for (const f of gradleFailures.slice(0, 15)) {
        lines.push(`<details open><summary><code>${f.classname ? `${f.classname}.` : ''}${f.name}</code></summary>`, '', '```text', (f.failure || '').slice(0, 3000), '```', '</details>', '');
      }
    }
  }

  const attachments = [];
  if (smokeMeta || screenshotPath) {
    lines.push('## Emulator Smoke Check (API 34)', '');
    if (smokeMeta) {
      lines.push(
        smokeMeta.passed
          ? 'OpenHoop launched on the Android API 34 emulator and stayed alive for 30 seconds with no fatal or React Native JS exceptions.'
          : `**Emulator smoke check failed:** ${smokeMeta.reason || 'see logcat excerpt below.'}`,
        '',
      );
    }

    if (screenshotPath) {
      attachments.push(screenshotPath);
      const refPath = bodyDir
        ? `./${relative(bodyDir, screenshotPath).split(sep).join('/')}`
        : `./${basename(screenshotPath)}`;
      lines.push(`![Android API 34 emulator 30 seconds after launch](${refPath})`, '');
    }

    if (logcatHighlights) {
      if (logcatHighlights.jsErrors.length > 0) {
        lines.push('<details open><summary>Logcat errors / exceptions</summary>', '', '```text', logcatHighlights.jsErrors.join('\n').slice(0, 4000), '```', '</details>', '');
      }
      if (logcatHighlights.jsWarnings.length > 0) {
        lines.push(`<details><summary>React Native JS warnings (${logcatHighlights.jsWarnings.length})</summary>`, '', '```text', logcatHighlights.jsWarnings.join('\n').slice(0, 3000), '```', '</details>', '');
      }
      if (logcatHighlights.appLines.length > 0) {
        lines.push(`<details><summary>OpenHoop startup log lines (${logcatHighlights.appLines.length})</summary>`, '', '```text', logcatHighlights.appLines.join('\n').slice(0, 3000), '```', '</details>', '');
      }
    }

    if (crashLog && (!smokeMeta || !smokeMeta.passed)) {
      lines.push('<details open><summary>Crash log excerpt (<code>logcat-crash.txt</code>)</summary>', '', '```text', crashLog.slice(-4000), '```', '</details>', '');
    }
  }

  return {
    name: 'android-build',
    type: 'generic',
    body: lines.join('\n'),
    attachments,
    summary: {
      overallFailed,
      totalTests,
      failedTests,
      hasScreenshot: attachments.length > 0,
      jsWarningsCount: logcatHighlights?.jsWarnings.length ?? 0,
    },
  };
}
