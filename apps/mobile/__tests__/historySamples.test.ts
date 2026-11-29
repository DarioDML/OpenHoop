import type { SampleRow } from '@openhoop/core';

import { createFixtureDays } from '@/data/fixtureSource';
import { historySamplesCsv, historySamplesFileName, historySamplesView, latestMainNight } from '@/data/historySamples';

function sample(t: number, motionG: number | null, skinTempC: number | null, rr: number[], source: SampleRow['source'] = 'history'): SampleRow {
  return { deviceId: 1, t, source, hr: 60, rr, steps: null, skinTempC, spo2Raw: null, state: null, motionG, chunkId: 1 };
}

describe('history samples of last night', () => {
  const rows = [
    sample(100, 0.01, 33.1, [1000]),
    sample(101, 0.03, null, [980, 1020]),
    sample(102, 0.5, 34.2, []),
    sample(103, null, 33.5, [1200], 'live'),
  ];

  it('averages each trace into buckets and keeps the ranges, history samples only', () => {
    const view = historySamplesView(rows, 100, 104, 2);
    expect(view.from).toBe(100);
    expect(view.to).toBe(104);
    expect(view.samples).toBe(3);
    expect(view.motionG).toEqual([0.02, 0.5]);
    expect(view.skinTempC).toEqual([33.1, 34.2]);
    expect(view.rrMs).toEqual([1000, Number.NaN]);
    expect(view.skinRange).toEqual({ low: 33.1, high: 34.2 });
    expect(view.rrRange).toEqual({ low: 980, high: 1020 });
  });

  it('has empty traces and no ranges without samples', () => {
    const view = historySamplesView([], 0, 10, 4);
    expect(view).toEqual({ from: 0, to: 10, samples: 0, motionG: [], skinTempC: [], rrMs: [], skinRange: null, rrRange: null });
  });

  it('writes one CSV line per history sample with the beat intervals joined', () => {
    expect(historySamplesCsv(rows, () => 3_600)).toBe(
      'local_time,unix_s,motion_g,skin_temp_c,rr_ms\r\n' +
        '1970-01-01 01:01:40,100,0.01,33.1,1000\r\n' +
        '1970-01-01 01:01:41,101,0.03,,980 1020\r\n' +
        '1970-01-01 01:01:42,102,0.5,34.2,\r\n',
    );
    expect(historySamplesFileName(1_795_700_000)).toBe('openhoop-history-samples-2026-11-26.csv');
  });
});

describe('latest main night', () => {
  it('takes the main sleep of the newest day that has one, skipping naps and days without sleep', () => {
    const days = createFixtureDays(new Date('2026-11-25T12:00:00Z'));
    const last = days[days.length - 1];
    if (last === undefined) throw new Error('fixture has no days');
    const main = last.sleep.periods.filter((period) => !period.nap).sort((a, b) => b.asleepS - a.asleepS)[0];
    if (main === undefined) throw new Error('fixture day has no main sleep');
    expect(latestMainNight(days)).toEqual({ day: last.day, from: main.onset, to: main.offset });
    const noSleep = { ...last, day: '2026-11-26', sleep: { ...last.sleep, periods: last.sleep.periods.map((period) => ({ ...period, nap: true })) } };
    expect(latestMainNight([...days, noSleep])).toEqual({ day: last.day, from: main.onset, to: main.offset });
    expect(latestMainNight([])).toBeNull();
  });
});
