import {
  HIGH_FREQ_SYNC_LEAD_S,
  LEAVE_TO_BAND_S,
  SLEEP_GOAL_FRACTION,
  WAKE_SLOP_S,
  goalNeedS,
  isHighFreqSyncWindow,
  phoneMayRing,
  smartWakeDecision,
  type SmartWakeInput,
} from '@/data/smartWake';

const WAKE = 1_800_000_000;
const NEED_S = 8 * 3600;
const SETTLED = [
  { t: WAKE - 660, wake: 0.2, light: 0.5 },
  { t: WAKE - 630, wake: 0.1, light: 0.6 },
];
const goal: SmartWakeInput = { mode: 'goal', wakeAt: WAKE, windowMin: 30, nowS: WAKE - 600, recent: SETTLED, awake: false, asleepS: null, needS: NEED_S };

describe('sleep goal tiers', () => {
  it('scales the need by the goal', () => {
    expect(SLEEP_GOAL_FRACTION).toEqual({ peak: 1, plan: 0.85, getBy: 0.7 });
    expect(goalNeedS(NEED_S, 'peak')).toBe(NEED_S);
    expect(goalNeedS(NEED_S, 'plan')).toBe(NEED_S * 0.85);
    expect(goalNeedS(NEED_S, 'getBy')).toBe(NEED_S * 0.7);
    expect(goalNeedS(null, 'getBy')).toBeNull();
  });

  it('keeps the full need when no goal is set', () => {
    expect(goalNeedS(NEED_S, null)).toBe(NEED_S);
    expect(goalNeedS(NEED_S, undefined)).toBe(NEED_S);
    for (const asleepS of [6 * 3600, 7.9 * 3600, 8 * 3600, 9 * 3600]) {
      const plain = smartWakeDecision({ ...goal, asleepS });
      expect(smartWakeDecision({ ...goal, asleepS, sleepGoal: null })).toEqual(plain);
      expect(smartWakeDecision({ ...goal, asleepS, sleepGoal: 'peak' })).toEqual(plain);
    }
  });

  it('rings earlier for a lower goal', () => {
    const asleepS = 6 * 3600;
    expect(smartWakeDecision({ ...goal, asleepS }).kind).toBe('check');
    expect(smartWakeDecision({ ...goal, asleepS, sleepGoal: 'plan' }).kind).toBe('check');
    expect(smartWakeDecision({ ...goal, asleepS: 7 * 3600, sleepGoal: 'plan' })).toEqual({ kind: 'ring', reason: 'goal' });
    expect(smartWakeDecision({ ...goal, asleepS, sleepGoal: 'getBy' })).toEqual({ kind: 'ring', reason: 'goal' });
  });

  it('leaves window mode alone', () => {
    const window: SmartWakeInput = { ...goal, mode: 'window', nowS: WAKE - 600, asleepS: 6 * 3600 };
    expect(smartWakeDecision({ ...window, sleepGoal: 'getBy' })).toEqual(smartWakeDecision(window));
  });
});

describe('high-frequency sync window', () => {
  it('runs from two hours before the wake time up to it', () => {
    expect(HIGH_FREQ_SYNC_LEAD_S).toBe(7200);
    expect(isHighFreqSyncWindow(WAKE, WAKE - 7201)).toBe(false);
    expect(isHighFreqSyncWindow(WAKE, WAKE - 7200)).toBe(true);
    expect(isHighFreqSyncWindow(WAKE, WAKE - 1)).toBe(true);
    expect(isHighFreqSyncWindow(WAKE, WAKE)).toBe(false);
    expect(isHighFreqSyncWindow(WAKE, WAKE + 60)).toBe(false);
  });
});

describe('wake slop', () => {
  it('matches the time left to the band', () => {
    expect(WAKE_SLOP_S).toBe(LEAVE_TO_BAND_S);
  });

  it('lets the phone ring only before the slop', () => {
    expect(phoneMayRing(WAKE, WAKE - 121)).toBe(true);
    expect(phoneMayRing(WAKE, WAKE - 120)).toBe(false);
    expect(phoneMayRing(WAKE, WAKE + 5)).toBe(false);
  });

  it('hands the last two minutes to the band even when the goal is met', () => {
    expect(smartWakeDecision({ ...goal, nowS: WAKE - 120, asleepS: 9 * 3600 })).toEqual({ kind: 'band' });
    expect(smartWakeDecision({ ...goal, nowS: WAKE - 121, asleepS: 9 * 3600 })).toEqual({ kind: 'ring', reason: 'goal' });
  });
});
