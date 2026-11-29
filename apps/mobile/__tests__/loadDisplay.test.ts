import { displayLoadRange, displayLoadThreshold, formatLoad, LOAD_DISPLAY_MAX, scaleLoadDifference, toDisplayLoad, toDisplayLoadOrNull } from '@/lib/loadDisplay';

describe('loadDisplay', () => {
  it('maps the 0–21 model scale onto 0–100', () => {
    expect(LOAD_DISPLAY_MAX).toBe(100);
    expect(toDisplayLoad(21)).toBe(100);
    expect(toDisplayLoad(7)).toBe(33);
    expect(toDisplayLoad(10.5)).toBe(50);
    expect(toDisplayLoad(0)).toBe(0);
  });

  it('clamps values outside the model scale', () => {
    expect(toDisplayLoad(25)).toBe(100);
    expect(toDisplayLoad(-3)).toBe(0);
    expect(toDisplayLoadOrNull(null)).toBeNull();
    expect(toDisplayLoadOrNull(21)).toBe(100);
  });

  it('formats a whole number, or a dash when missing', () => {
    expect(formatLoad(null, 'en')).toBe('–');
    expect(formatLoad(12.6, 'en')).toBe('60');
    expect(formatLoad(12.6, 'nl')).toBe('60');
  });

  it('treats non-finite input like a missing value', () => {
    expect(toDisplayLoad(Number.NaN)).toBe(0);
    expect(toDisplayLoad(Number.POSITIVE_INFINITY)).toBe(0);
    expect(toDisplayLoadOrNull(Number.NaN)).toBeNull();
    expect(toDisplayLoadOrNull(Number.NEGATIVE_INFINITY)).toBeNull();
    expect(formatLoad(Number.NaN, 'en')).toBe('–');
    expect(formatLoad(Number.POSITIVE_INFINITY, 'nl')).toBe('–');
  });

  it('scales ranges and thresholds', () => {
    expect(displayLoadRange(7, 10.5)).toEqual({ low: 33, high: 50 });
    expect(displayLoadThreshold(7)).toBe(33);
    expect(scaleLoadDifference(0.42)).toBeCloseTo(2);
  });
});
