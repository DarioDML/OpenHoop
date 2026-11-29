import { createFixtureDays } from '@/data/fixtureSource';
import { eveningAwakeHr, nightHeartRate } from '@/data/nightHeartRate';

import { FIXTURE_NOW } from './support/appData';

describe('nightHeartRate', () => {
  const points = [
    { t: 1000, hr: 62 },
    { t: 1600, hr: 49 },
    { t: 2200, hr: 53 },
    { t: 2800, hr: 69 },
    { t: 3400, hr: 52 },
  ];

  it('finds the lowest point with its time, the average and the highest', () => {
    const night = nightHeartRate(points, 62);
    expect(night.lowest).toEqual({ t: 1600, hr: 49 });
    expect(night.average).toBeCloseTo(57, 5);
    expect(night.highest).toBe(69);
  });

  it('keeps the first of two equal lows', () => {
    expect(nightHeartRate([{ t: 1, hr: 50 }, { t: 2, hr: 50 }], null).lowest).toEqual({ t: 1, hr: 50 });
  });

  it('builds a 10 bpm scale that holds the curve and the evening line', () => {
    expect(nightHeartRate(points, 62).scale).toEqual({ low: 40, high: 80, ticks: [40, 50, 60, 70, 80] });
    expect(nightHeartRate(points, 84).scale).toEqual({ low: 40, high: 90, ticks: [40, 50, 60, 70, 80, 90] });
  });

  it('keeps at least two scale steps for a flat night', () => {
    expect(nightHeartRate([{ t: 1, hr: 50 }, { t: 2, hr: 50 }], null).scale).toEqual({ low: 40, high: 60, ticks: [40, 50, 60] });
  });

  it('has nothing to show without readings', () => {
    expect(nightHeartRate([], 60)).toEqual({ lowest: null, average: null, highest: null, scale: null });
  });
});

describe('eveningAwakeHr', () => {
  const days = createFixtureDays(FIXTURE_NOW);

  it('reads the awake average of the day that ends when this one starts', () => {
    const today = days[days.length - 1];
    const before = days[days.length - 2];
    if (today === undefined || before === undefined) throw new Error('fixture needs two days');
    const linked = [{ ...before, end: today.start, heartRate: { ...before.heartRate, awakeAvg: 61.6 } }, today];
    expect(eveningAwakeHr(linked, today)).toBe(61.6);
  });

  it('has no evening line on the first day or after a gap', () => {
    const today = days[days.length - 1];
    const before = days[days.length - 2];
    if (today === undefined || before === undefined) throw new Error('fixture needs two days');
    expect(eveningAwakeHr([today], today)).toBeNull();
    expect(eveningAwakeHr([{ ...before, end: today.start - 3600, heartRate: { ...before.heartRate, awakeAvg: 61 } }, today], today)).toBeNull();
    expect(eveningAwakeHr([{ ...before, end: today.start, heartRate: { ...before.heartRate, awakeAvg: null } }, today], today)).toBeNull();
  });
});
