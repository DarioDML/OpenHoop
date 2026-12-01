import { demoHistoryDays } from '@/data/demoHistory';

describe('demoHistoryDays', () => {
  it('loads one day unless a check build asks for more', () => {
    expect(demoHistoryDays(undefined)).toBe(1);
    expect(demoHistoryDays('')).toBe(1);
    expect(demoHistoryDays('14')).toBe(14);
  });

  it('ignores values the demo band cannot hold', () => {
    for (const value of ['0', '-3', '2.5', '21', 'many']) expect(demoHistoryDays(value)).toBe(1);
  });
});
