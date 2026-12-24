import { describe, expect, it } from 'vitest';
import { nightlyHrv, nightlyHrvV2, respiratoryRate, respiratoryRateV2, rmssdSeries, rmssdSeriesV2 } from '../src/index';
import type { Night, Outcome, Sample } from '../src/index';
import { lcg, nightOf, sample } from './helpers';

const T0 = 1_700_000_000;
const NIGHT_S = 5 * 3_600;
const NIGHT = nightOf([[T0, T0 + NIGHT_S - 1]]);
const BREATHS = 14;

/** One sample a second. Each beat is reported in the second in which it ends. */
function breathingNight(seed: number): Sample[] {
  const rand = lcg(seed);
  const samples = Array.from({ length: NIGHT_S }, (_, i) => sample(T0 + i, { hr: 56, rr: [] }));
  let t = 0;
  for (;;) {
    const rr = Math.round(1_070 + 35 * Math.sin((2 * Math.PI * BREATHS * t) / 60) + (rand() - 0.5) * 20);
    t += rr / 1_000;
    const at = samples[Math.floor(t)];
    if (at === undefined) return samples;
    at.rr.push(rr);
  }
}

function without(samples: Sample[], share: number, seed: number): Sample[] {
  const rand = lcg(seed);
  return samples.filter(() => rand() >= share);
}

function valueOf<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.value;
}

const RATES: [string, (samples: Sample[], night: Night) => number][] = [
  ['respiratoryRate', (s, n) => valueOf(respiratoryRate(s, n)).perMin],
  ['respiratoryRateV2', (s, n) => valueOf(respiratoryRateV2(s, n)).perMin],
];
const HRVS: [string, (samples: Sample[], night: Night) => number][] = [
  ['nightlyHrv', (s, n) => valueOf(nightlyHrv(s, n))],
  ['nightlyHrvV2', (s, n) => valueOf(nightlyHrvV2(s, n)).rmssd],
];

describe('nights with missing seconds', () => {
  for (const [name, rate] of RATES) {
    it.each([0.05, 0.1, 0.2])(`${name} stays within 0.3 breaths a minute with a share of %d of the seconds gone`, (share) => {
      for (const seed of [1, 2, 3]) expect(Math.abs(rate(without(breathingNight(seed), share, seed + 10), NIGHT) - BREATHS)).toBeLessThanOrEqual(0.3);
    });
  }

  for (const [name, hrv] of HRVS) {
    it(`${name} compares no beats across a missing second`, () => {
      for (const seed of [1, 2, 3]) {
        const night = breathingNight(seed);
        const whole = hrv(night, NIGHT);
        expect(Math.abs(hrv(without(night, 0.1, seed + 10), NIGHT) / whole - 1)).toBeLessThan(0.01);
      }
    });
  }

  it('the HRV through the night compares no beats across a missing second either', () => {
    const night = breathingNight(1);
    const gone = without(night, 0.1, 11);
    for (const series of [rmssdSeries, rmssdSeriesV2]) {
      const mean = (samples: Sample[]): number => {
        const points = series(samples, 300);
        return points.reduce((sum, p) => sum + p.rmssd, 0) / points.length;
      };
      expect(Math.abs(mean(gone) / mean(night) - 1)).toBeLessThan(0.01);
    }
  });

  it('two hours without readings leave the breathing rate and its certainty as they were', () => {
    const night = breathingNight(1);
    const gap = night.filter((s) => s.t < T0 + 3_600 || s.t >= T0 + 3 * 3_600);
    const outcome = valueOf(respiratoryRate(gap, NIGHT));
    expect(Math.abs(outcome.perMin - BREATHS)).toBeLessThanOrEqual(0.3);
    expect(outcome.clearShare).toBeGreaterThan(0.98);
  });
});

describe('nights without missing seconds', () => {
  it('keep exactly the values they had', () => {
    const night = breathingNight(1);
    expect(RATES.map(([, of]) => of(night, NIGHT))).toEqual([14.100000000000001, 14.100000000000001]);
    expect(HRVS.map(([, of]) => of(night, NIGHT))).toEqual([36.0374804890686, 36.0374804890686]);
    expect([valueOf(respiratoryRate(night, NIGHT)).clearShare, valueOf(respiratoryRateV2(night, NIGHT)).clearShare]).toEqual([1, 1]);
    expect([rmssdSeries(night, 300)[7]?.rmssd, rmssdSeriesV2(night, 300)[7]?.rmssd]).toEqual([35.117978322131414, 35.117978322131414]);
  });
});
