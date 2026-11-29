import { ALGO } from '@openhoop/analytics';
import type { DayRecord, HrvTrendRecord, OffNightRecord } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { createFixtureDays } from '@/data/fixtureSource';
import { HRV_TREND_CHART_DAYS, OFF_NIGHT_TRACK_SPREADS, hrvTrendView, offNightView } from '@/data/recoveryFlags';

const base = createFixtureDays(new Date('2026-11-25T12:00:00Z'));
const last = base.length - 1;

const LN = { centre: Math.log(60), spread: 0.08 };

function flag(level: OffNightRecord['level'], flagged = level !== 'none'): OffNightRecord {
  return {
    algo: ALGO.offNight,
    reason: null,
    flagged,
    level,
    run: level === 'repeat' ? 2 : flagged ? 1 : 0,
    signals: [
      { signal: 'restingHr', z: 3 },
      { signal: 'respiratory', z: 2.5 },
    ],
    checks: [
      { signal: 'restingHr', value: 58, centre: 54, spread: 1.3333, z: 3 },
      { signal: 'respiratory', value: 16, centre: 15, spread: 0.4, z: 2.5 },
      { signal: 'skinTemp', value: null, centre: 33.4, spread: 0.15, z: null },
      { signal: 'lnRmssd', value: Math.log(52), centre: LN.centre, spread: LN.spread, z: (Math.log(52) - LN.centre) / LN.spread },
    ],
  };
}

function withFlag(record: OffNightRecord, index = last): DayRecord[] {
  return base.map((d, i) => (i === index ? { ...d, offNight: record, skinTempC: { ...d.skinTempC, value: null, reason: 'low-coverage' } } : d));
}

function trend(overrides: Partial<HrvTrendRecord>): HrvTrendRecord {
  return { algo: ALGO.hrvTrend, reason: null, meanLn: Math.log(54), low: Math.log(56), high: Math.log(64), status: 'below', nights: 7, referenceNights: 28, ...overrides };
}

function withTrend(records: Readonly<Record<number, HrvTrendRecord>>, days: readonly DayRecord[] = base): DayRecord[] {
  return days.map((d, i) => (records[i] === undefined ? d : { ...d, hrvTrend: records[i] }));
}

describe('offNightView', () => {
  it('hides quiet flags and maps signals to labels', () => {
    expect(offNightView(base, last)).toBeNull();
    expect(offNightView(withFlag(flag('quiet')), last)).toBeNull();
    expect(offNightView(withFlag(flag('none', false)), last)).toBeNull();
    expect(offNightView(withFlag({ ...flag('first'), reason: 'needs-history', flagged: false, level: 'none' }), last)).toBeNull();
    const view = offNightView(withFlag(flag('first')), last);
    expect(view?.level).toBe('first');
    expect(view?.signals).toEqual([
      { signal: 'restingHr', label: 'offNight.signal.restingHr', z: 3 },
      { signal: 'respiratory', label: 'offNight.signal.respiratory', z: 2.5 },
    ]);
    expect(view?.run).toBe(1);
    expect(offNightView(withFlag(flag('repeat')), last)).toMatchObject({ level: 'repeat', run: 2 });
  });

  it('describes every signal against its usual range', () => {
    const view = offNightView(withFlag(flag('first')), last);
    expect(view?.rows.map((r) => [r.signal, r.status])).toEqual([
      ['restingHr', 'outside'],
      ['respiratory', 'outside'],
      ['skinTemp', 'missing'],
      ['lnRmssd', 'within'],
    ]);
    const [rhr, resp, temp, hrv] = view?.rows ?? [];
    expect(rhr).toMatchObject({ label: 'offNight.signal.restingHr', value: 58, delta: 4, reason: null });
    expect(rhr?.usualLow).toBeCloseTo(54 - 2 * 1.3333, 6);
    expect(rhr?.usualHigh).toBeCloseTo(54 + 2 * 1.3333, 6);
    expect(rhr?.dot).toBeCloseTo(0.5 + 3 / (2 * OFF_NIGHT_TRACK_SPREADS), 9);
    expect(resp?.delta).toBeCloseTo(1, 9);
    expect(temp).toMatchObject({ value: null, delta: null, dot: null, reason: 'low-coverage' });
    expect(hrv?.value).toBeCloseTo(52, 9);
    expect(hrv?.delta).toBeCloseTo(-8, 9);
    expect(hrv?.usualLow).toBeCloseTo(Math.exp(LN.centre - 2 * LN.spread), 9);
    expect(hrv?.usualHigh).toBeCloseTo(Math.exp(LN.centre + 2 * LN.spread), 9);
    expect(view).toMatchObject({ compared: 3, outside: 2, allRose: true });
  });

  it('shows skin temperature as a change from its usual value', () => {
    const record = flag('first');
    const checks = record.checks.map((c) => (c.signal === 'skinTemp' ? { ...c, value: 34.0, z: 4 } : c));
    const temp = offNightView(withFlag({ ...record, checks }), last)?.rows[2];
    expect(temp?.status).toBe('outside');
    expect(temp?.value).toBeCloseTo(0.6, 9);
    expect(temp?.delta).toBeCloseTo(0.6, 9);
    expect(temp?.usualLow).toBeCloseTo(-0.3, 9);
    expect(temp?.usualHigh).toBeCloseTo(0.3, 9);
  });

  it('keeps the dot on the track and marks a falling HRV', () => {
    const record = flag('first');
    const checks = record.checks.map((c) => (c.signal === 'lnRmssd' ? { ...c, value: Math.log(30), z: -9 } : c));
    const view = offNightView(withFlag({ ...record, signals: [...record.signals, { signal: 'lnRmssd', z: -9 }], checks }), last);
    expect(view?.rows[3]?.dot).toBeGreaterThan(0);
    expect(view?.rows[3]?.status).toBe('outside');
    expect(view?.allRose).toBe(false);
  });
});

describe('hrvTrendView', () => {
  it('converts ln values to ms and counts how long the status held', () => {
    const records = { [last - 2]: trend({ status: 'within' }), [last - 1]: trend({}), [last]: trend({}) };
    const view = hrvTrendView(withTrend(records), last);
    if (view.kind !== 'status') throw new Error(view.kind);
    expect(view.status).toBe('below');
    expect(view.meanMs).toBeCloseTo(54, 9);
    expect(view.lowMs).toBeCloseTo(56, 9);
    expect(view.highMs).toBeCloseTo(64, 9);
    expect(view.streakDays).toBe(2);
    expect(view.chart).toHaveLength(HRV_TREND_CHART_DAYS);
    expect(view.chart[view.chart.length - 1]).toEqual({ day: base[last]?.day, meanMs: expect.closeTo(54, 9), lowMs: expect.closeTo(56, 9), highMs: expect.closeTo(64, 9) });
    expect(view.chart[0]?.day).toBe(addDays(base[last]?.day ?? '', -(HRV_TREND_CHART_DAYS - 1)));
  });

  it('counts every consecutive day with the same status', () => {
    const records = Object.fromEntries(base.map((_, i) => [i, trend({ status: 'within' })]));
    const view = hrvTrendView(withTrend(records), last);
    expect(view.kind === 'status' && view.streakDays).toBe(base.length);
  });

  it('shows the week average while the normal is still building', () => {
    const view = hrvTrendView(withTrend({ [last]: trend({ reason: 'needs-history', low: null, high: null, status: null, meanLn: Math.log(58), referenceNights: 16 }) }), last);
    expect(view).toMatchObject({ kind: 'building', have: 16, need: 28, more: 12, nights: 7 });
    expect(view.kind === 'building' && view.meanMs).toBeCloseTo(58, 9);
    const empty = hrvTrendView(withTrend({ [last]: trend({ reason: 'needs-history', low: null, high: null, status: null, meanLn: null, nights: 1, referenceNights: 0 }) }), last);
    expect(empty).toMatchObject({ kind: 'building', meanMs: null, have: 0, more: 28 });
  });

  it('marks the recorded nights of the week when too few were recorded', () => {
    const days = withTrend({ [last]: trend({ reason: 'low-coverage', meanLn: null, low: null, high: null, status: null, nights: 2 }) }).map((d, i) =>
      i >= last - 6 && i !== last - 5 && i !== last - 2 ? { ...d, hrv: { ...d.hrv, value: null, reason: 'no-sleep' } } : d,
    );
    const view = hrvTrendView(days, last);
    if (view.kind !== 'needs') throw new Error(view.kind);
    expect(view.week.map((w) => w.recorded)).toEqual([false, true, false, false, true, false, false]);
    expect(view.week.map((w) => w.day)).toEqual(Array.from({ length: 7 }, (_, k) => addDays(base[last]?.day ?? '', k - 6)));
    expect(view).toMatchObject({ recorded: 2, more: 1, offWrist: true, lowMs: null, highMs: null });
    const banded = hrvTrendView(days.map((d, i) => (i === last ? { ...d, hrvTrend: trend({ reason: 'low-coverage', meanLn: null, status: null, nights: 2 }) } : d)), last);
    expect(banded.kind === 'needs' && banded.lowMs).toBeCloseTo(56, 9);
    expect(banded.kind === 'needs' && banded.highMs).toBeCloseTo(64, 9);
  });

  it('counts the nights that drop out of the week', () => {
    const days = withTrend({ [last]: trend({ reason: 'low-coverage', meanLn: null, low: null, high: null, status: null, nights: 2 }) }).map((d, i) =>
      i >= last - 6 && i > last - 5 ? { ...d, hrv: { ...d.hrv, value: null, reason: 'low-coverage' } } : d,
    );
    const view = hrvTrendView(days, last);
    expect(view).toMatchObject({ kind: 'needs', recorded: 2, more: 3, offWrist: false });
  });

  it('passes other reasons through', () => {
    expect(hrvTrendView(base, last)).toEqual({ kind: 'none', reason: 'no-data' });
    expect(hrvTrendView(withTrend({ [last]: trend({ reason: 'missing-signal', status: null }) }), last)).toEqual({ kind: 'none', reason: 'missing-signal' });
  });
});
