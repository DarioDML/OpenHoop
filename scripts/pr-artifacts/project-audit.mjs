import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ALLOWED_NON_NETWORK_HOSTS = new Set([
  'www.w3.org',
  'schemas.android.com',
  'localhost',
  '127.0.0.1',
  'example.com',
  'example.org',
  't3.codes',
]);

const ALLOWED_DEP_GRAPH = {
  '@openhoop/protocol': [],
  '@openhoop/analytics': [],
  '@openhoop/core': ['@openhoop/protocol', '@openhoop/analytics'],
  '@openhoop/sim': ['@openhoop/protocol', '@openhoop/core'],
  '@openhoop/ble-node': ['@openhoop/protocol', '@openhoop/core'],
  '@openhoop/cli': ['@openhoop/protocol', '@openhoop/analytics', '@openhoop/core', '@openhoop/sim', '@openhoop/ble-node'],
  '@openhoop/mobile': ['@openhoop/protocol', '@openhoop/analytics', '@openhoop/core', '@openhoop/sim'],
};

function flattenStrings(obj, prefix = '', out = {}) {
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) flattenStrings(v, key, out);
  }
  return out;
}

function extractPlaceholders(text) {
  const found = new Set();
  for (const m of String(text).matchAll(/\{\{?\s*([a-zA-Z0-9_.-]+)\s*\}?\}/g)) {
    found.add(m[1]);
  }
  return [...found].sort();
}

function compareTranslationPair(label, enObj, nlObj) {
  const en = flattenStrings(enObj);
  const nl = flattenStrings(nlObj);
  const enKeys = Object.keys(en);
  const nlKeys = Object.keys(nl);
  const nlSet = new Set(nlKeys);
  const enSet = new Set(enKeys);

  const missingInNl = enKeys.filter((k) => !nlSet.has(k));
  const missingInEn = nlKeys.filter((k) => !enSet.has(k));
  const emptyValues = [];
  const placeholderMismatches = [];

  for (const k of enKeys) {
    if (en[k].trim() === '') emptyValues.push({ lang: 'en', key: k });
    if (nlSet.has(k)) {
      if (nl[k].trim() === '') emptyValues.push({ lang: 'nl', key: k });
      const enPh = extractPlaceholders(en[k]);
      const nlPh = extractPlaceholders(nl[k]);
      if (enPh.join(',') !== nlPh.join(',')) {
        placeholderMismatches.push({ key: k, en: enPh, nl: nlPh });
      }
    }
  }

  return {
    label,
    enCount: enKeys.length,
    nlCount: nlKeys.length,
    missingInNl,
    missingInEn,
    emptyValues,
    placeholderMismatches,
  };
}

/**
 * Audits all EN/NL translation files (app copy, all sections, and native iOS permission locales).
 * @param {string} repoRoot
 */
export function auditI18n(repoRoot) {
  const pairs = [];
  const unpairedFiles = [];

  const addPair = (label, enPath, nlPath) => {
    const hasEn = existsSync(enPath);
    const hasNl = existsSync(nlPath);
    if (!hasEn && !hasNl) return;
    if (!hasEn || !hasNl) {
      unpairedFiles.push({ label, missing: hasEn ? 'nl' : 'en' });
      return;
    }
    try {
      const enJson = JSON.parse(readFileSync(enPath, 'utf8'));
      const nlJson = JSON.parse(readFileSync(nlPath, 'utf8'));
      pairs.push(compareTranslationPair(label, enJson, nlJson));
    } catch {
      unpairedFiles.push({ label, missing: 'invalid-json' });
    }
  };

  addPair('app/core', join(repoRoot, 'apps/mobile/src/i18n/en.json'), join(repoRoot, 'apps/mobile/src/i18n/nl.json'));
  addPair('native/locales', join(repoRoot, 'apps/mobile/locales/en.json'), join(repoRoot, 'apps/mobile/locales/nl.json'));

  const sectionsDir = join(repoRoot, 'apps/mobile/src/i18n/sections');
  if (existsSync(sectionsDir)) {
    const names = readdirSync(sectionsDir);
    const stems = new Set(
      names
        .map((n) => n.match(/^(.+)\.(en|nl)\.json$/)?.[1])
        .filter(Boolean),
    );
    for (const stem of [...stems].sort()) {
      addPair(
        `sections/${stem}`,
        join(sectionsDir, `${stem}.en.json`),
        join(sectionsDir, `${stem}.nl.json`),
      );
    }
  }

  const totalEnKeys = pairs.reduce((s, p) => s + p.enCount, 0);
  const totalNlKeys = pairs.reduce((s, p) => s + p.nlCount, 0);
  const missingInNl = pairs.flatMap((p) => p.missingInNl.map((k) => `${p.label}: ${k}`));
  const missingInEn = pairs.flatMap((p) => p.missingInEn.map((k) => `${p.label}: ${k}`));
  const emptyValues = pairs.flatMap((p) => p.emptyValues.map((e) => `${p.label} [${e.lang}]: ${e.key}`));
  const placeholderMismatches = pairs.flatMap((p) =>
    p.placeholderMismatches.map((m) => ({
      scope: p.label,
      key: m.key,
      en: m.en,
      nl: m.nl,
    })),
  );

  const issueCount =
    unpairedFiles.length + missingInNl.length + missingInEn.length + emptyValues.length + placeholderMismatches.length;

  return {
    filesChecked: pairs.length,
    totalEnKeys,
    totalNlKeys,
    issueCount,
    unpairedFiles,
    missingInNl: missingInNl.slice(0, 50),
    missingInEn: missingInEn.slice(0, 50),
    emptyValues: emptyValues.slice(0, 50),
    placeholderMismatches: placeholderMismatches.slice(0, 50),
  };
}

/**
 * Extracts OpenHoop's allowed network hostnames from `apps/mobile/src/net/features.ts`.
 * @param {string} repoRoot
 */
function loadAllowedNetworkHosts(repoRoot) {
  const file = join(repoRoot, 'apps/mobile/src/net/features.ts');
  const hosts = new Set();
  if (!existsSync(file)) return hosts;
  const text = readFileSync(file, 'utf8');
  const block = text.match(/FEATURE_HOSTS[\s\S]*?=\s*\{([\s\S]*?)\};/);
  if (block) {
    for (const m of block[1].matchAll(/'([a-z0-9.-]+\.[a-z]{2,})'/gi)) {
      hosts.add(m[1].toLowerCase());
    }
  }
  return hosts;
}

/**
 * Audits privacy, network-gate compliance, and native mobile permissions/entitlements.
 * @param {string} repoRoot
 * @param {string[]} changedFiles
 */
export function auditPrivacyAndNetwork(repoRoot, changedFiles = []) {
  const allowedHosts = loadAllowedNetworkHosts(repoRoot);
  const findings = [];

  const targetSourceFiles = changedFiles.filter(
    (f) =>
      /^(packages\/[^/]+\/src|apps\/mobile\/src)\/.*\.(ts|tsx|js|mjs|swift|kt|java)$/.test(f) &&
      !f.includes('__tests__') &&
      !f.includes('.test.') &&
      !f.startsWith('apps/mobile/src/net/'),
  );

  for (const rel of targetSourceFiles) {
    const abs = join(repoRoot, rel);
    if (!existsSync(abs)) continue;
    const text = readFileSync(abs, 'utf8');
    const lines = text.split(/\r?\n/);

    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;

      if (/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/.test(trimmed) || /\bnew\s+(?:XMLHttpRequest|WebSocket)\b/.test(trimmed)) {
        findings.push({
          severity: 'warn',
          kind: 'direct-network-call',
          file: rel,
          line: idx + 1,
          detail: trimmed.slice(0, 140),
        });
      }

      for (const m of trimmed.matchAll(/https?:\/\/([a-z0-9.-]+)(?::\d+)?/gi)) {
        const host = m[1].toLowerCase();
        if (!allowedHosts.has(host) && !ALLOWED_NON_NETWORK_HOSTS.has(host)) {
          findings.push({
            severity: 'info',
            kind: 'external-url',
            file: rel,
            line: idx + 1,
            detail: `${m[0]} (host not in FEATURE_HOSTS)`,
          });
        }
      }
    });
  }

  let appPermissions = null;
  const appJsonPath = join(repoRoot, 'apps/mobile/app.json');
  if (existsSync(appJsonPath)) {
    try {
      const expo = JSON.parse(readFileSync(appJsonPath, 'utf8')).expo ?? {};
      appPermissions = {
        androidPermissions: Array.isArray(expo.android?.permissions) ? expo.android.permissions : [],
        androidBlockedPermissions: Array.isArray(expo.android?.blockedPermissions) ? expo.android.blockedPermissions : [],
        androidAllowBackup: expo.android?.allowBackup ?? null,
        iosBackgroundModes: Array.isArray(expo.ios?.infoPlist?.UIBackgroundModes) ? expo.ios.infoPlist.UIBackgroundModes : [],
        iosEntitlements: Object.keys(expo.ios?.entitlements ?? {}),
      };
    } catch {
      appPermissions = null;
    }
  }

  const touchedConfigFiles = changedFiles.filter((f) =>
    /^(apps\/mobile\/(app\.json|app\.config\.ts|plugins\/|modules\/|buzz-addon\/|src\/net\/)|PRIVACY\.md|SECURITY\.md)/.test(f),
  );

  return {
    allowedHosts: [...allowedHosts].sort(),
    filesScanned: targetSourceFiles.length,
    findings: findings.slice(0, 40),
    touchedConfigFiles,
    appPermissions,
  };
}

/**
 * Audits OpenHoop's package dependency graph, dual-license boundary, DB schema version,
 * and release/changelog alignment.
 * @param {string} repoRoot
 * @param {string[]} changedFiles
 */
export function auditArchitecture(repoRoot, changedFiles = []) {
  const pkgDirs = [
    'packages/protocol',
    'packages/analytics',
    'packages/core',
    'packages/sim',
    'packages/ble-node',
    'apps/cli',
    'apps/mobile',
  ];

  const packages = [];
  const violations = [];

  for (const rel of pkgDirs) {
    const pkgPath = join(repoRoot, rel, 'package.json');
    if (!existsSync(pkgPath)) continue;
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      const internalDeps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.peerDependencies ?? {}) })
        .filter((d) => d.startsWith('@openhoop/'))
        .sort();
      const expectedLicense = rel.startsWith('packages/') ? 'Apache-2.0' : 'GPL-3.0-only';
      const license = pkg.license || '(unspecified)';
      if (pkg.license && pkg.license !== expectedLicense) {
        violations.push(`${rel}: expected license ${expectedLicense}, found ${pkg.license}`);
      }
      const allowed = ALLOWED_DEP_GRAPH[pkg.name];
      if (allowed) {
        for (const dep of internalDeps) {
          if (!allowed.includes(dep)) {
            violations.push(`${pkg.name} depends on ${dep}, violating one-way package architecture`);
          }
        }
      }
      packages.push({ path: rel, name: pkg.name, license, internalDeps });
    } catch {
      // Ignore malformed package.json
    }
  }

  // DB schema version from migrations.ts
  let schemaVersion = null;
  const migrationsPath = join(repoRoot, 'packages/core/src/store/migrations.ts');
  if (existsSync(migrationsPath)) {
    const text = readFileSync(migrationsPath, 'utf8');
    const m = text.match(/export\s+const\s+MIGRATIONS\b[^=]*=\s*\[([^\]]+)\]/);
    if (m) {
      schemaVersion = m[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean).length;
    }
  }

  // App version vs CHANGELOG.md
  let appVersion = null;
  let changelogHasVersion = null;
  const appJsonPath = join(repoRoot, 'apps/mobile/app.json');
  const changelogPath = join(repoRoot, 'CHANGELOG.md');
  if (existsSync(appJsonPath)) {
    try {
      appVersion = JSON.parse(readFileSync(appJsonPath, 'utf8')).expo?.version ?? null;
    } catch {
      appVersion = null;
    }
  }
  if (appVersion && existsSync(changelogPath)) {
    const cl = readFileSync(changelogPath, 'utf8');
    const escapedVersion = appVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    changelogHasVersion = new RegExp(`^##\\s+\\[?v?${escapedVersion}\\]?\\b`, 'm').test(cl);
  }

  const migrationTouched = changedFiles.some((f) => f === 'packages/core/src/store/migrations.ts');

  return {
    packages,
    violations,
    schemaVersion,
    migrationTouched,
    appVersion,
    changelogHasVersion,
  };
}

function gitShowJson(repoRoot, ref, relPath) {
  if (!ref) return null;
  try {
    const raw = execFileSync('git', ['show', `${ref}:${relPath}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Computes exact added, removed, and updated npm dependencies in root and mobile `package.json`.
 * @param {string} repoRoot
 * @param {string | undefined} baseSha
 */
export function auditDependencies(repoRoot, baseSha) {
  const manifests = ['package.json', 'apps/mobile/package.json'];
  const changes = [];

  for (const rel of manifests) {
    const headPath = join(repoRoot, rel);
    if (!existsSync(headPath)) continue;
    const headPkg = JSON.parse(readFileSync(headPath, 'utf8'));
    const basePkg = gitShowJson(repoRoot, baseSha, rel);
    if (!basePkg) continue;

    for (const section of ['dependencies', 'devDependencies']) {
      const headDeps = headPkg[section] ?? {};
      const baseDeps = basePkg[section] ?? {};
      const allNames = new Set([...Object.keys(headDeps), ...Object.keys(baseDeps)]);
      for (const name of [...allNames].sort()) {
        const before = baseDeps[name] ?? null;
        const after = headDeps[name] ?? null;
        if (before === after) continue;
        changes.push({
          manifest: rel,
          section,
          name,
          before,
          after,
          kind: before === null ? 'added' : after === null ? 'removed' : 'updated',
        });
      }
    }
  }

  return {
    hasBaseline: Boolean(baseSha),
    changes,
  };
}

/**
 * Finds changed source files that have no corresponding test file touched in the PR.
 * @param {Array<{ filename: string, status?: string, additions?: number, deletions?: number }>} filesMeta
 */
export function auditTestGaps(filesMeta) {
  const changedTests = filesMeta
    .map((f) => f.filename)
    .filter((f) => /(?:^|\/)(?:test|__tests__)\/|\.test\.[cm]?[jt]sx?$/.test(f));

  const testStems = new Set(
    changedTests.map((t) => basename(t).replace(/\.test\.[cm]?[jt]sx?$/, '').toLowerCase()),
  );

  const sourceFiles = filesMeta.filter(
    (f) =>
      f.status !== 'removed' &&
      /^(packages\/[^/]+\/src|apps\/cli\/src|apps\/mobile\/src)\/.*\.[cm]?[jt]sx?$/.test(f.filename) &&
      !f.filename.endsWith('.d.ts') &&
      !f.filename.endsWith('/index.ts') &&
      !f.filename.endsWith('/types.ts') &&
      !f.filename.endsWith('/_layout.tsx'),
  );

  const untested = [];
  for (const sf of sourceFiles) {
    const stem = basename(sf.filename).replace(/\.[cm]?[jt]sx?$/, '').toLowerCase();
    const pkgRoot = sf.filename.match(/^((?:packages|apps)\/[^/]+)/)?.[1] ?? '';
    const hasStemMatch = testStems.has(stem);
    const hasSamePkgTest = changedTests.some((t) => t.startsWith(`${pkgRoot}/`) && t.toLowerCase().includes(stem));
    if (!hasStemMatch && !hasSamePkgTest) {
      untested.push({
        filename: sf.filename,
        additions: sf.additions ?? 0,
        deletions: sf.deletions ?? 0,
      });
    }
  }

  const totalAdditions = filesMeta.reduce((s, f) => s + (Number(f.additions) || 0), 0);
  const totalDeletions = filesMeta.reduce((s, f) => s + (Number(f.deletions) || 0), 0);
  const largestFiles = [...filesMeta]
    .sort((a, b) => (b.additions ?? 0) + (b.deletions ?? 0) - ((a.additions ?? 0) + (a.deletions ?? 0)))
    .slice(0, 12);

  return {
    changedTestsCount: changedTests.length,
    sourceFilesChanged: sourceFiles.length,
    untestedSourceFiles: untested,
    totalAdditions,
    totalDeletions,
    largestFiles,
  };
}

/**
 * Runs the complete OpenHoop project audit and returns a structured JSON object.
 * @param {{ repoRoot?: string, changedFilesMeta?: Array<{ filename: string, status?: string, additions?: number, deletions?: number }>, baseSha?: string }} opts
 */
export function runProjectAudit({ repoRoot = process.cwd(), changedFilesMeta = [], baseSha } = {}) {
  const root = resolve(repoRoot);
  const changedFiles = changedFilesMeta.map((f) => f.filename);
  return {
    i18n: auditI18n(root),
    privacy: auditPrivacyAndNetwork(root, changedFiles),
    architecture: auditArchitecture(root, changedFiles),
    dependencies: auditDependencies(root, baseSha),
    diff: auditTestGaps(changedFilesMeta),
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('project-audit.mjs')) {
  const args = process.argv.slice(2);
  let filesJson = '';
  let baseSha = '';
  let outFile = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--files-json' && args[i + 1]) filesJson = args[++i];
    else if (args[i] === '--base-sha' && args[i + 1]) baseSha = args[++i];
    else if (args[i] === '--out' && args[i + 1]) outFile = args[++i];
  }
  let changedFilesMeta = [];
  if (filesJson && existsSync(filesJson)) {
    const raw = JSON.parse(readFileSync(filesJson, 'utf8'));
    if (Array.isArray(raw)) {
      changedFilesMeta = raw.map((item) =>
        typeof item === 'string'
          ? { filename: item }
          : {
              filename: String(item.filename || ''),
              status: item.status,
              additions: Number(item.additions || 0),
              deletions: Number(item.deletions || 0),
            },
      );
    }
  }
  const result = runProjectAudit({ repoRoot: process.cwd(), changedFilesMeta, baseSha: baseSha || undefined });
  const text = JSON.stringify(result, null, 2);
  if (outFile) writeFileSync(outFile, text, 'utf8');
  else process.stdout.write(`${text}\n`);
}
