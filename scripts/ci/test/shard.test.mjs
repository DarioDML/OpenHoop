import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { packageTests, readProjects } from '../affected.mjs';
import { longestFirst, readTimes, shardCount, split } from '../shard.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const TIMES = join(ROOT, 'scripts/ci/test-times.json');
const dir = mkdtempSync(join(tmpdir(), 'openhoop-times-'));
afterAll(() => rmSync(dir, { recursive: true }));

function timesFrom(text) {
  const path = join(dir, 'times.json');
  writeFileSync(path, text);
  return readTimes(path);
}

const files = Array.from({ length: 97 }, (_, i) => `packages/x/test/${i}.test.ts`);
const spread = JSON.stringify(Object.fromEntries(files.map((file, i) => [file, (i * 37) % 50])));

describe('split', () => {
  it.each([
    ['measured files', spread],
    ['files the timing file does not know', JSON.stringify({ [files[3]]: 80, 'packages/x/test/gone.test.ts': 500 })],
    ['impossible times', JSON.stringify({ [files[0]]: -4, [files[1]]: 'long', [files[2]]: null, [files[3]]: [1, 'x'], [files[4]]: [9, 90] })],
    ['a broken timing file', '{'],
    ['a timing file of another shape', '[]'],
    ['an empty timing file', 'null'],
  ])('runs every file exactly once with %s', (_name, text) => {
    const times = timesFrom(text);
    for (const count of [1, 2, 3, 5, 120]) {
      const shards = split(files, times, count);
      expect(shards).toHaveLength(count);
      expect(shards.flat().sort()).toEqual([...files].sort());
    }
  });

  it('runs every file exactly once without a timing file, whatever order the files are found in', () => {
    const times = readTimes(join(dir, 'missing.json'));
    expect(times.size).toBe(0);
    expect(split([...files].reverse(), times, 3)).toEqual(split(files, times, 3));
    expect(split(files, times, 3).flat()).toHaveLength(files.length);
  });

  it('shares the work, not the number of files', () => {
    const times = timesFrom(JSON.stringify({ a: 60, b: 20, c: 20, d: 20 }));
    expect(split(['a', 'b', 'c', 'd'], times, 2)).toEqual([['a'], ['b', 'c', 'd']]);
  });

  it('leaves no shard empty while there are files', () => {
    const times = timesFrom(JSON.stringify(Object.fromEntries(files.map((file) => [file, 0]))));
    for (const shard of split(files, times, 97)) expect(shard).toHaveLength(1);
  });

  it('counts waiting as no work, but starts a file that waits first', () => {
    const times = timesFrom(JSON.stringify({ waits: [4, 100], a: 30, b: 30 }));
    expect(split(['a', 'b', 'waits'], times, 2)).toEqual([['waits', 'a'], ['b']]);
    expect(longestFirst(['a', 'waits', 'b'], times)).toEqual(['waits', 'a', 'b']);
  });
});

it('takes as many shards as the work fills, within the limit and the number of files', () => {
  const times = timesFrom(JSON.stringify({ a: 100, b: 100, c: 100, waits: [1, 500] }));
  expect(shardCount(['a', 'b', 'c'], times, 100, 2)).toBe(2);
  expect(shardCount(['a', 'b', 'c'], times, 200, 5)).toBe(2);
  expect(shardCount(['a'], times, 10, 5)).toBe(1);
  expect(shardCount(['waits'], times, 100, 5)).toBe(1);
  expect(shardCount([], times, 100, 5)).toBe(1);
});

describe('this repository', () => {
  const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0');
  const inPackages = tracked.filter((file) => /^(packages\/[^/]+|apps\/cli)\/test\/.*\.test\.ts$/.test(file));
  const scriptTests = tracked.filter((file) => /^scripts\/.*\.test\.mjs$/.test(file));
  const appTests = tracked.filter((file) => /^apps\/mobile\/__tests__\/.*\.test\.tsx?$/.test(file));

  it('has every package test in one project folder and every script test under scripts/', () => {
    const config = readFileSync(join(ROOT, 'vitest.config.ts'), 'utf8');
    const folders = readProjects().map((project) => `${project.dir}/`);
    for (const file of inPackages) expect(folders.filter((folder) => file.startsWith(folder)), file).toHaveLength(1);
    expect(packageTests(readProjects().map((project) => project.dir)).sort()).toEqual([...inPackages].sort());
    for (const file of scriptTests) expect(config).toContain(`'${file.split('/').slice(0, 3).join('/')}/**/*.test.mjs'`);
  });

  it.each([
    ['package', inPackages, 3],
    ['app', appTests, 2],
  ])('runs every %s test exactly once over its shards', (_name, tests, count) => {
    const shards = split(tests, readTimes(TIMES), count);
    expect(tests.length).toBeGreaterThan(100);
    expect(shards.flat().sort()).toEqual([...tests].sort());
  });
});
