import { mergeStoryDays } from '@/data/lookBack/storyDays';

import { bandDays, emptyVendor, importedCycle, importedDays, importedSleep, localEpoch, sourcesOf } from './support/lookBackData';

const DAY = '2025-03-10';

describe('merging band days and imported history', () => {
  it('keeps the band value on a day both have, and counts it once', () => {
    const days = bandDays(DAY, DAY);
    const vendor = importedDays(DAY, DAY, { values: () => ({ asleepMin: 400 }) });
    const merged = mergeStoryDays(sourcesOf({ days, vendor }));
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ day: DAY, source: 'band', measured: true, asleepS: 25_800 });
  });

  it('puts an imported cycle that starts at 23:00 on the next day', () => {
    const vendor = { ...emptyVendor(), cycles: [importedCycle(localEpoch('2025-03-09', 23 * 60), 48)] };
    const merged = mergeStoryDays(sourcesOf({ vendor }));
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ day: DAY, hrvMs: 48, source: 'imported', measured: true });
  });

  it('puts an imported cycle that starts after midnight on that day', () => {
    const vendor = { ...emptyVendor(), cycles: [importedCycle(localEpoch(DAY, 40), 48)] };
    const merged = mergeStoryDays(sourcesOf({ vendor }));
    expect(merged.map((d) => d.day)).toEqual([DAY]);
    expect(merged[0]?.hrvMs).toBe(48);
  });

  it('never counts an imported nap as a night or a measured day', () => {
    const vendor = { ...emptyVendor(), sleeps: [importedSleep(localEpoch(DAY, 14 * 60), 40, true)] };
    const merged = mergeStoryDays(sourcesOf({ vendor }));
    const day = merged.find((d) => d.day === DAY);
    expect(day?.measured ?? false).toBe(false);
    expect(day?.asleepS ?? null).toBeNull();
  });

  it('uses imported values on a band day with no heart rate and no night', () => {
    const days = bandDays(DAY, DAY, { values: () => ({ avgHr: null, asleepS: null }) });
    const vendor = importedDays(DAY, DAY, { values: () => ({ asleepMin: 400, hrv: 61 }) });
    const merged = mergeStoryDays(sourcesOf({ days, vendor }));
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ source: 'imported', measured: true, asleepS: 24_000, hrvMs: 61 });
  });

  it('takes steps from the merged source the Steps screen uses', () => {
    const days = bandDays(DAY, DAY, { values: () => ({ steps: null }) });
    const merged = mergeStoryDays(sourcesOf({ days, hcSteps: [{ day: DAY, steps: 9_000, origins: [] }] }));
    expect(merged[0]).toMatchObject({ source: 'band', measured: true, steps: 9_000 });
  });

  it('gives a steps-only day as not measured, sorted by day', () => {
    const days = bandDays('2025-03-11', '2025-03-11');
    const merged = mergeStoryDays(sourcesOf({ days, hcSteps: [{ day: DAY, steps: 5_000, origins: [] }] }));
    expect(merged.map((d) => d.day)).toEqual([DAY, '2025-03-11']);
    expect(merged[0]).toMatchObject({ source: 'band', measured: false, steps: 5_000, asleepS: null });
  });

  it('takes the bedtime of the longest night from noon', () => {
    const vendor = importedDays(DAY, DAY, { values: () => ({ bed: 1385 }) });
    const merged = mergeStoryDays(sourcesOf({ vendor }));
    expect(merged[0]?.bedFromNoonMin).toBe(665);
    const band = mergeStoryDays(sourcesOf({ days: bandDays(DAY, DAY) }));
    expect(band[0]?.bedFromNoonMin).toBe(690);
  });
});
