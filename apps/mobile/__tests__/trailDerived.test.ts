import type { ActivityRow, DayRecord } from '@openhoop/core';

import { addDays } from '@/data/derived';
import { latestEffectiveAge } from '@/data/effectiveAgeDerived';
import { createFixtureDays } from '@/data/fixtureSource';
import { TRAIL_MIN_WEEKS, TRAIL_STEADY_YEARS, TRAIL_WEEKS, bodyAgeTrail, trailDirection, trailMove, type TrailWeek } from '@/data/trailDerived';
import type { Profile } from '@/data/types';
import { dayStartUnix } from '@/data/weeklyPlan';
import { todayIso } from '@/lib/format';

import { FIXTURE_NOW } from './support/appData';

const fixture = createFixtureDays(FIXTURE_NOW);
const today = todayIso(FIXTURE_NOW);
const PROFILE: Profile = { birthYear: 1981, maxHeartRate: null, birthDate: '1981-06-15' };
const NO_AGE: Profile = { birthYear: null, maxHeartRate: null };
const FULL = { totalMinutes: 1440, measuredMinutes: 900, thresholdBpm: 100, activeHr: [] };

function newest(days: readonly DayRecord[]): DayRecord {
  const last = days[days.length - 1];
  if (last === undefined) throw new Error('fixture has no days');
  return last;
}

const base = newest(fixture);

function history(count: number, stepsAt: (ago: number) => number, endAgo = 1): DayRecord[] {
  return Array.from({ length: count }, (_, i) => {
    const ago = endAgo + count - 1 - i;
    return { ...base, day: addDays(today, -ago), flags: [], activeMinutes: FULL, steps: stepsAt(ago), zoneSeconds: [0, 0, 0, 0, 0, 0], sleep: { ...base.sleep, asleepS: 7.5 * 3600 } };
  });
}

const request = (days: readonly DayRecord[], profile: Profile = PROFILE) => ({ days, profile, sessions: [], activities: [], today });

describe('direction of the body age', () => {
  it('reads younger, steady or older from a change of 0.3 years', () => {
    expect(trailDirection(TRAIL_STEADY_YEARS)).toBe('younger');
    expect(trailDirection(0.29)).toBe('steady');
    expect(trailDirection(-0.29)).toBe('steady');
    expect(trailDirection(-TRAIL_STEADY_YEARS)).toBe('older');
  });

  it('decides on the change as it is shown, rounded to one decimal', () => {
    expect(trailMove(2.0, 2.25)).toBe(0.3);
    expect(trailDirection(trailMove(2.0, 2.25))).toBe('younger');
    expect(trailMove(2.0, 2.27)).toBe(0.3);
    expect(trailDirection(trailMove(2.0, 2.27))).toBe('younger');
    expect(trailMove(2.0, 2.34)).toBe(0.3);
    expect(trailDirection(trailMove(2.0, 2.34))).toBe('younger');
    expect(2.3 - 2.0).toBeLessThan(0.3);
    expect(trailMove(2.0, 2.3)).toBe(0.3);
    expect(trailDirection(trailMove(2.0, 2.3))).toBe('younger');
    expect(trailMove(2.25, 2.0)).toBe(-0.3);
    expect(trailDirection(trailMove(2.27, 2.0))).toBe('older');
    expect(trailMove(2.0, 2.24)).toBe(0.2);
    expect(trailDirection(trailMove(2.0, 2.24))).toBe('steady');
  });

  it('heads younger when the steps of the last weeks are higher than twelve weeks ago', () => {
    const days = history(130, (ago) => (ago > 60 ? 5000 : 9500));
    const view = bodyAgeTrail(request(days));
    if (view.state !== 'ready') throw new Error(`expected a trail, got ${view.state}`);
    expect(view.weeks).toHaveLength(TRAIL_WEEKS);
    expect(view.direction).toBe('younger');
    expect(view.moved).toBe(trailMove(view.then.younger, view.now.younger));
    expect(view.moved).toBeCloseTo(view.now.younger - view.then.younger, 1);
    expect(view.moved).toBeGreaterThan(1);
    expect(view.spanWeeks).toBe(TRAIL_WEEKS - 1);
    expect(view.now.day).toBe(today);
    expect(view.movers[0]).toMatchObject({ id: 'activity' });
    expect(view.movers[0]?.change).toBeLessThan(0);
  });

  it('ends on the body age shown at the top of the screen', () => {
    const days = history(130, () => 7000);
    const view = bodyAgeTrail(request(days));
    const headline = latestEffectiveAge(request(days));
    if (view.state !== 'ready' || !headline.result.ok) throw new Error('expected a trail and a body age');
    expect(view.now.younger).toBeCloseTo(-headline.result.years, 12);
    expect(view.direction).toBe('steady');
    expect(view.moved).toBeCloseTo(0, 9);
  });

  it('sees strength typed on a workout in the weeks after it, not before', () => {
    const days = history(130, () => 7000);
    const tz = base.tzOffsetS;
    const workout = (id: number, ago: number): ActivityRow => {
      const start = dayStartUnix(addDays(today, -ago), tz) + 18 * 3600;
      return {
        id,
        deviceId: 1,
        source: 'manual',
        detectedStart: null,
        type: 'strength',
        start,
        end: start + 45 * 60,
        paused: [],
        note: null,
        deletedAt: null,
        metrics: { activeS: 45 * 60, load: null, loadReason: null, zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null },
        createdAt: 1,
        updatedAt: 1,
      };
    };
    const activities = [2, 5, 9, 12, 16, 19, 23, 26].map((ago, i) => workout(i + 1, ago));
    const plain = bodyAgeTrail(request(days));
    const lifting = bodyAgeTrail({ ...request(days), activities });
    const hasStrength = (week: TrailWeek | undefined): boolean => week?.exposures.some((e) => e.id === 'strength') ?? false;
    expect(hasStrength(lifting.weeks[lifting.weeks.length - 1])).toBe(true);
    expect(hasStrength(lifting.weeks[0])).toBe(false);
    expect(plain.weeks.some(hasStrength)).toBe(false);
    if (lifting.state !== 'ready' || plain.state !== 'ready') throw new Error('expected two trails');
    expect(lifting.now.younger).not.toBeCloseTo(plain.now.younger, 6);
    expect(lifting.then.younger).toBeCloseTo(plain.then.younger, 12);
  });

  it('heads older when the steps drop', () => {
    const view = bodyAgeTrail(request(history(130, (ago) => (ago > 40 ? 9500 : 4500))));
    expect(view.state === 'ready' && view.direction).toBe('older');
  });
});

describe('before there is a trail', () => {
  it('counts the weeks it has and says when the trail appears', () => {
    const view = bodyAgeTrail(request(history(40, () => 8000)));
    if (view.state !== 'building') throw new Error(`expected building, got ${view.state}`);
    expect(view.counted).toBe(4);
    expect(view.needed).toBe(TRAIL_MIN_WEEKS - 4);
    expect(view.from).toBe(addDays(today, 14));
  });

  it('gives no date before the first week counts, which takes fourteen measured days', () => {
    const view = bodyAgeTrail(request(history(10, () => 8000)));
    expect(view).toMatchObject({ state: 'building', counted: 0, needed: TRAIL_MIN_WEEKS, from: null });
    expect(latestEffectiveAge(request(history(10, () => 8000))).result.ok).toBe(true);
  });

  it('is paused when the last two weeks have no body age', () => {
    const view = bodyAgeTrail(request(history(100, () => 8000, 20)));
    if (view.state !== 'paused') throw new Error(`expected paused, got ${view.state}`);
    expect(view.last).toBe(addDays(today, -14));
  });

  it('needs an age', () => {
    expect(bodyAgeTrail(request(history(130, () => 8000), NO_AGE)).state).toBe('no-age');
  });
});
