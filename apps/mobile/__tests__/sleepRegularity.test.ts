import { regularityView } from '@/data/sleepRegularity';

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
