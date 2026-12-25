import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CROSS_READS, affected, readPaths, readProjects, withDependents } from '../affected.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const projects = readProjects();
const run = (...files) => affected(files, projects);
const EVERYTHING = {
  code: true,
  package_tests: true,
  package_dirs: 'packages/analytics/ packages/ble-node/ packages/core/ packages/protocol/ packages/sim/ apps/cli/',
  mobile_types: true,
  mobile_tests: true,
  mobile_bundle: true,
  licences: true,
};
const NOTHING = { reason: null, code: false, package_tests: false, package_dirs: '', mobile_types: false, mobile_tests: false, mobile_bundle: false, licences: false };

describe('a change that is not understood', () => {
  it.each([
    ['no file list', null],
    ['an empty file list', []],
    ['a new top-level folder', ['tools/x.ts']],
    ['a project without a package.json', ['packages/new/src/index.ts']],
    ['the root manifest', ['package.json']],
    ['a lockfile', ['apps/mobile/package-lock.json']],
    ['a package manifest', ['packages/sim/package.json']],
    ['this workflow', ['.github/workflows/ci.yml']],
    ['a new workflow', ['.github/workflows/new.yml']],
    ['the CI scripts', ['scripts/ci/affected.mjs']],
    ['a shared configuration', ['tsconfig.base.json']],
    ['the Node version', ['.nvmrc']],
    ['documentation next to an unknown file', ['README.md', 'unknown']],
  ])('runs everything for %s', (_name, files) => {
    expect(affected(files, projects)).toMatchObject(EVERYTHING);
  });

  it('is what a missing diff counts as', () => {
    expect(readPaths(undefined)).toBeNull();
    expect(readPaths(join(tmpdir(), 'openhoop-no-such-diff'))).toBeNull();
  });
});

it('reads paths with spaces and line breaks from a -z diff', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openhoop-diff-'));
  writeFileSync(join(dir, 'diff'), 'docs/a b.md\0docs/c\nd.md\0');
  expect(readPaths(join(dir, 'diff'))).toEqual(['docs/a b.md', 'docs/c\nd.md']);
  rmSync(dir, { recursive: true });
});

describe('a change that is understood', () => {
  it('needs no test job for documentation nothing else reads', () => {
    expect(run('README.md', 'docs/band.md', 'assets/readme/hero.webp', 'packages/core/README.md', 'LICENSE', '.github/ISSUE_TEMPLATE/bug.yml')).toEqual(NOTHING);
  });

  it.each(['CHANGELOG.md', 'PRIVACY.md', 'docs/coverage.md', 'docs/provenance.md', '.github/workflows/apps.yml'])('runs the app tests for %s', (file) => {
    expect(run(file)).toEqual({ ...NOTHING, mobile_types: true, mobile_tests: true });
  });

  it('checks the licence list when the list, the notices or the fonts change', () => {
    expect(run('THIRD_PARTY_LICENSES.txt')).toEqual({ ...NOTHING, licences: true });
    expect(run('THIRD_PARTY_NOTICES.md').licences).toBe(true);
    expect(run('scripts/notices/generate.mjs').licences).toBe(true);
    expect(run('apps/mobile/src/ui/fonts.ts').licences).toBe(true);
  });

  it('leaves out the package tests when only the app changes', () => {
    expect(run('apps/mobile/src/app/_layout.tsx')).toEqual({ ...NOTHING, code: true, mobile_types: true, mobile_tests: true, mobile_bundle: true });
    expect(run('apps/mobile/__tests__/help.test.ts')).toEqual({ ...NOTHING, code: true, mobile_types: true, mobile_tests: true });
  });

  it('runs the command line tests for app.json, which they read', () => {
    expect(run('apps/mobile/app.json').package_dirs).toBe('apps/cli/');
  });

  it('follows the dependents of a package', () => {
    expect(run('packages/sim/src/seed.ts')).toMatchObject({ package_dirs: 'packages/sim/ apps/cli/', mobile_tests: true, mobile_bundle: true });
    expect(run('packages/ble-node/src/index.ts')).toMatchObject({ package_dirs: 'packages/ble-node/ apps/cli/', mobile_tests: false });
    expect(run('packages/protocol/src/crc.ts')).toMatchObject({ package_tests: true, mobile_tests: true });
    expect(withDependents(['packages/analytics'], projects)).toEqual(['packages/analytics', 'packages/ble-node', 'packages/core', 'packages/sim', 'apps/cli', 'apps/mobile']);
  });

  it('keeps a change to the tests of a package inside that package, unless others borrow the file', () => {
    expect(run('packages/core/test/engine.test.ts')).toEqual({ ...NOTHING, code: true, package_tests: true, package_dirs: 'packages/core/' });
    expect(run('packages/analytics/test/support/motionSignal.ts')).toMatchObject({ package_dirs: 'packages/analytics/ packages/core/', mobile_tests: true });
  });

  it('counts both sides of a rename', () => {
    expect(run('packages/sim/test/a.test.ts', 'packages/ble-node/test/a.test.ts').package_dirs).toBe('packages/ble-node/ packages/sim/');
  });
});

/** Repository paths in the text of a test: relative module names, and `join` or `new URL` calls with literal parts. */
function pathsNamedIn(file, text) {
  const here = dirname(file);
  const known = new Map([['__dirname', here]]);
  const found = [];
  const literal = (part) => /^(['"])(.*)\1$/.exec(part)?.[2];
  const evaluate = (args) => {
    const parts = args.split(',').map((part) => part.trim()).filter((part) => part !== '');
    const first = known.get(parts[0]);
    if (first === undefined) return undefined;
    const rest = [];
    for (const part of parts.slice(1)) {
      const value = literal(part);
      if (value === undefined) break;
      rest.push(value);
    }
    return posix.join(first, ...rest);
  };
  for (const [, name, url] of text.matchAll(/(\w+)\s*=\s*(?:\w+\()*new URL\(['"]([^'"]+)['"], import\.meta\.url\)/g)) known.set(name, posix.join(here, url));
  for (const [, name, args] of text.matchAll(/(\w+)\s*=\s*(?:path\.)?(?:join|resolve)\(([^()]*)\)/g)) {
    const value = evaluate(args);
    if (value !== undefined) known.set(name, value);
  }
  for (const [, args] of text.matchAll(/(?:join|resolve)\(([^()]*)\)/g)) found.push(evaluate(args));
  for (const [, , path] of text.matchAll(/(from |import\(|requireActual(?:<[^(]*>)?\(|mock\(|require\(|new URL\()['"](\.\.?\/[^'"]+)['"]/g)) found.push(posix.join(here, path));
  return found.filter((path) => path !== undefined).map((path) => path.replace(/\/$/, ''));
}

describe('what tests read outside their own project', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter((file) => file !== '');
  const outside = tracked
    .filter((file) => /^(packages\/[^/]+\/test|apps\/cli\/test|apps\/mobile\/__tests__)\/.*\.tsx?$/.test(file))
    .flatMap((file) => {
      const owner = projects.find((project) => file.startsWith(`${project.dir}/`));
      return pathsNamedIn(file, readFileSync(join(ROOT, file), 'utf8'))
        // 'packages' and '.' are starting points that a test joins with a name it computes.
        .filter((path) => path !== '.' && path !== 'packages' && path !== owner.dir && !path.startsWith(`${owner.dir}/`))
        .map((path) => ({ owner: owner.dir, path, files: tracked.filter((other) => other === path || other.replace(/\.tsx?$/, '') === path || other.startsWith(`${path}/`)) }));
    });

  it('is found by the search', () => {
    const paths = outside.map(({ path }) => path);
    expect(paths).toEqual(expect.arrayContaining(['CHANGELOG.md', 'PRIVACY.md', 'docs/coverage.md', 'docs/provenance.md', '.github/workflows/apps.yml', 'apps/mobile/app.json', 'packages/analytics/test/support/motionSignal']));
  });

  it('runs those tests when it changes', () => {
    const missed = outside.flatMap(({ owner, path, files }) =>
      files
        .filter((file) => {
          const result = run(file);
          return !(owner === 'apps/mobile' ? result.mobile_tests : result.package_dirs.split(' ').includes(`${owner}/`));
        })
        .map((file) => `${owner} reads ${file} (${path})`),
    );
    expect(missed).toEqual([]);
  });

  it('has no entry in the list for a file that is gone', () => {
    for (const { pattern } of CROSS_READS) expect(tracked.some((file) => pattern.test(file)), String(pattern)).toBe(true);
  });
});
