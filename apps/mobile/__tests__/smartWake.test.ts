import { DEFAULT_ALARM_PLAN } from '@/data/alarm';
import { mainNightSpan } from '@/data/dailyDerived';
import { CHECK_EVERY_S, GOAL_WINDOW_S, REARM_AFTER_S, rearmDue, smartWakeDecision, smartWakeNeedS, wakeJob, windowStart, type RecentEpoch, type SmartWakeInput } from '@/data/smartWake';

import { LAST_NIGHT_NEED_S, TONIGHT_NEED_S, tonightDays } from './support/tonightDays';

const WAKE = 1_800_000_000;
const base: SmartWakeInput = { mode: 'window', wakeAt: WAKE, windowMin: 30, nowS: WAKE - 20 * 60, recent: null, awake: false, asleepS: null, needS: null };
const epoch = (t: number, wake: number, light: number): RecentEpoch => ({ t, wake, light });

describe('smartWakeDecision', () => {
  it('waits for the start of the window', () => {
    expect(smartWakeDecision({ ...base, nowS: WAKE - 3600 })).toEqual({ kind: 'check', at: WAKE - 1800 });
    expect(windowStart('goal', WAKE, 30)).toBe(WAKE - GOAL_WINDOW_S);
  });

  it('rings at a light moment in the window', () => {
    const now = base.nowS;
    expect(smartWakeDecision({ ...base, recent: [epoch(now - 60, 0.2, 0.5), epoch(now - 30, 0.1, 0.6)] })).toEqual({ kind: 'ring', reason: 'light' });
  });

  it('keeps checking during deep or REM sleep and leaves the last minutes to the band', () => {
    const now = base.nowS;
    expect(smartWakeDecision({ ...base, recent: [epoch(now - 60, 0.05, 0.2), epoch(now - 30, 0.05, 0.25)] })).toEqual({ kind: 'check', at: now + CHECK_EVERY_S });
    expect(smartWakeDecision({ ...base, nowS: WAKE - 200 })).toEqual({ kind: 'check', at: WAKE - 120 });
    expect(smartWakeDecision({ ...base, nowS: WAKE - 100 })).toEqual({ kind: 'band' });
  });

  it('ignores stale or too few epochs', () => {
    const now = base.nowS;
    expect(smartWakeDecision({ ...base, recent: [epoch(now - 3600, 0.9, 0.1), epoch(now - 3570, 0.9, 0.1)] }).kind).toBe('check');
    expect(smartWakeDecision({ ...base, recent: [epoch(now - 30, 0.9, 0.1)] }).kind).toBe('check');
  });

  it('rings in the window when the band says the wearer is already awake', () => {
    expect(smartWakeDecision({ ...base, awake: true })).toEqual({ kind: 'ring', reason: 'awake' });
    expect(smartWakeDecision({ ...base, awake: true, nowS: WAKE - 3600 }).kind).toBe('check');
  });

  it('rings once the sleep need is met in goal mode', () => {
    const goal: SmartWakeInput = { ...base, mode: 'goal', nowS: WAKE - 3600, needS: 8 * 3600 };
    expect(smartWakeDecision({ ...goal, asleepS: 7.5 * 3600 }).kind).toBe('check');
    expect(smartWakeDecision({ ...goal, asleepS: 8 * 3600 })).toEqual({ kind: 'ring', reason: 'goal' });
    expect(smartWakeDecision({ ...goal, asleepS: 9 * 3600, needS: null }).kind).toBe('check');
  });
});

describe('the need goal mode wakes for', () => {
  const days = tonightDays();
  const today = days[days.length - 1];
  const lastNight = today === undefined ? null : mainNightSpan(today);
  if (today === undefined || lastNight === null) throw new Error('no fixture night');

  it('is tonight’s need while the newest day still ends with last night', () => {
    const onset = today.end - 3600;
    expect(smartWakeNeedS(days, onset)).toBe(TONIGHT_NEED_S);
    const goal: SmartWakeInput = { ...base, mode: 'goal', nowS: WAKE - 3600, asleepS: (LAST_NIGHT_NEED_S + TONIGHT_NEED_S) / 2 };
    expect(smartWakeDecision({ ...goal, needS: LAST_NIGHT_NEED_S })).toEqual({ kind: 'ring', reason: 'goal' });
    expect(smartWakeDecision({ ...goal, needS: smartWakeNeedS(days, onset) }).kind).toBe('check');
  });

  it('is tonight’s need after midnight, before the night shows up in the newest day', () => {
    const DAY = 86_400;
    const midnight = today.start - ((((today.start + today.tzOffsetS) % DAY) + DAY) % DAY) + DAY;
    const missing = { value: null, reason: 'no-sleep', coverage: null, algo: 'test@1' };
    const sliver = { ...today, start: midnight, end: midnight + 2 * 3600, loadSoFar: null, sleep: { ...today.sleep, need: missing, debt: missing, asleepS: null, periods: [] } };
    expect(smartWakeNeedS([...days, sliver], midnight + 1800)).toBe(TONIGHT_NEED_S);
    const goal: SmartWakeInput = { ...base, mode: 'goal', nowS: WAKE - 3600, needS: smartWakeNeedS([...days, sliver], midnight + 1800), asleepS: TONIGHT_NEED_S };
    expect(smartWakeDecision(goal)).toEqual({ kind: 'ring', reason: 'goal' });
  });

  it('is the stored need once the night in progress is the newest day’s own night', () => {
    expect(smartWakeNeedS(days, lastNight.onset + 600)).toBe(LAST_NIGHT_NEED_S);
    expect(smartWakeNeedS([], null)).toBeNull();
  });
});

describe('wakeJob', () => {
  const plan = { ...DEFAULT_ALARM_PLAN, enabled: true, days: [1, 2, 3, 4, 5] };
  const armed = { wakeAt: WAKE, armedAt: WAKE - 3600 * 8, confirmed: true, rangEarlyAt: null };
  const now = WAKE - 3600 * 6;

  it('wakes the phone after an exact ring to set the next alarm', () => {
    expect(wakeJob(plan, armed, now, true)).toEqual({ kind: 'rearm', at: WAKE + REARM_AFTER_S });
  });

  it('checks the night first for a smart alarm, and re-arms once it rang early', () => {
    expect(wakeJob({ ...plan, mode: 'window', windowMin: 30 }, armed, now, true)).toEqual({ kind: 'smart', at: WAKE - 1800 });
    expect(wakeJob({ ...plan, mode: 'goal' }, { ...armed, rangEarlyAt: WAKE - 600 }, now, true)).toEqual({ kind: 'rearm', at: WAKE + REARM_AFTER_S });
  });

  it('schedules nothing without the scheduler, an armed alarm or an enabled plan', () => {
    expect(wakeJob(plan, armed, now, false)).toBeNull();
    expect(wakeJob(plan, null, now, true)).toBeNull();
    expect(wakeJob({ ...plan, enabled: false }, armed, now, true)).toBeNull();
    expect(wakeJob(plan, { ...armed, confirmed: false }, now, true)).toBeNull();
    expect(wakeJob(plan, armed, WAKE + 10, true)).toBeNull();
  });

  it('knows when a passed alarm needs the next one', () => {
    expect(rearmDue(plan, armed, WAKE + 200)).toBe(true);
    expect(rearmDue(plan, armed, WAKE - 200)).toBe(false);
    expect(rearmDue({ ...plan, enabled: false }, armed, WAKE + 200)).toBe(false);
  });
});
