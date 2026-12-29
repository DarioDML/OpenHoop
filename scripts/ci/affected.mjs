// Says which CI jobs a pull request can affect. Anything it does not recognise runs every job.
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTimes, shardCount } from './shard.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MOBILE = 'apps/mobile';
const TIMES = join(ROOT, 'scripts/ci/test-times.json');
/** Runners for the package tests, and the seconds of work that fill one. */
const MOST_PACKAGE_SHARDS = 3;
const SHARD_WORK_S = 240;

/** Read by people and by scripts/docs/test, which every run includes. */
const DOCUMENTATION = [
  /^docs\//,
  /^assets\//,
  /^[^/]+\.md$/,
  /^(packages|apps)\/[^/]+\/README\.md$/,
  /^LICENSE(-APACHE|-GPL)?$/,
  /^\.github\/(ISSUE_TEMPLATE\/|FUNDING\.yml$|pull_request_template\.md$)/,
];

/** Workflows that no job of ci.yml reads. */
const OTHER_WORKFLOWS = /^\.github\/workflows\/(apps|ios|pr-artifacts-fork|sidestore-source)\.yml$/;

/**
 * Files a project's tests read although its package.json does not name their owner.
 * affected.test.mjs searches the tests for such reads and fails when one is missing here.
 */
export const CROSS_READS = [
  { pattern: /^CHANGELOG\.md$/, readers: [MOBILE] },
  { pattern: /^PRIVACY\.md$/, readers: [MOBILE] },
  { pattern: /^docs\/(coverage|provenance)\.md$/, readers: [MOBILE] },
  { pattern: /^\.github\/workflows\/apps\.yml$/, readers: [MOBILE] },
  { pattern: /^apps\/mobile\/app\.json$/, readers: ['apps/cli'] },
  { pattern: /^packages\/analytics\/test\/support\//, readers: ['packages/core', MOBILE] },
  { pattern: /^packages\/protocol\/test\/golden\.json$/, readers: ['apps/cli'] },
];

const LICENCES = /^(THIRD_PARTY_(LICENSES\.txt|NOTICES\.md)$|scripts\/notices\/)/;
const BUNDLE_REPORT = /^scripts\/pr-artifacts\//;
const TOOLING = /^scripts\/(docs|notices|pr-artifacts)\//;
/** Only the owner's own tests use these, so they reach neither a dependent nor the app bundle. */
const OWN_TESTS = /^packages\/[^/]+\/(test|bench)\//;
const NOT_BUNDLED = /^apps\/mobile\/(__tests__|e2e|jest)\//;

/** @typedef {{ dir: string, name: string, deps: string[] }} Project */

/** @returns {Project[]} */
export function readProjects(root = ROOT) {
  const dirs = [...readdirSync(join(root, 'packages')).map((name) => `packages/${name}`), 'apps/cli', MOBILE];
  return dirs
    .filter((dir) => existsSync(join(root, dir, 'package.json')))
    .map((dir) => {
      const manifest = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8'));
      return { dir, name: manifest.name, deps: Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies }) };
    });
}

/** The given projects and everything that depends on them. */
export function withDependents(dirs, projects) {
  const names = new Set(projects.filter((project) => dirs.includes(project.dir)).map((project) => project.name));
  for (let before = -1; before !== names.size; ) {
    before = names.size;
    for (const project of projects) if (project.deps.some((dep) => names.has(dep))) names.add(project.name);
  }
  return projects.filter((project) => names.has(project.name)).map((project) => project.dir);
}

function outputs({ code, tested, bundle, licences }) {
  const packages = tested.filter((dir) => dir !== MOBILE);
  return {
    code,
    package_tests: packages.length > 0,
    package_dirs: packages.map((dir) => `${dir}/`).join(' '),
    mobile_types: tested.includes(MOBILE),
    mobile_tests: tested.includes(MOBILE),
    mobile_bundle: bundle,
    licences,
  };
}

/**
 * @param {string[] | null} files changed paths, or null when they are not known
 * @param {Project[]} projects
 */
export function affected(files, projects) {
  const everything = (reason) => ({ reason, ...outputs({ code: true, tested: projects.map((project) => project.dir), bundle: true, licences: true }) });
  if (files === null) return everything('the change is not known');
  if (files.length === 0) return everything('the change has no files');

  const tested = new Set();
  let code = false;
  let bundle = false;
  let licences = false;
  for (const file of files) {
    for (const { pattern, readers } of CROSS_READS) if (pattern.test(file)) for (const reader of readers) tested.add(reader);
    if (LICENCES.test(file)) licences = true;
    if (BUNDLE_REPORT.test(file)) bundle = true;
    if (DOCUMENTATION.some((pattern) => pattern.test(file)) || OTHER_WORKFLOWS.test(file) || file === 'THIRD_PARTY_LICENSES.txt') continue;
    code = true;
    if (TOOLING.test(file)) continue;

    const owner = projects.find((project) => file.startsWith(`${project.dir}/`));
    if (owner === undefined || /(^|\/)package(-lock)?\.json$/.test(file)) return everything(file);
    const reached = OWN_TESTS.test(file) ? [owner.dir] : withDependents([owner.dir], projects);
    for (const dir of reached) tested.add(dir);
    if (reached.includes(MOBILE)) {
      if (!NOT_BUNDLED.test(file)) bundle = true;
      if (file === `${MOBILE}/src/ui/fonts.ts`) licences = true;
    }
  }
  return { reason: null, ...outputs({ code, tested: projects.map((project) => project.dir).filter((dir) => tested.has(dir)), bundle, licences }) };
}

/** The package test files under the given folders, as vitest.config.ts finds them. */
export function packageTests(dirs, root = ROOT) {
  return dirs.flatMap((dir) => {
    const tests = join(root, dir, 'test');
    if (!existsSync(tests)) return [];
    return readdirSync(tests, { recursive: true })
      .map((file) => `${dir}/test/${String(file).replaceAll('\\', '/')}`)
      .filter((file) => file.endsWith('.test.ts'));
  });
}

/** `git diff --name-only -z` output; null when the file is missing. */
export function readPaths(path) {
  if (path === undefined || !existsSync(path)) return null;
  return readFileSync(path, 'utf8').split('\0').filter((file) => file !== '');
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { reason, ...result } = affected(readPaths(process.argv[2]), readProjects());
  const tests = packageTests(result.package_dirs.split(' ').filter((dir) => dir !== '').map((dir) => dir.replace(/\/$/, '')));
  const shards = shardCount(tests, readTimes(TIMES), SHARD_WORK_S, MOST_PACKAGE_SHARDS);
  result.package_shards = JSON.stringify(Array.from({ length: shards }, (_, i) => i + 1));
  console.log(reason === null ? 'Only the affected jobs run.' : `Every job runs: ${reason}.`);
  const lines = Object.entries(result).map(([key, value]) => `${key}=${value}\n`).join('');
  process.stdout.write(lines);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
}
