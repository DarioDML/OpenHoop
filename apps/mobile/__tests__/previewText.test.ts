import type { CandidateMetric } from '@openhoop/core/calculations';

import { amountText, averageText, noDifferenceText, nightValueText, type TextContext } from '@/ui/calculation/previewText';
import { translate } from '@/i18n';

function ctx(language: 'en' | 'nl'): TextContext {
  return { t: (key, params) => translate(language, key, params), language, units: 'metric' };
}

describe('noDifferenceText', () => {
  it('explains the 28-night wait with the count the owner has', () => {
    expect(noDifferenceText({ kind: 'after-nights', nights: 28 }, 3, ctx('en'))).toBe('These two only differ once you have more than 28 nights. You have 3.');
    expect(noDifferenceText({ kind: 'after-nights', nights: 28 }, 3, ctx('nl'))).toContain('28');
  });

  it('falls back to the plain text once the owner has more nights than the wait', () => {
    expect(noDifferenceText({ kind: 'after-nights', nights: 28 }, 40, ctx('en'))).toBe(ctx('en').t('calc.noDifference'));
  });

  it('explains the observed maximum', () => {
    expect(noDifferenceText({ kind: 'observed-max' }, 5, ctx('en'))).toContain('sustained maximum');
    expect(noDifferenceText({ kind: 'observed-max' }, 5, ctx('nl'))).not.toBe(noDifferenceText({ kind: 'observed-max' }, 5, ctx('en')));
  });

  it('keeps the plain text for calculations that can differ from night one', () => {
    expect(noDifferenceText({ kind: 'any-night' }, 2, ctx('en'))).toBe(ctx('en').t('calc.noDifference'));
  });
});

describe('nightValueText', () => {
  const cases: [CandidateMetric, number, string][] = [
    ['hrv', 34.4, '34 ms'],
    ['restingHr', 52, '52 bpm'],
    ['respiratory', 14.26, '14.3 /min'],
    ['readiness', 61, '61'],
    ['sleepScore', 80, '80'],
    ['maxHr', 8.2, '39'],
    ['load', 10.5, '50'],
    ['stages', 21.4, '21 %'],
  ];
  it.each(cases)('%s keeps its own unit and decimals', (metric, value, text) => {
    expect(nightValueText(metric, value, ctx('en'))).toBe(text);
  });
});

describe('Load previews on the 0-100 scale', () => {
  it('shows a difference in display points', () => {
    expect(amountText('load', 2.1, ctx('en'))).toBe('10');
    expect(amountText('maxHr', 2.1, ctx('en'))).toBe('10');
    expect(amountText('stages', 2.1, ctx('en'))).toBe('2 %');
  });

  it('calls a change under one display point the same', () => {
    const summary = { windowDays: 30, pairedDays: 30, state: 'ready' as const, settled: true, meanDifference: 0.1, bandChanges: 0, bandMoves: [], largest: null };
    expect(averageText('load', summary, ctx('en')).title).toBe(ctx('en').t('calc.avg.same'));
    expect(averageText('load', { ...summary, meanDifference: 4.2 }, ctx('en')).title).toBe(ctx('en').t('calc.avg.higher', { amount: '20' }));
  });
});
