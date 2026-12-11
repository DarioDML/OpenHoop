import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveExportDir } from '../src/commands/export';

describe('resolveExportDir', () => {
  it('refuses a missing, empty or NUL path', () => {
    expect(() => resolveExportDir(undefined)).toThrow('--dir');
    expect(() => resolveExportDir('')).toThrow('--dir');
    expect(() => resolveExportDir('out\0')).toThrow('--dir');
  });

  it('returns the absolute folder', () => {
    expect(resolveExportDir('out')).toBe(resolve('out'));
  });
});
