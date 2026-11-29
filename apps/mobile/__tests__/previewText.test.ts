import type { CandidateMetric } from '@openhoop/core/calculations';

import { noDifferenceText, nightValueText, type TextContext } from '@/ui/calculation/previewText';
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
    ['maxHr', 8.2, '8.2'],
  ];
  it.each(cases)('%s keeps its own unit and decimals', (metric, value, text) => {
    expect(nightValueText(metric, value, ctx('en'))).toBe(text);
  });
});
