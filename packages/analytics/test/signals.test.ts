import { describe, expect, it } from 'vitest';
import {
  ALGO,
  CANDIDATE_ALGO,
  RESP_MIN_PEAK_FRACTION,
  cleanRr,
  cleanRrRelative,
  groupNights,
  median,
  nightlyHrv,
  nightlyHrvV1WithShare,
  nightlyHrvV2,
  nightlySkinTemp,
  nightlySpo2,
  RESP_CLEAR_SHARE,
  respiratoryRate,
  respiratoryRateV2,
  respiratoryWindows,
  respiratoryWindowsV2,
  SKIN_V2_NIGHTS,
  SKIN_V3_MIN_NIGHTS,
  restingHr,
  restingHrLow3,
  rmssd,
  rmssdAccepted,
  skinBaselineCorrected,
  skinBaselineMedian,
  usesSecondSensor,
  sleepPeriods,
  spo2Windows,
  stepRejectedShare,
  withBedTime,
  withStillLeadIn,
  withoutAwakeTails,
} from '../src';
import type { Sample, SkinNight, SleepPeriod } from '../src';
import { beatSamples, lcg, nightOf, sample } from './helpers';

const T0 = 1_764_000_000;

function alternating(): (t: number, i: number) => number {
  return (_t, i) => (i % 2 === 0 ? 1000 : 1040);
}

function wholeNight(samples: Sample[]) {
  const first = samples[0]?.t ?? 0;
  const last = samples[samples.length - 1]?.t ?? 0;
  return nightOf([[first, last]]);
}

describe('rr', () => {
  it('cleanRr drops out-of-range values and large steps against the previous in-range value', () => {
    expect(cleanRr([1000, 250, 1010, 1500, 1520, 2100, 1530])).toEqual([1000, 1010, 1520, 1530]);
  });

  it('rmssd needs ten usable differences', () => {
    expect(rmssd([1000, 1040, 1000, 1040, 1000, 1040, 1000, 1040, 1000, 1040])).toBeNull();
    expect(rmssd([1000, 1040, 1000, 1040, 1000, 1040, 1000, 1040, 1000, 1040, 1000])).toBe(40);
  });
});

describe('relative artefact rule', () => {
  const run = (value: number, count: number): number[] => Array.from({ length: count }, () => value);
  const acceptedAt = (accepted: readonly boolean[], from: number, to: number): boolean[] => accepted.slice(from, to + 1);

  it('accepts a 200 ms swing at 50 bpm that the step rule drops', () => {
    const rr = [...run(1200, 10), 1400, ...run(1200, 10)];
    expect(cleanRrRelative(rr).accepted[10]).toBe(true);
    expect(cleanRr(rr)).toHaveLength(19);
  });

  it('rejects a 120 ms swing at 100 bpm and two neighbours on each side', () => {
    const rr = [...run(600, 10), 720, ...run(600, 10)];
    const cleaned = cleanRrRelative(rr);
    expect(acceptedAt(cleaned.accepted, 8, 12)).toEqual([false, false, false, false, false]);
    expect(cleaned.accepted[7]).toBe(true);
    expect(cleaned.accepted[13]).toBe(true);
    expect(cleaned).toMatchObject({ kept: 12, total: 21 });
    expect(cleanRr(rr)).toHaveLength(21);
  });

  it('keeps a 20 % premature beat and its pause at 50 bpm, which the step rule drops', () => {
    const rr = [...run(1200, 10), 960, 1440, ...run(1200, 10)];
    const cleaned = cleanRrRelative(rr);
    expect([cleaned.accepted[10], cleaned.accepted[11]]).toEqual([true, true]);
    expect(cleanRr(rr)).toHaveLength(19);
  });

  it('rejects a missed beat', () => {
    const rr = [...run(1000, 10), 2000, ...run(1000, 10)];
    expect(cleanRrRelative(rr).accepted[10]).toBe(false);
  });

  it('never accepts an out-of-range interval and keeps it out of the median', () => {
    const rr = [...run(1000, 10), 250, ...run(1000, 10)];
    const cleaned = cleanRrRelative(rr);
    expect(acceptedAt(cleaned.accepted, 8, 12)).toEqual([false, false, false, false, false]);
    expect(cleaned.accepted[7]).toBe(true);
    expect(cleaned.accepted[13]).toBe(true);
    expect(cleaned.kept).toBe(12);
  });

  it('needs four in-range intervals around a beat to judge it', () => {
    const rr = [1000, 1000, 1000, 2500, 2500, 2500, 1000, 1000, 1000];
    expect(cleanRrRelative(rr).kept).toBe(0);
    const longer = [...run(1000, 6), 2500, 2500, 2500, ...run(1000, 6)];
    expect(cleanRrRelative(longer).accepted[3]).toBe(true);
  });

  it('keeps strong sinus arrhythmia at 40 bpm', () => {
    const rr: number[] = [];
    let t = 0;
    for (let i = 0; i < 300; i++) {
      const v = Math.round(1500 + 150 * Math.sin(2 * Math.PI * 0.25 * t));
      rr.push(v);
      t += v / 1000;
    }
    const cleaned = cleanRrRelative(rr);
    expect(cleaned.total).toBe(300);
    expect(cleaned.kept / cleaned.total).toBeGreaterThan(0.95);
    expect(cleanRr(rr).length / rr.length).toBeLessThan(0.7);
  });

  it('rmssdAccepted differences only adjacent accepted pairs', () => {
    const rr = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 1000 : 1010));
    const accepted = rr.map((_, i) => i !== 5);
    expect(rmssdAccepted(rr, accepted)).toBeCloseTo(10, 9);
    expect(rmssdAccepted(rr, accepted, 0, 10)).toBeNull();
    expect(rmssdAccepted(rr.slice(0, 10), accepted.slice(0, 10).map(() => true))).toBeNull();
    expect(rmssdAccepted(rr.slice(0, 11), accepted.slice(0, 11).map(() => true))).toBeCloseTo(10, 9);
  });

  it('stepRejectedShare is the share cleanRr drops', () => {
    expect(stepRejectedShare([...run(1200, 10), 1400, ...run(1200, 10)])).toBeCloseTo(2 / 21, 12);
    expect(stepRejectedShare([])).toBeNull();
  });
});

describe('sleep periods and nights', () => {
  function period(onset: number, offset: number): SleepPeriod {
    return { onset, offset, asleepS: offset - onset + 1, inBedS: offset - onset + 1, hrMin: null, hrMean: null };
  }

  it('periods 90 minutes apart form one night, 150 minutes apart form two', () => {
    const a = period(T0, T0 + 3 * 3600);
    const b = period(a.offset + 90 * 60, a.offset + 90 * 60 + 3600);
    const c = period(b.offset + 150 * 60, b.offset + 150 * 60 + 3600);
    const nights = groupNights([c, b, a]);
    expect(nights).toHaveLength(2);
    expect(nights[0]?.periods).toEqual([a, b]);
    expect(nights[0]?.asleepS).toBe(a.asleepS + b.asleepS);
    expect(nights[0]?.onset).toBe(a.onset);
    expect(nights[0]?.offset).toBe(b.offset);
    expect(nights[1]?.periods).toEqual([c]);
  });

  it('keeps a sleep run of at least 1200 s and drops a shorter one', () => {
    const samples: Sample[] = [];
    for (let i = 0; i < 6000; i++) {
      const asleep = (i >= 1000 && i < 2300) || (i >= 4000 && i < 5000);
      samples.push(sample(T0 + i, { state: asleep ? 'SLEEP' : 'WAKE', hr: 55 }));
    }
    const periods = sleepPeriods(samples);
    expect(periods).toHaveLength(1);
    expect(periods[0]?.onset).toBe(T0 + 1000);
    expect(periods[0]?.offset).toBe(T0 + 2299);
    expect(periods[0]?.hrMean).toBe(55);
  });

  it('drops a SLEEP stretch without a worn-wrist skin temperature when the band reports one elsewhere', () => {
    const samples: Sample[] = [];
    for (let i = 0; i < 9000; i++) {
      const unworn = i >= 1000 && i < 4000;
      const asleep = unworn || (i >= 5000 && i < 8000);
      samples.push(sample(T0 + i, { state: asleep ? 'SLEEP' : 'WAKE', hr: 60, skinTempC: unworn ? null : 33.1 }));
    }
    expect(sleepPeriods(samples).map((p) => [p.onset, p.offset])).toEqual([[T0 + 5000, T0 + 7999]]);
  });

  it('keeps a sleep whose skin temperature is mostly present', () => {
    const samples: Sample[] = [];
    for (let i = 0; i < 4000; i++) {
      samples.push(sample(T0 + i, { state: 'SLEEP', hr: 55, skinTempC: i % 3 === 0 ? null : 33.4 }));
    }
    expect(sleepPeriods(samples)).toHaveLength(1);
  });

  it('keeps sleep from data that carries no skin temperature at all', () => {
    const samples: Sample[] = [];
    for (let i = 0; i < 4000; i++) samples.push(sample(T0 + i, { state: 'SLEEP', hr: 55 }));
    expect(sleepPeriods(samples)).toHaveLength(1);
  });

  it('does not count seconds above 100 bpm as sleep even when the band flags them SLEEP', () => {
    const samples: Sample[] = [];
    for (let i = 0; i < 6000; i++) {
      const running = i >= 2000 && i < 4000;
      samples.push(sample(T0 + i, { state: 'SLEEP', hr: running ? 160 : 55 }));
    }
    const periods = sleepPeriods(samples);
    expect(periods.map((p) => [p.onset, p.offset])).toEqual([
      [T0, T0 + 1999],
      [T0 + 4000, T0 + 5999],
    ]);
    expect(periods.every((p) => (p.hrMean ?? 0) < 100)).toBe(true);
  });

  it('merges a 500 s awakening and splits at a 900 s one', () => {
    const build = (wake: number): Sample[] => {
      const out: Sample[] = [];
      for (let i = 0; i < 7200 + wake; i++) {
        const asleep = i < 3600 || i >= 3600 + wake;
        out.push(sample(T0 + i, { state: asleep ? 'SLEEP' : 'WAKE' }));
      }
      return out;
    };
    expect(sleepPeriods(build(500))).toHaveLength(1);
    expect(sleepPeriods(build(900))).toHaveLength(2);
  });

  it('returns no periods for no samples', () => {
    expect(sleepPeriods([])).toEqual([]);
    expect(groupNights([])).toEqual([]);
    expect(withoutAwakeTails([], [])).toEqual([]);
  });
});

describe('awake time at the end of a band-flagged sleep', () => {
  const ASLEEP_S = 6 * 3600;

  function asleep(i: number): Sample {
    return sample(T0 + i, { state: 'SLEEP', hr: 54 + (Math.floor(i / 40) % 3), motionG: 0.006, skinTempC: 33.4 });
  }

  function nightThen(tailS: number, tail: (i: number) => Partial<Sample>): Sample[] {
    const out: Sample[] = [];
    for (let i = 0; i < ASLEEP_S; i++) out.push(asleep(i));
    for (let i = 0; i < tailS; i++) out.push(sample(T0 + ASLEEP_S + i, { state: 'SLEEP', skinTempC: 33.6, ...tail(i) }));
    return out;
  }

  function detect(samples: Sample[]): SleepPeriod[] {
    return withoutAwakeTails(sleepPeriods(samples), samples);
  }

  it('ends the sleep where the wearer woke when the band keeps flagging restless minutes in bed as SLEEP', () => {
    const samples = nightThen(45 * 60, (i) => ({ hr: 66, motionG: i % 60 < 6 ? 0.08 : 0.006 }));
    expect(sleepPeriods(samples)[0]?.offset).toBe(T0 + ASLEEP_S + 45 * 60 - 1);
    const [period, ...rest] = detect(samples);
    expect(rest).toEqual([]);
    expect(Math.abs((period?.offset ?? 0) - (T0 + ASLEEP_S - 1))).toBeLessThanOrEqual(60);
    expect(period?.asleepS).toBe((period?.offset ?? 0) - T0 + 1);
    expect(period?.inBedS).toBe(ASLEEP_S + 45 * 60);
    expect(period?.hrMean ?? 99).toBeLessThan(57);
  });

  it('counts lying still with a heart rate well above the sleeping rate as awake', () => {
    const samples = nightThen(30 * 60, () => ({ hr: 70, motionG: 0.006 }));
    expect(Math.abs((detect(samples)[0]?.offset ?? 0) - (T0 + ASLEEP_S - 1))).toBeLessThanOrEqual(60);
  });

  it('keeps sleep with an occasional turn and a short heart rate rise', () => {
    const turned = (i: number): Sample => {
      const turning = i % 900 >= 300 && i % 900 < 315;
      return turning ? { ...asleep(i), hr: 66, motionG: 0.4 } : asleep(i);
    };
    const samples = Array.from({ length: ASLEEP_S }, (_, i) => turned(i));
    expect(detect(samples)).toEqual(sleepPeriods(samples));
  });

  it('cuts no more than the restless minutes when the data stops right after a turn', () => {
    const samples = nightThen(90, () => ({ hr: 66, motionG: 0.3 }));
    const offset = detect(samples)[0]?.offset ?? 0;
    expect(offset).toBeGreaterThanOrEqual(T0 + ASLEEP_S - 120);
  });

  it('ignores turns in the last minutes of sleep when the heart rate settles right after them', () => {
    const turnsAt = [ASLEEP_S - 18 * 60, ASLEEP_S - 9 * 60, ASLEEP_S - 6 * 60, ASLEEP_S - 5 * 60];
    const samples = nightThen(40 * 60, (i) => ({ hr: 70, motionG: i % 60 < 20 ? 0.05 : 0.006 })).map((s) => {
      const i = s.t - T0;
      return turnsAt.some((at) => i >= at && i < at + 20) ? { ...s, hr: 72, motionG: 0.6 } : s;
    });
    expect(Math.abs((detect(samples)[0]?.offset ?? 0) - (T0 + ASLEEP_S - 1))).toBeLessThanOrEqual(120);
  });
});

describe('lying still before the band flags sleep', () => {
  const LEAD_S = 15 * 60;
  const ASLEEP_S = 6 * 3600;

  function night(lead: (i: number) => Partial<Sample>, leadS = LEAD_S): Sample[] {
    const out: Sample[] = [];
    for (let i = 0; i < 1800; i++) out.push(sample(T0 + i, { state: 'WAKE', hr: 75, motionG: 0.2, skinTempC: 32 }));
    for (let i = 0; i < leadS; i++) out.push(sample(T0 + 1800 + i, { state: 'STILL', hr: 56, motionG: 0.006, skinTempC: 33.2, ...lead(i) }));
    for (let i = 0; i < ASLEEP_S; i++) out.push(sample(T0 + 1800 + leadS + i, { state: 'SLEEP', hr: 54 + (Math.floor(i / 40) % 3), motionG: 0.006, skinTempC: 33.4 }));
    return out;
  }

  it('starts the night when the wearer lay still and counts the calm minutes after the last movement as asleep', () => {
    const samples = night((i) => (Math.floor(i / 60) === 3 && i % 60 < 10 ? { hr: 66, motionG: 0.3 } : {}));
    const band = sleepPeriods(samples)[0];
    const [period, ...rest] = withStillLeadIn(sleepPeriods(samples), samples);
    expect(rest).toEqual([]);
    expect(period?.onset).toBe(T0 + 1800);
    expect(period?.offset).toBe(band?.offset);
    expect(period?.inBedS).toBe((band?.inBedS ?? 0) + LEAD_S);
    expect(period?.asleepS).toBe((band?.asleepS ?? 0) + LEAD_S - 4 * 60);
    expect(period?.sleepOnset).toBe(T0 + 1800 + 4 * 60);
  });

  it('leaves a night alone when the wearer was moving right up to the band flagging sleep', () => {
    const samples = night(() => ({}), 0);
    expect(withStillLeadIn(sleepPeriods(samples), samples)).toEqual(sleepPeriods(samples));
  });

  it('never reaches back into the sleep before it', () => {
    const samples: Sample[] = [];
    const state = (i: number): Sample['state'] => (i < 3600 ? 'SLEEP' : i < 3600 + 1500 ? 'STILL' : 'SLEEP');
    for (let i = 0; i < 3600 + 1500 + 3600; i++) samples.push(sample(T0 + i, { state: state(i), hr: 55, motionG: 0.006, skinTempC: 33.4 }));
    const periods = withStillLeadIn(sleepPeriods(samples), samples);
    expect(periods).toHaveLength(2);
    const [first, second] = periods;
    expect(second?.onset ?? 0).toBeGreaterThan((first?.onset ?? 0) + (first?.inBedS ?? 0) - 1);
    expect(second?.onset ?? 0).toBeLessThan(T0 + 3600 + 1500);
  });

  it('reaches back at most an hour and not over seconds without skin temperature', () => {
    const long = night(() => ({}), 2 * 3600);
    expect(withStillLeadIn(sleepPeriods(long), long)[0]?.onset).toBe(T0 + 1800 + 3600);
    const offWrist = night((i) => (i < 600 ? { skinTempC: null } : {}));
    expect(withStillLeadIn(sleepPeriods(offWrist), offWrist)[0]?.onset).toBe(T0 + 1800 + 600);
  });
});

describe('time in bed before and after the sleep', () => {
  const WALK_S = 600;
  const PHONE_S = 20 * 60;
  const STILL_S = 10 * 60;
  const SLEEP_S = 6 * 3600;

  function evening(phoneS = PHONE_S, steps = true): Sample[] {
    const out: Sample[] = [];
    let t = T0;
    for (let i = 0; i < WALK_S; i++) out.push(sample(t++, { state: 'WAKE', hr: 85, motionG: 0.3, steps: steps ? 1000 + i : null, skinTempC: 32 }));
    for (let i = 0; i < phoneS; i++) out.push(sample(t++, { state: 'WAKE', hr: 67, motionG: 0.05, steps: steps ? 1000 + WALK_S - 1 : null, skinTempC: 33 }));
    for (let i = 0; i < STILL_S; i++) out.push(sample(t++, { state: 'STILL', hr: 56, motionG: 0.006, steps: null, skinTempC: 33.2 }));
    for (let i = 0; i < SLEEP_S; i++) out.push(sample(t++, { state: 'SLEEP', hr: 54 + (Math.floor(i / 40) % 3), motionG: 0.006, steps: null, skinTempC: 33.4 }));
    return out;
  }

  function detect(samples: Sample[]): SleepPeriod[] {
    return withBedTime(withStillLeadIn(withoutAwakeTails(sleepPeriods(samples), samples), samples), samples);
  }

  it('puts the wearer in bed from the last steps before lying still, without adding sleep', () => {
    const samples = evening();
    const withoutBed = withStillLeadIn(withoutAwakeTails(sleepPeriods(samples), samples), samples)[0];
    const period = detect(samples)[0];
    expect(period?.onset).toBe(withoutBed?.onset);
    expect(period?.asleepS).toBe(withoutBed?.asleepS);
    expect(period?.bedOnset).toBe(T0 + WALK_S);
    expect(period?.bedOffset).toBe(period?.offset);
    expect(period?.sleepOnset).toBeGreaterThanOrEqual(period?.onset ?? Infinity);
    expect(period?.sleepOnset).toBeLessThanOrEqual(T0 + WALK_S + PHONE_S + STILL_S);
    expect(period?.inBedS).toBe((period?.offset ?? 0) - T0 - WALK_S + 1);
  });

  it('reaches back at most an hour before lying still, and not at all without step counts', () => {
    const long = detect(evening(2 * 3600))[0];
    expect(long?.bedOnset).toBe((long?.onset ?? 0) - 3600);
    const noSteps = detect(evening(PHONE_S, false))[0];
    expect(noSteps?.bedOnset).toBe(noSteps?.onset);
  });

  it('keeps the band-flagged end as the time in bed after waking', () => {
    const samples = evening();
    for (let i = 0; i < 40 * 60; i++) samples.push(sample(T0 + WALK_S + PHONE_S + STILL_S + SLEEP_S + i, { state: 'SLEEP', hr: 70, motionG: i % 60 < 10 ? 0.1 : 0.006, skinTempC: 33.6 }));
    const band = sleepPeriods(samples)[0];
    const period = detect(samples)[0];
    expect(period?.offset ?? Infinity).toBeLessThan(band?.offset ?? 0);
    expect(period?.bedOffset).toBe(band?.offset);
    expect(period?.inBedS).toBe((band?.offset ?? 0) - (period?.bedOnset ?? 0) + 1);
  });
});

describe('HRV and resting heart rate', () => {
  it('recovers a known RMSSD of 40 ms', () => {
    const samples = beatSamples({ start: T0, seconds: 7200, rr: alternating() });
    const r = nightlyHrv(samples, wholeNight(samples));
    expect(r).toMatchObject({ ok: true, algo: CANDIDATE_ALGO.hrvV1 });
    if (r.ok) {
      expect(r.value).toBeCloseTo(40, 6);
      expect(r.coverage).toBeGreaterThan(0.95);
    }
  });

  it('a loose strap with 5 % of beats returns low-coverage for HRV and respiration (Review Focus 3)', () => {
    const rand = lcg(7);
    const samples = beatSamples({
      start: T0,
      seconds: 4 * 3600,
      rr: (t) => 1000 + 50 * Math.sin(2 * Math.PI * 0.25 * t),
      keep: () => rand() < 0.05,
    });
    const night = wholeNight(samples);
    expect(nightlyHrv(samples, night)).toEqual({ ok: false, reason: 'low-coverage', algo: CANDIDATE_ALGO.hrvV1 });
    expect(respiratoryRate(samples, night)).toEqual({ ok: false, reason: 'low-coverage', algo: ALGO.respiratory });
  });

  it('a window with 50 % of expected beats does not count, one with 75 % does', () => {
    const at = (fraction: number) => {
      const rand = lcg(11);
      const samples = beatSamples({ start: T0, seconds: 7200, rr: alternating(), keep: () => rand() < fraction });
      return nightlyHrv(samples, wholeNight(samples));
    };
    expect(at(0.5)).toMatchObject({ ok: false, reason: 'low-coverage' });
    expect(at(0.75).ok).toBe(true);
  });

  it('needs 20 valid windows', () => {
    const ok = beatSamples({ start: T0, seconds: 300 + 19 * 30, rr: alternating() });
    const short = beatSamples({ start: T0, seconds: 300 + 18 * 30, rr: alternating() });
    expect(nightlyHrv(ok, wholeNight(ok)).ok).toBe(true);
    expect(nightlyHrv(short, wholeNight(short))).toMatchObject({ ok: false, reason: 'low-coverage' });
  });

  it('reports no-data, no-sleep and missing-signal', () => {
    const samples = Array.from({ length: 3600 }, (_, i) => sample(T0 + i, { hr: 55, state: 'SLEEP' }));
    expect(nightlyHrv([], nightOf([[T0, T0 + 3599]]))).toMatchObject({ ok: false, reason: 'no-data' });
    expect(nightlyHrv(samples, nightOf([]))).toMatchObject({ ok: false, reason: 'no-sleep' });
    expect(nightlyHrv(samples, nightOf([[T0 + 10_000, T0 + 13_000]]))).toMatchObject({ ok: false, reason: 'no-data' });
    expect(nightlyHrv(samples, nightOf([[T0, T0 + 3599]]))).toMatchObject({ ok: false, reason: 'missing-signal' });
    expect(respiratoryRate(samples, nightOf([[T0, T0 + 3599]]))).toMatchObject({ ok: false, reason: 'missing-signal' });
  });

  it('resting HR is the lowest 5-minute mean', () => {
    const samples = Array.from({ length: 7200 }, (_, i) => sample(T0 + i, { hr: i >= 3000 && i < 3600 ? 48 : 60 }));
    const r = restingHr(samples, wholeNight(samples));
    expect(r).toMatchObject({ ok: true, value: 48, algo: ALGO.restingHr });
  });

  it('resting HR ignores a 5-minute block with fewer than 240 valid seconds', () => {
    const samples = Array.from({ length: 7200 }, (_, i) => {
      const low = i >= 3000 && i < 3300;
      return sample(T0 + i, { hr: low ? (i < 3230 ? 45 : null) : 60 });
    });
    expect(restingHr(samples, wholeNight(samples))).toMatchObject({ ok: true, value: 60 });
    const sparse = samples.map((s, i) => ({ ...s, hr: i % 2 === 0 ? s.hr : null }));
    expect(restingHr(sparse, wholeNight(sparse))).toMatchObject({ ok: false, reason: 'low-coverage' });
  });
});

describe('HRV version 2', () => {
  it('recovers a known RMSSD of 40 ms', () => {
    const samples = beatSamples({ start: T0, seconds: 7200, rr: alternating() });
    const r = nightlyHrvV2(samples, wholeNight(samples));
    expect(r).toMatchObject({ ok: true, algo: ALGO.hrv });
    if (r.ok) {
      expect(r.algo).toBe('hrv.rmssd5m@2');
      expect(r.value.rmssd).toBeCloseTo(40, 6);
      expect(r.value.rejectedShare).toBeLessThan(0.01);
      expect(r.coverage).toBeGreaterThan(0.95);
    }
  });

  it('a 72 % beat share passes version 1 and the 0.70 probe but not 0.75', () => {
    let beat = 0;
    const samples = beatSamples({ start: T0, seconds: 7200, rr: alternating(), keep: () => beat++ % 25 < 18 });
    const night = wholeNight(samples);
    expect(nightlyHrv(samples, night).ok).toBe(true);
    expect(nightlyHrvV2(samples, night, 0.7).ok).toBe(true);
    expect(nightlyHrvV2(samples, night)).toEqual({ ok: false, reason: 'low-coverage', algo: ALGO.hrv });
  });

  const restlessNight = (motion: boolean): Sample[] =>
    beatSamples({ start: T0, seconds: 7200, rr: alternating() }).map((s, i) => ({
      ...s,
      motionG: motion ? (i % 240 < 5 ? 0.1 : 0.002) : null,
    }));

  it('restless seconds throughout the night leave too few windows', () => {
    const samples = restlessNight(true);
    const night = wholeNight(samples);
    expect(nightlyHrvV2(samples, night)).toEqual({ ok: false, reason: 'low-coverage', algo: ALGO.hrv });
    expect(nightlyHrv(samples, night).ok).toBe(true);
  });

  it('a night without motion values is not gated', () => {
    const samples = restlessNight(false);
    expect(nightlyHrvV2(samples, wholeNight(samples)).ok).toBe(true);
  });

  it('a ten-minute gap costs only the windows that touch it', () => {
    const full = beatSamples({ start: T0, seconds: 3 * 3600, rr: alternating() });
    const gapped = full.filter((s) => s.t < T0 + 5400 || s.t >= T0 + 6000);
    const night = wholeNight(full);
    const whole = nightlyHrvV2(full, night);
    const r = nightlyHrvV2(gapped, night);
    expect(r.ok && whole.ok).toBe(true);
    if (r.ok && whole.ok) {
      expect(r.value.rmssd).toBeCloseTo(40, 0);
      expect(r.coverage).toBeLessThan(whole.coverage);
      expect(r.coverage).toBeGreaterThan(whole.coverage - 1200 / (3 * 3600));
    }
  });

  it('stores the share of beats set aside', () => {
    const samples = beatSamples({ start: T0, seconds: 1800, hr: 100, rr: (_t, i) => (i % 60 === 59 ? 720 : 600) });
    const r = nightlyHrvV2(samples, wholeNight(samples));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.rejectedShare).toBeCloseTo(0.085, 2);
  });

  it('version 1 with its share keeps the version-1 value and adds what the step rule drops', () => {
    const samples = beatSamples({ start: T0, seconds: 7200, rr: (_t, i) => (i % 50 === 49 ? 1300 : alternating()(0, i)) });
    const night = wholeNight(samples);
    const v1 = nightlyHrv(samples, night);
    const r = nightlyHrvV1WithShare(samples, night);
    expect(v1.ok && r.ok).toBe(true);
    if (v1.ok && r.ok) {
      expect(r).toMatchObject({ algo: CANDIDATE_ALGO.hrvV1, coverage: v1.coverage });
      expect(r.value.rmssd).toBe(v1.value);
      expect(r.value.rejectedShare).toBe(stepRejectedShare(samples.flatMap((s) => s.rr)));
      expect(r.value.rejectedShare).toBeGreaterThan(0.01);
    }
    expect(nightlyHrvV1WithShare([], night)).toEqual({ ok: false, reason: 'no-data', algo: CANDIDATE_ALGO.hrvV1 });
  });
});

describe('resting HR from the three lowest blocks', () => {
  const blocks = (hrs: readonly number[], validS: (block: number) => number = () => 300): Sample[] =>
    hrs.flatMap((hr, b) => Array.from({ length: 300 }, (_, k) => sample(T0 + b * 300 + k, { hr: k < validS(b) ? hr : null })));

  it('averages the three lowest 5-minute blocks', () => {
    const samples = blocks([52, 50, 55, 51, 60]);
    const night = wholeNight(samples);
    expect(restingHr(samples, night)).toMatchObject({ ok: true, value: 50 });
    const r = restingHrLow3(samples, night);
    expect(r).toMatchObject({ ok: true, algo: CANDIDATE_ALGO.restingHr });
    expect(r.algo).toBe('rhr.low3x5m@1');
    if (r.ok) {
      expect(r.value).toBeCloseTo(51, 9);
      expect(r.coverage).toBeCloseTo(1, 9);
    }
  });

  it('averages what there is below three blocks', () => {
    const samples = blocks([50, 54]);
    expect(restingHrLow3(samples, wholeNight(samples))).toMatchObject({ ok: true, value: 52 });
  });

  it('ignores a block with 200 valid seconds', () => {
    const samples = blocks([52, 50, 55, 51, 60], (b) => (b === 1 ? 200 : 300));
    const r = restingHrLow3(samples, wholeNight(samples));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo((51 + 52 + 55) / 3, 9);
  });

  it('reports low-coverage without a full block', () => {
    const samples = blocks([50], () => 200);
    expect(restingHrLow3(samples, wholeNight(samples))).toEqual({ ok: false, reason: 'low-coverage', algo: CANDIDATE_ALGO.restingHr });
  });
});

describe('respiratory rate', () => {
  it.each([9, 14, 18])('recovers synthetic sinus arrhythmia at %i per minute within 0.3', (bpm) => {
    const rand = lcg(bpm);
    const samples = beatSamples({
      start: T0,
      seconds: 1800,
      rr: (t) => 950 + 45 * Math.sin((2 * Math.PI * bpm * t) / 60) + (rand() - 0.5) * 10,
    });
    const r = respiratoryRate(samples, wholeNight(samples));
    expect(r.ok).toBe(true);
    if (r.ok) expect(Math.abs(r.value.perMin - bpm)).toBeLessThanOrEqual(0.3);
  });
});

describe('share of minutes with clear breathing', () => {
  const shareOf = (rr: (t: number, i: number) => number): number => {
    const samples = beatSamples({ start: T0, seconds: 3600, rr });
    const r = respiratoryRate(samples, wholeNight(samples));
    if (!r.ok) throw new Error(r.reason);
    return r.value.clearShare;
  };
  const breath = (t: number): number => 45 * Math.sin((2 * Math.PI * 15 * t) / 60);

  it('is high when breathing shows in every minute and low in noise', () => {
    const rand = lcg(3);
    expect(shareOf((t) => 950 + breath(t) + (rand() - 0.5) * 10)).toBeGreaterThan(0.9);
    expect(shareOf(() => 1000 + (rand() - 0.5) * 120)).toBeLessThan(RESP_CLEAR_SHARE);
  });

  it('counts the minutes', () => {
    const rand = lcg(4);
    const share = shareOf((t) => (t < 1800 ? 950 + breath(t) + (rand() - 0.5) * 10 : 950 + (rand() - 0.5) * 120));
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it('comes with the second version as well', () => {
    const rand = lcg(5);
    const samples = beatSamples({ start: T0, seconds: 3600, rr: (t) => 950 + breath(t) + (rand() - 0.5) * 10 });
    const r = respiratoryRateV2(samples, wholeNight(samples));
    expect(r.ok && r.value.clearShare).toBeGreaterThan(0.9);
  });
});

describe('respiratory rate version 2', () => {
  function breathing(bpm: number, beats: number, insertAt: number | null = null): number[] {
    const rand = lcg(bpm);
    const rr: number[] = [];
    let t = 0;
    for (let i = 0; i < beats; i++) {
      const v = i === insertAt ? 2000 : Math.round(950 + 45 * Math.sin((2 * Math.PI * bpm * t) / 60) + (rand() - 0.5) * 10);
      rr.push(v);
      t += v / 1000;
    }
    return rr;
  }

  function whiteNoise(): number[] {
    const rand = lcg(7);
    return Array.from({ length: 3000 }, () => Math.round(1000 + (rand() - 0.5) * 120));
  }

  it.each([9, 14, 18])('recovers %i breaths per minute within 0.3', (bpm) => {
    const rand = lcg(bpm);
    const samples = beatSamples({
      start: T0,
      seconds: 1800,
      rr: (t) => 950 + 45 * Math.sin((2 * Math.PI * bpm * t) / 60) + (rand() - 0.5) * 10,
    });
    const r = respiratoryRateV2(samples, wholeNight(samples));
    expect(r).toMatchObject({ ok: true, algo: CANDIDATE_ALGO.respiratory });
    expect(r.algo).toBe('resp.rsa@2');
    if (r.ok) expect(Math.abs(r.value.perMin - bpm)).toBeLessThanOrEqual(0.3);
  });

  it('drops windows of white R-R noise', () => {
    const rr = whiteNoise();
    const v2 = respiratoryWindowsV2(rr);
    expect(v2.length).toBeGreaterThan(40);
    expect(v2.filter((w) => w.breathsPerMin === null).length / v2.length).toBeGreaterThanOrEqual(0.95);
    expect(respiratoryWindows(rr).every((w) => w.breathsPerMin !== null)).toBe(true);
  });

  it('keeps the true time across a rejected interval', () => {
    const rr = breathing(15, 1800, 900);
    let end = 0;
    for (let i = 0; i <= 900; i++) end += (rr[i] ?? 0) / 1000;
    const hit = respiratoryWindowsV2(rr).find((w) => w.startS <= end && end < w.endS);
    expect(hit?.breathsPerMin ?? 0).toBeCloseTo(15, 0);
    if (hit?.breathsPerMin !== null && hit?.breathsPerMin !== undefined) expect(Math.abs(hit.breathsPerMin - 15)).toBeLessThanOrEqual(0.3);
    const samples = beatSamples({ start: T0, seconds: 1800, rr: (_t, i) => rr[i] ?? 950 });
    const r = respiratoryRateV2(samples, wholeNight(samples));
    expect(r.ok).toBe(true);
    if (r.ok) expect(Math.abs(r.value.perMin - 15)).toBeLessThanOrEqual(0.3);
  });

  it('keeps the true time when merged beats are set aside', () => {
    const rand = lcg(15);
    const rr: number[] = [];
    let t = 0;
    let carry = 0;
    for (let i = 0; i < 3000; i++) {
      const v = Math.round(950 + 45 * Math.sin((2 * Math.PI * 15 * t) / 60) + (rand() - 0.5) * 10);
      t += v / 1000;
      if (i % 30 === 29) {
        carry = v;
        continue;
      }
      rr.push(v + carry);
      carry = 0;
    }
    const rates = respiratoryWindowsV2(rr).flatMap((w) => (w.breathsPerMin === null ? [] : [w.breathsPerMin]));
    expect(rates.length).toBeGreaterThan(40);
    expect(Math.abs((median(rates) ?? 0) - 15)).toBeLessThanOrEqual(0.3);
  });

  it('minPeakFraction 0 keeps every window that has a peak', () => {
    const windows = respiratoryWindowsV2(whiteNoise(), { minPeakFraction: 0 });
    expect(windows.length).toBeGreaterThan(40);
    expect(windows.every((w) => w.breathsPerMin !== null && w.peakFraction !== null)).toBe(true);
  });

  it('a gated window still reports its peak share', () => {
    const windows = respiratoryWindowsV2(whiteNoise());
    const gated = windows.filter((w) => w.breathsPerMin === null);
    expect(gated.length).toBeGreaterThan(0);
    expect(gated.every((w) => w.peakFraction !== null && w.peakFraction < RESP_MIN_PEAK_FRACTION)).toBe(true);
  });
});

describe('SpO2', () => {
  function window(start: number, values: number[]): Sample[] {
    return values.map((v, i) => sample(start + i, { spo2Raw: v, state: 'SLEEP' }));
  }

  it('accepts only 70-100 and needs 5 valid seconds per window', () => {
    const samples = [
      ...window(T0, [97, 96, 69, 160, 96, 97, 98]),
      ...window(T0 + 1200, [99, 100, 16, 0, 128]),
      ...window(T0 + 2400, [70, 71, 72, 73, 101]),
    ];
    const w = spo2Windows(samples);
    expect(w).toEqual([{ start: T0, percent: 97, validSeconds: 5 }]);
  });

  it('bridges a 2 s gap inside a window and splits at a larger one', () => {
    const samples = [
      ...window(T0, [95, 95, 95]),
      ...window(T0 + 4, [96, 96, 96]),
      ...window(T0 + 10, [90, 90, 90, 90, 90]),
    ];
    expect(spo2Windows(samples)).toEqual([
      { start: T0, percent: 95.5, validSeconds: 6 },
      { start: T0 + 10, percent: 90, validSeconds: 5 },
    ]);
  });

  it('a night needs 3 valid windows', () => {
    const good = (k: number) => window(T0 + k * 1200, [95, 96, 96, 97, 96, 95]);
    const two = [...good(0), ...good(1), ...window(T0 + 2400, [160, 160, 160])];
    const three = [...two, ...good(3)];
    const night = nightOf([[T0, T0 + 4 * 1200]]);
    expect(nightlySpo2(two, night)).toMatchObject({ ok: false, reason: 'low-coverage', algo: ALGO.spo2 });
    const r = nightlySpo2(three, night);
    expect(r).toMatchObject({ ok: true, value: 96, coverage: 0.75 });
  });

  it('takes the middle window, so one low window does not pull the night down', () => {
    const at = (k: number, percent: number) => window(T0 + k * 1200, Array.from({ length: 6 }, () => percent));
    const night = nightOf([[T0, T0 + 5 * 1200]]);
    expect(nightlySpo2([...at(0, 96), ...at(1, 97), ...at(2, 96), ...at(3, 82), ...at(4, 97)], night)).toMatchObject({ ok: true, value: 96, coverage: 1 });
  });

  it('reports missing-signal without any SpO2 bytes', () => {
    const samples = Array.from({ length: 100 }, (_, i) => sample(T0 + i, { spo2Raw: i % 2 === 0 ? 0 : null }));
    expect(nightlySpo2(samples, nightOf([[T0, T0 + 99]]))).toMatchObject({ ok: false, reason: 'missing-signal' });
  });
});

describe('skin temperature', () => {
  it('reports mean and deviation against the baseline', () => {
    const samples = Array.from({ length: 3600 }, (_, i) => sample(T0 + i, { skinTempC: i % 2 === 0 ? 33 : 34 }));
    const night = nightOf([[T0, T0 + 3599]]);
    const r = nightlySkinTemp(samples, night, 33.2);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.meanC).toBeCloseTo(33.5, 9);
      expect(r.value.deviationC).toBeCloseTo(0.3, 9);
    }
    const none = nightlySkinTemp(samples, night, null);
    expect(none.ok && none.value.deviationC).toBeNull();
  });

  it('a handful of readings is low-coverage', () => {
    const samples = Array.from({ length: 3600 }, (_, i) => sample(T0 + i, { skinTempC: i < 100 ? 33 : null }));
    expect(nightlySkinTemp(samples, nightOf([[T0, T0 + 3599]]), null)).toMatchObject({ ok: false, reason: 'low-coverage' });
  });

  const nightsAt = (count: number, meanC: number | null, flagged = false): SkinNight[] => Array.from({ length: count }, () => ({ meanC, flagged }));

  it('version 2 is the median of the last 28 nights', () => {
    const history = [...nightsAt(24, 33.1), ...[33.9, 34.0, 33.8, 34.1].map((meanC) => ({ meanC }))];
    expect(SKIN_V2_NIGHTS).toBe(28);
    expect(skinBaselineMedian(history)).toBeCloseTo(33.1, 9);
  });

  it('version 2 looks at the last 28 entries only', () => {
    expect(skinBaselineMedian([...nightsAt(30, 34), ...nightsAt(28, 33.1)])).toBeCloseTo(33.1, 9);
  });

  it('flagged nights stay out', () => {
    expect(skinBaselineMedian([...nightsAt(14, 33.1), ...nightsAt(14, 33.9, true)])).toBeCloseTo(33.1, 9);
  });

  it('needs three unflagged nights', () => {
    expect(skinBaselineMedian([...nightsAt(2, 33.1), ...nightsAt(10, null), ...nightsAt(16, 33.4, true)])).toBeNull();
    expect(skinBaselineMedian(nightsAt(3, 33.1))).toBeCloseTo(33.1, 9);
  });

  it('reports the second sensor over the same seconds, and nothing when it is mostly missing', () => {
    const at = (share: number): Sample[] =>
      Array.from({ length: 3600 }, (_, i) => sample(T0 + i, { skinTempC: i < 3000 ? 33 : null, auxTempC: i < 3000 * share ? 31 : i >= 3000 ? 20 : null }));
    const auxOf = (samples: Sample[]): number | null => {
      const r = nightlySkinTemp(samples, nightOf([[T0, T0 + 3599]]), null);
      if (!r.ok) throw new Error(r.reason);
      return r.value.auxC;
    };
    expect(auxOf(at(1))).toBeCloseTo(31, 9);
    expect(auxOf(at(0.95))).toBeCloseTo(31, 9);
    expect(auxOf(at(0.5))).toBeNull();
    expect(auxOf(at(0))).toBeNull();
  });

  describe('version 3, corrected with the second sensor', () => {
    const roomOf = [24, 27, 25, 29, 26, 30, 28, 25, 29, 24];
    const withRoom = (count: number, slope = 0.5): SkinNight[] => Array.from({ length: count }, (_, i) => ({ meanC: 33 + slope * ((roomOf[i % 10] ?? 0) - 27), auxC: roomOf[i % 10] ?? 0 }));

    it('expects a warmer skin when the second sensor is warmer', () => {
      expect(skinBaselineCorrected(withRoom(20), 27)).toBeCloseTo(33, 1);
      expect(skinBaselineCorrected(withRoom(20), 30)).toBeCloseTo(34.5, 1);
      expect(skinBaselineCorrected(withRoom(20), 24)).toBeCloseTo(31.5, 1);
    });

    it('keeps the slope between 0 and 1', () => {
      const flat = withRoom(20).map((n) => n.meanC ?? 0).reduce((a, b) => a + b, 0) / 20;
      expect(skinBaselineCorrected(withRoom(20, -0.5), 30)).toBeCloseTo(66 - flat, 9);
      const steep = withRoom(20, 3);
      const meanAux = steep.reduce((a, n) => a + (n.auxC ?? 0), 0) / 20;
      const meanSkin = steep.reduce((a, n) => a + (n.meanC ?? 0), 0) / 20;
      expect(skinBaselineCorrected(steep, meanAux + 2)).toBeCloseTo(meanSkin + 2, 9);
    });

    it('stays near the plain mean while the second sensor has hardly varied', () => {
      const still = Array.from({ length: 10 }, (_, i) => ({ meanC: 33 + (i % 2) * 0.4, auxC: 27 + (i % 2) * 0.02 }));
      expect(Math.abs((skinBaselineCorrected(still, 30) ?? 0) - 33.2)).toBeLessThan(0.7);
      expect(skinBaselineCorrected(Array.from({ length: 10 }, () => ({ meanC: 33, auxC: 27 })), 35)).toBeCloseTo(33, 9);
    });

    it('needs seven nights with both sensors that were not unusual, and tonight as well', () => {
      expect(SKIN_V3_MIN_NIGHTS).toBe(7);
      expect(skinBaselineCorrected(withRoom(6), 27)).toBeNull();
      expect(skinBaselineCorrected(withRoom(7), 27)).not.toBeNull();
      expect(skinBaselineCorrected([...withRoom(6), { meanC: 33, auxC: 27, flagged: true }, { meanC: 33 }, { meanC: null, auxC: 27 }], 27)).toBeNull();
      expect(skinBaselineCorrected(withRoom(20), null)).toBeNull();
    });

    it('looks at the last 28 nights only', () => {
      const old = Array.from({ length: 30 }, () => ({ meanC: 40, auxC: 27 }));
      expect(skinBaselineCorrected([...old, ...withRoom(28)], 27)).toBeCloseTo(skinBaselineCorrected(withRoom(28), 27) ?? 0, 9);
    });

    it('is the only calculation that needs the second sensor', () => {
      expect(Object.values({ ...ALGO, ...CANDIDATE_ALGO }).filter(usesSecondSensor)).toEqual([CANDIDATE_ALGO.skinTempCorrected]);
    });
  });
});

describe('performance', () => {
  it('processes a 30 000-second night and an 86 400-second day quickly', () => {
    const rand = lcg(3);
    const night = beatSamples({
      start: T0,
      seconds: 30_000,
      rr: (t) => 1000 + 40 * Math.sin((2 * Math.PI * 14 * t) / 60) + (rand() - 0.5) * 20,
    }).map((s, i) => ({ ...s, skinTempC: 33.5, spo2Raw: i % 1200 < 30 ? 96 : 0 }));
    const day: Sample[] = Array.from({ length: 86_400 }, (_, i) =>
      sample(T0 + i, { hr: 60 + Math.round(rand() * 40), state: i > 20_000 && i < 50_000 ? 'SLEEP' : 'WAKE' }),
    );
    const started = performance.now();
    const n = wholeNight(night);
    expect(nightlyHrv(night, n).ok).toBe(true);
    expect(restingHr(night, n).ok).toBe(true);
    expect(respiratoryRate(night, n).ok).toBe(true);
    expect(nightlySpo2(night, n).ok).toBe(true);
    expect(nightlySkinTemp(night, n, null).ok).toBe(true);
    expect(sleepPeriods(day)).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
