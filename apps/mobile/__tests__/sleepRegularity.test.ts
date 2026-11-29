import { regularityCard, regularityView } from '@/data/sleepRegularity';

import { regularityDays } from './support/regularityDays';

describe('regularityView', () => {
  it('shows the stored index', () => {
    const days = regularityDays();
    const view = regularityView(days, days.length - 1);
    expect(view).toEqual({ value: expect.closeTo(100, 6) });
  });

  it('regularityView reports the days still needed', () => {
    const days = regularityDays({ count: 4 });
    expect(regularityView(days, days.length - 1)).toEqual({ reason: 'needs-history', daysNeeded: 3 });
    expect(regularityView(days, 0)).toEqual({ reason: 'needs-history', daysNeeded: 6 });
  });

  it('counts the days still needed after days without data', () => {
    const days = regularityDays({ count: 10, missing: [6, 7] });
    expect(regularityView(days, days.length - 1)).toEqual({ reason: 'low-coverage', daysNeeded: 5 });
  });

  it('says nothing about days needed for a day without a stored index', () => {
    const days = regularityDays({ count: 3 });
    const last = days[days.length - 1];
    if (last === undefined) throw new Error('no day');
    const old = [...days.slice(0, -1), { ...last, sleep: { ...last.sleep, regularity: undefined } }];
    expect(regularityView(old, old.length - 1)).toEqual({ reason: 'no-data', daysNeeded: null });
    expect(regularityView([], 0)).toEqual({ reason: 'no-data', daysNeeded: null });
  });
});

describe('regularityCard', () => {
  it('draws seven noon-to-noon rows ending with the shown day', () => {
    const days = regularityDays();
    const card = regularityCard(days, days.length - 1);
    expect(card.rows.map((r) => r.day)).toEqual(['2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25']);
    const row = card.rows[3];
    expect(row?.hasData).toBe(true);
    const asleep = row?.segments.filter((s) => s.kind === 'asleep') ?? [];
    expect(asleep).toHaveLength(1);
    expect(asleep[0]?.from).toBeCloseTo(11 / 24, 3);
    expect(asleep[0]?.to).toBeCloseTo(19 / 24, 3);
    expect(card.range).toEqual({ from: '2026-11-19', to: '2026-11-25' });
    expect(card.previousRange).toEqual({ from: '2026-11-12', to: '2026-11-18' });
    expect(card.previous).toBeCloseTo(100, 6);
    expect(card.note).toBeNull();
  });

  it('names the nights and naps that made the days less alike', () => {
    const days = regularityDays({ lateNightH: { 12: 2 }, napAtH: { 10: 14 } });
    const card = regularityCard(days, days.length - 1);
    expect(card.note).toEqual({
      kind: 'causes',
      causes: [
        { day: '2026-11-23', cause: 'late' },
        { day: '2026-11-22', cause: 'nap' },
      ],
    });
  });

  it('names a day without data and works out the index from the others', () => {
    const days = regularityDays({ missing: [10] });
    const card = regularityCard(days, days.length - 1);
    expect(card.view).toEqual({ value: expect.closeTo(100, 6) });
    expect(card.missingDays).toEqual(['2026-11-22']);
    expect(card.note).toEqual({ kind: 'missing', day: '2026-11-22', offWrist: false });
    const partial = card.rows.find((r) => r.day === '2026-11-22');
    expect(partial?.segments.some((s) => s.kind === 'missing')).toBe(true);
  });

  it('says how many days it has, how many it needs and when it expects the index', () => {
    const days = regularityDays({ count: 4 });
    const card = regularityCard(days, days.length - 1);
    expect(card.view).toEqual({ reason: 'needs-history', daysNeeded: 3 });
    expect(card.have).toBe(2);
    expect(card.need).toBe(5);
    expect(card.expectedDay).toBe('2026-11-28');
    expect(card.rows.slice(0, 3).map((r) => r.hasData)).toEqual([false, false, false]);
    expect(card.note).toBeNull();
    expect(regularityCard(days, 1).expectedDay).toBeNull();
  });
});
