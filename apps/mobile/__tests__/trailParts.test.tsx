import { fireEvent, render, screen } from '@testing-library/react-native';

import { addDays } from '@/data/derived';
import type { TrailView, TrailWeek } from '@/data/trailDerived';
import { translate } from '@/i18n';
import { chartModel } from '@/ui/health/TrailCard';
import { TRAIL_VALUE_BOX, TrailChart, valueSpot } from '@/ui/health/TrailChart';
import { bloodResult, bloodRow, bloodChange, type TrailText } from '@/ui/health/trailText';

const today = '2026-11-25';
const en: TrailText = { t: (key, params) => translate('en', key, params), language: 'en' };
const nl: TrailText = { t: (key, params) => translate('nl', key, params), language: 'nl' };

function weeks(values: ReadonlyArray<number | null>): TrailWeek[] {
  return values.map((younger, i) => ({ day: addDays(today, -(values.length - 1 - i) * 7), younger, exposures: [] }));
}

const NONE = [null, null, null, null, null, null, null, null, null, null] as const;

describe('building chart', () => {
  it('places each counted week at its own week, so a gap shows as time', () => {
    const view: TrailView = { state: 'building', weeks: weeks([null, null, null, null, null, 1.1, null, null, 1.3, null, null, 1.2]), counted: 3, needed: 3, from: addDays(today, 21) };
    const model = chartModel(view, today, en);
    expect(model.values).toEqual([1.1, null, null, 1.3, null, null, 1.2, null, null, null]);
    expect(model.slots).toBe(10);
    expect(model.ghostTo).toBe(9);
  });

  it('keeps six slots for weeks in a row', () => {
    const view: TrailView = { state: 'building', weeks: weeks([...NONE.slice(0, 9), 1.0, 1.2, 1.1]), counted: 3, needed: 3, from: addDays(today, 21) };
    const model = chartModel(view, today, en);
    expect(model.slots).toBe(6);
    expect(model.values).toEqual([1.0, 1.2, 1.1, null, null, null]);
    expect(model.ticks.map((tick) => tick.text)).toEqual(['11 Nov', 'This week', '16 Dec']);
  });

  it('drops the first date when only two weeks count, so it cannot run into This week', () => {
    const view: TrailView = { state: 'building', weeks: weeks([...NONE, 1.0, 1.2]), counted: 2, needed: 4, from: addDays(today, 28) };
    const model = chartModel(view, today, en);
    expect(model.ticks.map((tick) => tick.text)).toEqual(['This week', '23 Dec']);
  });

  it('keeps one label for a single counted week', () => {
    const view: TrailView = { state: 'building', weeks: weeks([...NONE, null, 1.2]), counted: 1, needed: 5, from: addDays(today, 35) };
    expect(chartModel(view, today, en).ticks.map((tick) => tick.text)).toEqual(['This week', '30 Dec']);
  });
});

describe('ready chart', () => {
  it('uses the real span of weeks', () => {
    const view: TrailView = {
      state: 'ready',
      weeks: weeks([null, null, null, null, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.5, 1.6]),
      direction: 'younger',
      moved: 0.6,
      then: { day: addDays(today, -49), younger: 1.0 },
      now: { day: today, younger: 1.6 },
      spanWeeks: 7,
      movers: [],
    };
    expect(chartModel(view, today, en).values).toHaveLength(12);
  });
});

describe('value over the newest point', () => {
  const W = 288;
  const overlaps = (spot: ReturnType<typeof valueSpot>, x: number, y: number): boolean => spot.left < x + 6 && spot.left + TRAIL_VALUE_BOX.width > x - 6 && spot.top < y + 6 && spot.top + TRAIL_VALUE_BOX.height > y - 6;

  it('sits above the point when there is room', () => {
    const spot = valueSpot(230, 120, W);
    expect(spot.top + TRAIL_VALUE_BOX.height).toBeLessThanOrEqual(120 - 6);
    expect(overlaps(spot, 230, 120)).toBe(false);
  });

  it('moves beside the point near the top, clear of it and of the axis labels', () => {
    for (const x of [50, 80, 150, 266]) {
      const spot = valueSpot(x, 26, W);
      expect(spot.top).toBeGreaterThanOrEqual(0);
      expect(overlaps(spot, x, 26)).toBe(false);
      expect(spot.left).toBeGreaterThanOrEqual(36);
      expect(spot.left + TRAIL_VALUE_BOX.width).toBeLessThanOrEqual(W);
    }
  });

  it('never covers the axis labels with the newest point far left', () => {
    expect(valueSpot(50, 120, W).left).toBeGreaterThanOrEqual(36);
  });
});

describe('trail around your own age', () => {
  async function draw(values: ReadonlyArray<number | null>): Promise<void> {
    await render(<TrailChart slots={values.length} values={values} ghostTo={null} ticks={[]} format={(v) => v.toFixed(1)} label="trail" title="Years younger than your age" titleBelowZero="older" zeroLabel="Your age" testID="c" />);
    await fireEvent(screen.getByTestId('c-plot'), 'layout', { nativeEvent: { layout: { width: 288, height: 210, x: 0, y: 0 } } });
  }

  it('draws a line labelled Your age when the trail goes below zero and says what below means', async () => {
    await draw([0.4, 0.1, -0.2, -0.5]);
    expect(screen.getByTestId('c-zero')).toBeTruthy();
    expect(screen.getByText('Your age', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('c-title')).toHaveTextContent('older');
  });

  it('leaves the line out when the trail stays well above your age', async () => {
    await draw([1.4, 1.6, 1.8]);
    expect(screen.queryByTestId('c-zero')).toBeNull();
    expect(screen.getByTestId('c-title')).toHaveTextContent('Years younger than your age');
  });

  it('draws a week that did not count as a dashed gap, not as a measured line', async () => {
    await draw([1.0, 1.1, null, 1.3]);
    expect(screen.getAllByTestId('c-gap')).toHaveLength(1);
    expect(screen.getAllByTestId('c-line')).toHaveLength(2);
  });

  it('has the Your age line in Dutch', () => {
    expect(nl.t('health.bodyAge.trail.zero')).toBe('Je leeftijd');
  });
});

describe('blood-test change in words', () => {
  const pace = (from: number, to: number) => ({ ok: true as const, pace: 0, from: { day: '2025-09-15', phenoAge: from }, to: { day: '2026-09-15', phenoAge: to } });

  it.each([
    [en, 'stayed the same'],
    [nl, 'gelijk'],
  ])('says it stayed the same instead of rising 0.0', (text, words) => {
    const same = pace(40.02, 40.04);
    expect(bloodRow(same, text)).toContain(words);
    expect(bloodResult(bloodChange(same), text)).toContain(words);
    for (const said of [bloodRow(same, text), bloodResult(bloodChange(same), text)]) expect(said).not.toMatch(/0[.,]0 (years|jaar)/);
  });

  it('never prints a rise or fall of 0.0', () => {
    for (const to of [40.04, 39.96, 40.5, 39.5]) {
      const p = pace(40, to);
      expect(bloodRow(p, en)).not.toMatch(/(rose|went down) 0\.0/);
      expect(bloodResult(bloodChange(p), en)).not.toMatch(/(rose|went down) 0\.0/);
    }
    expect(bloodRow(pace(40, 40.5), en)).toContain('rose 0.5 years');
    expect(bloodRow(pace(40, 39.5), en)).toContain('went down 0.5 years');
  });

  it('only compares with the calendar when the gap is wider than two tests can differ', () => {
    const say = (to: number): string => bloodResult(bloodChange(pace(40, to)), en);
    expect(say(38)).toContain('Two tests can differ that much without a real change');
    expect(say(38)).not.toContain('while the calendar moved on');
    expect(bloodRow(pace(40, 38), en)).toContain('Too small to tell');
    expect(say(35)).toContain('It went down while the calendar moved on.');
    expect(say(47)).toContain('It rose faster than the calendar.');
    expect(bloodRow(pace(40, 47), en)).not.toContain('Too small to tell');
    expect(bloodRow(pace(40, 38), nl)).toContain('Te klein om iets te zeggen');
  });
});
