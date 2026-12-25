import { expect, it } from 'vitest';
import { problems } from '../gate.mjs';

const skippable = { tests: 'package_tests' };
const needs = (tests, outputs = {}, changes = 'success') => ({ changes: { result: changes, outputs }, checks: { result: 'success' }, tests: { result: tests } });

it('passes when every job succeeded', () => {
  expect(problems(needs('success', { package_tests: 'true' }), skippable)).toEqual([]);
});

it('passes a job the change detection left out', () => {
  expect(problems(needs('skipped', { package_tests: 'false' }), skippable)).toEqual([]);
});

it.each([
  ['failure', { package_tests: 'true' }, 'success'],
  ['cancelled', { package_tests: 'true' }, 'success'],
  ['cancelled', { package_tests: 'false' }, 'success'],
  ['skipped', { package_tests: 'true' }, 'success'],
  ['skipped', {}, 'success'],
  ['skipped', undefined, 'success'],
  ['skipped', { package_tests: 'false' }, 'failure'],
])('fails for %s with %o when the detection ended in %s', (result, outputs, changes) => {
  expect(problems(needs(result, outputs, changes), skippable)).toContain(`tests: ${result}`);
});

it('fails for a skipped job that is never optional, and without a detection', () => {
  expect(problems({ ...needs('success'), checks: { result: 'skipped' } }, skippable)).toEqual(['checks: skipped']);
  expect(problems({ checks: { result: 'success' } }, skippable)).toHaveLength(1);
  expect(problems({}, skippable)).toHaveLength(1);
});
