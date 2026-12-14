import type { SampleRow } from '@openhoop/core';
import { CANDIDATE_ALGO } from '@openhoop/analytics';

import { beatIntervalsCsvOf, beatIntervalsFileName, hrvSeriesOf, motionPointsOf, respiratorySeriesOf, seriesCsv, skinTempSeriesOf, slotted } from '@/data/nightSeries';

const T0 = 1_764_370_800;

function row(t: number, over: Partial<SampleRow> = {}): SampleRow {
  return { deviceId: 1, t, source: 'history', hr: 60, rr: [], steps: null, skinTempC: null, spo2Raw: null, state: 'SLEEP', motionG: null, chunkId: 1, ...over };
}

function beats(seconds: number, rr: (i: number) => number, over: (t: number) => Partial<SampleRow> = () => ({})): SampleRow[] {
  const per: number[][] = Array.from({ length: seconds }, () => []);
  let t = 0;
  for (let i = 0; ; i++) {
    const v = Math.round(rr(i));
    t += v / 1000;
    if (Math.floor(t) >= seconds) break;
    per[Math.floor(t)]?.push(v);
  }
  return per.map((list, k) => row(T0 + k, { rr: list, ...over(T0 + k) }));
}

describe('night series from stored samples', () => {
  it('HRV comes in 5-minute windows from the history samples of the night', () => {
    const rows = beats(3600, (i) => (i % 2 === 0 ? 1020 : 980));
    const series = hrvSeriesOf(rows, T0, T0 + 3600);
    expect(series).toHaveLength(12);
    expect(series[0]).toEqual({ t: T0, ms: 40 });
    expect(series[11]?.t).toBe(T0 + 11 * 300);
  });

  it('the HRV curve follows the calculation in use: the earlier one keeps a window with movement', () => {
    const rows = beats(900, (i) => (i % 2 === 0 ? 1020 : 980), (t) => ({ motionG: t >= T0 + 300 && t < T0 + 310 ? 0.1 : 0.002 }));
    expect(hrvSeriesOf(rows, T0, T0 + 900).map((p) => p.t)).toEqual([T0, T0 + 600]);
    expect(hrvSeriesOf(rows, T0, T0 + 900, CANDIDATE_ALGO.hrvV1)).toHaveLength(3);
  });

  it('ignores live samples and samples outside the night', () => {
    const rows = beats(3600, (i) => (i % 2 === 0 ? 1020 : 980)).map((r) => (r.t < T0 + 1800 ? { ...r, source: 'live' as const } : r));
    const series = hrvSeriesOf([...rows, row(T0 + 7200, { rr: [1000, 900] })], T0 + 1800, T0 + 3600);
    expect(series.every((p) => p.t >= T0 + 1800 && p.t < T0 + 3600)).toBe(true);
    expect(series).toHaveLength(6);
  });

  it('skin temperature is a 5-minute mean, empty buckets left out', () => {
    const rows = [
      ...Array.from({ length: 300 }, (_, i) => row(T0 + i, { skinTempC: i < 150 ? 33 : 34 })),
      ...Array.from({ length: 300 }, (_, i) => row(T0 + 900 + i, { skinTempC: 33.5 })),
    ];
    expect(skinTempSeriesOf(rows, T0, T0 + 1200)).toEqual([
      { t: T0, c: 33.5 },
      { t: T0 + 900, c: 33.5 },
    ]);
  });

  it('movement keeps three decimals of each bucket mean', () => {
    expect(
      motionPointsOf([
        { t: T0, g: 0.01004 },
        { t: T0 + 900, g: 0.2 },
      ]),
    ).toEqual([
      { t: T0, g: 0.01 },
      { t: T0 + 900, g: 0.2 },
    ]);
  });

  it('respiratory rate per 5 minutes follows the breathing rhythm in the beats', () => {
    const rows = beats(1800, (i) => 1000 + 60 * Math.sin((2 * Math.PI * i) / 4));
    const series = respiratorySeriesOf(rows, T0, T0 + 1800);
    expect(series.length).toBeGreaterThan(3);
    for (const p of series) expect(p.perMin).toBeCloseTo(15, 0);
  });

  it('a night without beats or values gives empty series', () => {
    const rows = Array.from({ length: 600 }, (_, i) => row(T0 + i));
    expect(hrvSeriesOf(rows, T0, T0 + 600)).toEqual([]);
    expect(skinTempSeriesOf(rows, T0, T0 + 600)).toEqual([]);
    expect(motionPointsOf([])).toEqual([]);
    expect(respiratorySeriesOf(rows, T0, T0 + 600)).toEqual([]);
  });
});

describe('CSV exports', () => {
  it('the beat-interval CSV has one row per beat with local time', () => {
    const rows = [row(T0, { rr: [1001, 998] }), row(T0 + 1, { rr: [] }), row(T0 + 2, { rr: [1010] }), row(T0 + 3, { rr: [990], source: 'live' })];
    const csv = beatIntervalsCsvOf(rows, T0, T0 + 60, () => 3600);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('local_time,unix_s,rr_ms');
    expect(lines.slice(1)).toEqual([`2025-11-29 00:00:00,${T0},1001`, `2025-11-29 00:00:00,${T0},998`, `2025-11-29 00:00:02,${T0 + 2},1010`]);
  });

  it('a night without beats still gives the header', () => {
    expect(beatIntervalsCsvOf([], T0, T0 + 60, () => 0)).toBe('local_time,unix_s,rr_ms\r\n');
  });

  it('a series CSV names its value column', () => {
    expect(seriesCsv('hrv_ms', [{ t: T0, value: 41.5 }], () => 0)).toBe(`local_time,unix_s,hrv_ms\r\n2025-11-28 23:00:00,${T0},41.5\r\n`);
  });

  it('file names carry the night', () => {
    expect(beatIntervalsFileName('2026-11-28')).toBe('openhoop-beat-intervals-2026-11-28.csv');
  });
});

describe('slotted', () => {
  it('puts points on a fixed time axis so gaps stay gaps', () => {
    const points = [
      { t: T0 + 10, value: 40 },
      { t: T0 + 200, value: 50 },
      { t: T0 + 900, value: 60 },
    ];
    expect(slotted(points, T0, T0 + 1200)).toEqual([45, null, null, 60]);
  });

  it('an empty or reversed span has no slots', () => {
    expect(slotted([{ t: T0, value: 1 }], T0, T0)).toEqual([]);
    expect(slotted([], T0, T0 + 600)).toEqual([null, null]);
  });
});
