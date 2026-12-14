import {
  DEFAULT_ALARM_PLAN,
  EVERY_DAY,
  scheduledAt,
  toggleDay,
  alarmTask,
  activeOneDay,
  activeSkip,
  canStillRing,
  comingAlarmWake,
  heldUntil,
  nextRing,
  oneDayFor,
  skipNext,
  withOneDayTime,
  confirmedAlarm,
  nextWakeAt,
  followingWakeAt,
  rangEarly,
  rangForThisAlarm,
  parseAlarmPlan,
  parseArmedAlarm,
  serializeAlarmPlan,
  serializeArmedAlarm,
  shiftMinutes,
  type AlarmPlan,
} from '@/data/alarm';

const local = (day: number, hour: number, minute: number, second = 0): Date => new Date(2026, 10, day, hour, minute, second);
const unix = (date: Date): number => Math.floor(date.getTime() / 1000);
const PLAN: AlarmPlan = { enabled: true, minutes: 7 * 60, mode: 'exact', windowMin: 30, days: EVERY_DAY, skip: null, oneDay: null };

describe('nextWakeAt', () => {
  it('takes the next occurrence of the time of day', () => {
    expect(nextWakeAt(7 * 60, local(26, 22, 0))).toBe(unix(local(27, 7, 0)));
    expect(nextWakeAt(23 * 60, local(26, 22, 0))).toBe(unix(local(26, 23, 0)));
  });

  it('moves to tomorrow when the time is less than a minute away', () => {
    expect(nextWakeAt(7 * 60, local(27, 6, 59, 30))).toBe(unix(local(28, 7, 0)));
  });
});

describe('alarmTask', () => {
  it('arms an enabled plan that the band does not hold yet', () => {
    expect(alarmTask(PLAN, null, local(26, 22, 0))).toEqual({ kind: 'arm', wakeAt: unix(local(27, 7, 0)) });
  });

  it('leaves a matching alarm alone, also in the last minute before it rings', () => {
    const armed = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 21, 0)), confirmed: true, rangEarlyAt: null };
    expect(alarmTask(PLAN, armed, local(26, 22, 0))).toEqual({ kind: 'none' });
    expect(alarmTask(PLAN, armed, local(27, 6, 59, 30))).toEqual({ kind: 'none' });
  });

  it('re-arms for the next day once the alarm has passed, and after a time change', () => {
    const armed = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 21, 0)), confirmed: true, rangEarlyAt: null };
    expect(alarmTask(PLAN, armed, local(27, 9, 0))).toEqual({ kind: 'arm', wakeAt: unix(local(28, 7, 0)) });
    expect(alarmTask({ ...PLAN, minutes: 6 * 60 + 30 }, armed, local(26, 22, 0))).toEqual({ kind: 'arm', wakeAt: unix(local(27, 6, 30)) });
  });

  it('treats an alarm that was sent but never confirmed as possibly armed', () => {
    const attempt = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 21, 0)), confirmed: false, rangEarlyAt: null };
    expect(alarmTask(PLAN, attempt, local(26, 22, 0))).toEqual({ kind: 'arm', wakeAt: unix(local(27, 7, 0)) });
    expect(alarmTask({ ...PLAN, enabled: false }, attempt, local(26, 22, 0))).toEqual({ kind: 'cancel' });
    expect(confirmedAlarm(attempt, unix(local(26, 22, 0)))).toBeNull();
    expect(confirmedAlarm({ ...attempt, confirmed: true, rangEarlyAt: null }, unix(local(26, 22, 0)))).not.toBeNull();
  });

  it('keeps the next morning set after a smart wake rang early, and cancels it when switched off', () => {
    const rangAt = unix(local(27, 6, 40));
    const tomorrow = { wakeAt: unix(local(28, 7, 0)), armedAt: rangAt, confirmed: true, rangEarlyAt: rangAt };
    expect(alarmTask(PLAN, tomorrow, local(27, 6, 45))).toEqual({ kind: 'none' });
    expect(alarmTask(PLAN, tomorrow, local(27, 7, 30))).toEqual({ kind: 'none' });
    expect(alarmTask({ ...PLAN, enabled: false }, tomorrow, local(27, 6, 45))).toEqual({ kind: 'cancel' });
    expect(confirmedAlarm(tomorrow, unix(local(27, 6, 45)))).toBe(tomorrow);
    expect(rangForThisAlarm(tomorrow)).toBe(false);
    expect(rangEarly(tomorrow, unix(local(27, 6, 45)))).toBe(rangAt);
    expect(rangEarly(tomorrow, unix(local(28, 6, 45)))).toBeNull();
  });

  it('keeps today\'s record while the next morning could not be set yet', () => {
    const rangAt = unix(local(27, 6, 40));
    const today = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 21, 0)), confirmed: true, rangEarlyAt: rangAt };
    expect(rangForThisAlarm(today)).toBe(true);
    expect(alarmTask(PLAN, today, local(27, 6, 45))).toEqual({ kind: 'none' });
    expect(alarmTask(PLAN, today, local(27, 7, 30))).toEqual({ kind: 'arm', wakeAt: unix(local(28, 7, 0)) });
    expect(followingWakeAt(7 * 60, unix(local(27, 7, 0)))).toBe(unix(local(28, 7, 0)));
  });

  it('keeps the wall-clock time across a daylight saving change', () => {
    const before = new Date(2026, 2, 28, 22, 0);
    const wake = new Date(nextWakeAt(7 * 60, before) * 1000);
    expect([wake.getDate(), wake.getHours(), wake.getMinutes()]).toEqual([29, 7, 0]);
  });

  it('cancels a pending alarm when the plan is off, and does nothing after it rang', () => {
    const armed = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 21, 0)), confirmed: true, rangEarlyAt: null };
    const off = { ...PLAN, enabled: false };
    expect(alarmTask(off, armed, local(26, 22, 0))).toEqual({ kind: 'cancel' });
    expect(alarmTask(off, armed, local(27, 8, 0))).toEqual({ kind: 'none' });
    expect(alarmTask(off, null, local(26, 22, 0))).toEqual({ kind: 'none' });
  });
});

describe('stored alarm state', () => {
  it('round-trips the plan and falls back to the default for anything damaged', () => {
    expect(parseAlarmPlan(serializeAlarmPlan(PLAN))).toEqual(PLAN);
    expect(parseAlarmPlan(null)).toEqual(DEFAULT_ALARM_PLAN);
    expect(parseAlarmPlan('{nope')).toEqual(DEFAULT_ALARM_PLAN);
    expect(parseAlarmPlan(JSON.stringify({ ...PLAN, minutes: 1440 }))).toEqual(DEFAULT_ALARM_PLAN);
    expect(parseAlarmPlan(JSON.stringify({ ...PLAN, mode: 'snooze' }))).toEqual(DEFAULT_ALARM_PLAN);
    expect(parseAlarmPlan(JSON.stringify({ ...PLAN, windowMin: 10 }))).toEqual(DEFAULT_ALARM_PLAN);
  });

  it('round-trips the armed alarm and rejects damaged values', () => {
    const armed = { wakeAt: 1_800_000_000, armedAt: 1_799_990_000, confirmed: false, rangEarlyAt: null };
    expect(parseArmedAlarm(serializeArmedAlarm(armed))).toEqual(armed);
    expect(parseArmedAlarm(JSON.stringify({ wakeAt: 1_800_000_000, armedAt: 1_799_990_000 }))).toEqual({ ...armed, confirmed: true, rangEarlyAt: null });
    expect(parseArmedAlarm(JSON.stringify({ ...armed, confirmed: 'yes' }))).toBeNull();
    expect(parseArmedAlarm(null)).toBeNull();
    expect(parseArmedAlarm(JSON.stringify({ wakeAt: 'soon', armedAt: 1 }))).toBeNull();
    expect(parseArmedAlarm(JSON.stringify({ wakeAt: 0, armedAt: 1 }))).toBeNull();
  });

  it('wraps the time of day', () => {
    expect(shiftMinutes(5, -15)).toBe(1430);
    expect(shiftMinutes(1430, 15)).toBe(5);
  });
});

describe('repeat days and overrides', () => {
  const WEEKDAYS = [1, 2, 3, 4, 5];

  it('skips days the alarm does not repeat on', () => {
    expect(nextWakeAt(7 * 60, local(27, 22, 0), WEEKDAYS)).toBe(unix(local(30, 7, 0)));
    expect(nextWakeAt(7 * 60, local(26, 22, 0), WEEKDAYS)).toBe(unix(local(27, 7, 0)));
    expect(nextWakeAt(7 * 60, local(26, 22, 0), [])).toBe(unix(local(27, 7, 0)));
  });

  it('re-arms for the next repeat day after a ring and keeps a valid alarm', () => {
    const plan = { ...PLAN, days: WEEKDAYS };
    const friday = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 21, 0)), confirmed: true, rangEarlyAt: null };
    expect(alarmTask(plan, friday, local(26, 22, 0))).toEqual({ kind: 'none' });
    expect(alarmTask(plan, friday, local(27, 9, 0))).toEqual({ kind: 'arm', wakeAt: unix(local(30, 7, 0)) });
    expect(followingWakeAt(7 * 60, unix(local(27, 7, 0)), WEEKDAYS)).toBe(unix(local(30, 7, 0)));
  });

  it('moves the time on a day with an override and re-arms an alarm that no longer matches', () => {
    const overrides = [{ date: '2026-11-27', minutes: 5 * 60 + 30 }];
    expect(nextWakeAt(7 * 60, local(26, 22, 0), EVERY_DAY, overrides)).toBe(unix(local(27, 5, 30)));
    expect(scheduledAt(unix(local(27, 5, 30)), 7 * 60, EVERY_DAY, overrides)).toBe(true);
    expect(scheduledAt(unix(local(27, 7, 0)), 7 * 60, EVERY_DAY, overrides)).toBe(false);
    const old = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 21, 0)), confirmed: true, rangEarlyAt: null };
    expect(alarmTask(PLAN, old, local(26, 22, 0), overrides)).toEqual({ kind: 'arm', wakeAt: unix(local(27, 5, 30)) });
    expect(nextWakeAt(7 * 60, local(26, 22, 0), [1], overrides)).toBe(unix(local(27, 5, 30)));
    expect(scheduledAt(unix(local(27, 5, 30)), 7 * 60, [1], overrides)).toBe(true);
    expect(nextWakeAt(7 * 60, local(27, 9, 0), [1], overrides)).toBe(unix(local(30, 7, 0)));
  });

  it('stores the days, reads old plans as every day and never empties the set', () => {
    const plan = { ...PLAN, days: WEEKDAYS };
    expect(parseAlarmPlan(serializeAlarmPlan(plan))).toEqual(plan);
    expect(parseAlarmPlan(JSON.stringify({ enabled: true, minutes: 420, mode: 'exact', windowMin: 30 })).days).toEqual(EVERY_DAY);
    expect(parseAlarmPlan(JSON.stringify({ ...plan, days: [9] })).days).toEqual(EVERY_DAY);
    expect(parseAlarmPlan(JSON.stringify({ ...plan, days: [] })).days).toEqual(EVERY_DAY);
    expect(toggleDay([1, 2], 2)).toEqual([1]);
    expect(toggleDay([1], 1)).toEqual([1]);
    expect(toggleDay([5, 1], 0)).toEqual([0, 1, 5]);
  });
});

describe('comingAlarmWake', () => {
  const thursdayEvening = local(26, 22, 0);

  it('is null while the alarm is off', () => {
    expect(comingAlarmWake({ ...PLAN, enabled: false }, thursdayEvening)).toBeNull();
  });

  it('gives the next ring when it falls in the coming day', () => {
    expect(comingAlarmWake(PLAN, thursdayEvening)).toEqual({ wakeAt: unix(local(27, 7, 0)), minutes: 420 });
  });

  it('uses the end of a smart-wake window, the latest the band wakes you', () => {
    for (const mode of ['window', 'goal'] as const) {
      expect(comingAlarmWake({ ...PLAN, mode, windowMin: 30, minutes: 6 * 60 + 45 }, thursdayEvening)?.minutes).toBe(405);
    }
  });

  it('is null when the alarm skips the coming day', () => {
    const weekdays = { ...PLAN, days: [1, 2, 3, 4, 5] };
    expect(comingAlarmWake(weekdays, local(27, 22, 0))).toBeNull();
    expect(comingAlarmWake(weekdays, local(29, 22, 0))?.minutes).toBe(420);
  });

  it('follows a wake-day override', () => {
    expect(comingAlarmWake(PLAN, thursdayEvening, [{ date: '2026-11-27', minutes: 330 }])?.minutes).toBe(330);
  });
});

describe('skipping one ring', () => {
  const thursdayEvening = local(26, 22, 0);

  it('skips only the next ring and keeps the weekly days', () => {
    const skipped = skipNext(PLAN, thursdayEvening);
    expect(skipped.skip).toBe('2026-11-27');
    expect(skipped.days).toEqual(PLAN.days);
    expect(nextRing(skipped, thursdayEvening)).toEqual({ wakeAt: unix(local(28, 7, 0)), minutes: 420 });
    expect(activeSkip(skipped, thursdayEvening)).toBe(unix(local(27, 7, 0)));
  });

  it('moves the band alarm past the skipped ring and back on undo', () => {
    const armed = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 20, 0)), confirmed: true, rangEarlyAt: null };
    const skipped = skipNext(PLAN, thursdayEvening);
    expect(alarmTask(skipped, armed, thursdayEvening)).toEqual({ kind: 'arm', wakeAt: unix(local(28, 7, 0)) });
    const moved = { ...armed, wakeAt: unix(local(28, 7, 0)) };
    expect(alarmTask(skipped, moved, thursdayEvening)).toEqual({ kind: 'none' });
    expect(alarmTask({ ...skipped, skip: null }, moved, thursdayEvening)).toEqual({ kind: 'arm', wakeAt: unix(local(27, 7, 0)) });
  });

  it('wins over a wake-day override for the same date', () => {
    const overrides = [{ date: '2026-11-27', minutes: 330 }];
    const skipped = skipNext(PLAN, thursdayEvening, overrides);
    expect(skipped.skip).toBe('2026-11-27');
    expect(nextRing(skipped, thursdayEvening, overrides).wakeAt).toBe(unix(local(28, 7, 0)));
    expect(activeSkip(skipped, thursdayEvening, overrides)).toBe(unix(local(27, 5, 30)));
  });

  it('skips the ring the band now holds after an early smart ring', () => {
    const smart: AlarmPlan = { ...PLAN, mode: 'goal' };
    const rangAt = local(27, 6, 40);
    const armed = { wakeAt: unix(local(28, 7, 0)), armedAt: unix(rangAt), confirmed: true, rangEarlyAt: unix(rangAt) };
    const now = local(27, 6, 45);
    expect(nextRing(smart, now, [], armed).wakeAt).toBe(unix(local(28, 7, 0)));
    const skipped = skipNext(smart, now, [], armed);
    expect(skipped.skip).toBe('2026-11-28');
    expect(alarmTask(skipped, armed, now)).toEqual({ kind: 'arm', wakeAt: unix(local(29, 7, 0)) });
  });

  it('lets the planner fall back to the usual wake time for the skipped morning', () => {
    expect(comingAlarmWake(skipNext(PLAN, thursdayEvening), thursdayEvening)).toBeNull();
  });

  it('forgets a skip once its ring has passed', () => {
    const skipped = skipNext(PLAN, thursdayEvening);
    expect(activeSkip(skipped, local(27, 7, 1))).toBeNull();
    expect(nextRing(skipped, local(27, 8, 0)).wakeAt).toBe(unix(local(28, 7, 0)));
  });

  it('stores the skip and drops a malformed one', () => {
    const skipped = skipNext(PLAN, thursdayEvening);
    expect(parseAlarmPlan(serializeAlarmPlan(skipped))).toEqual(skipped);
    expect(parseAlarmPlan(JSON.stringify({ ...PLAN, skip: 'tomorrow' })).skip).toBeNull();
    expect(parseAlarmPlan(JSON.stringify({ enabled: true, minutes: 420, mode: 'exact', windowMin: 30 })).skip).toBeNull();
  });
});

describe('another time for one day', () => {
  const thursdayEvening = local(26, 22, 0);
  const friday = '2026-11-27';
  const early = withOneDayTime(PLAN, friday, 330);

  it('moves only that ring and keeps the weekly time and days', () => {
    expect(early).toEqual({ ...PLAN, oneDay: { date: friday, minutes: 330 } });
    expect(nextRing(early, thursdayEvening)).toEqual({ wakeAt: unix(local(27, 5, 30)), minutes: 330 });
    expect(nextRing(early, local(27, 5, 31)).wakeAt).toBe(unix(local(28, 7, 0)));
    expect(activeOneDay(early, thursdayEvening)).toEqual({ wakeAt: unix(local(27, 5, 30)), usual: 420 });
    expect(comingAlarmWake(early, thursdayEvening)?.minutes).toBe(330);
  });

  it.each([
    ['earlier', 330, local(27, 5, 30)],
    ['later', 540, local(27, 9, 0)],
  ])('sets an %s time on the band and puts the usual one back on undo', (_name, minutes, ring) => {
    const plan = withOneDayTime(PLAN, friday, minutes);
    const armed = { wakeAt: unix(local(27, 7, 0)), armedAt: unix(local(26, 20, 0)), confirmed: true, rangEarlyAt: null };
    expect(alarmTask(plan, armed, thursdayEvening)).toEqual({ kind: 'arm', wakeAt: unix(ring) });
    const moved = { ...armed, wakeAt: unix(ring) };
    expect(alarmTask(plan, moved, thursdayEvening)).toEqual({ kind: 'none' });
    expect(alarmTask({ ...plan, oneDay: null }, moved, thursdayEvening)).toEqual({ kind: 'arm', wakeAt: unix(local(27, 7, 0)) });
  });

  it('wins over a wake-day override and gives way to a skip', () => {
    const overrides = [{ date: friday, minutes: 300 }];
    expect(nextRing(early, thursdayEvening, overrides).minutes).toBe(330);
    expect(activeOneDay(early, thursdayEvening, overrides)?.usual).toBe(300);
    const skipped = skipNext(early, thursdayEvening);
    expect(nextRing(skipped, thursdayEvening).wakeAt).toBe(unix(local(28, 7, 0)));
    expect(activeSkip(skipped, thursdayEvening)).toBe(unix(local(27, 5, 30)));
    expect(activeOneDay(skipped, thursdayEvening)).toBeNull();
    expect(nextRing({ ...skipped, skip: null }, thursdayEvening).minutes).toBe(330);
  });

  it('takes the one-day time away when the usual time is chosen', () => {
    expect(withOneDayTime(early, friday, 420).oneDay).toBeNull();
  });

  it('holds an early ring until that date’s usual time has passed', () => {
    expect(heldUntil(early, thursdayEvening)).toBeNull();
    expect(heldUntil(early, local(27, 5, 35))).toBe(unix(local(27, 7, 0)));
    expect(heldUntil(early, local(27, 7, 1))).toBeNull();
  });

  it('holds the next ring after an early smart ring until this morning’s time has passed', () => {
    const rangAt = local(27, 6, 40);
    const armed = { wakeAt: unix(local(28, 7, 0)), armedAt: unix(rangAt), confirmed: true, rangEarlyAt: unix(rangAt) };
    expect(heldUntil({ ...PLAN, mode: 'goal' }, local(27, 6, 45), [], armed)).toBe(unix(local(27, 7, 0)));
    expect(heldUntil({ ...PLAN, mode: 'goal' }, local(27, 7, 1), [], armed)).toBeNull();
  });

  it('drops the one-day time when its weekday is taken out of the repeat days', () => {
    expect(oneDayFor(early.oneDay, [1, 2, 3, 4, 5])).toEqual(early.oneDay);
    expect(oneDayFor(early.oneDay, [1, 2, 3, 4])).toBeNull();
    expect(oneDayFor(null, EVERY_DAY)).toBeNull();
  });

  it('refuses a time that has passed', () => {
    expect(canStillRing(unix(local(26, 21, 0)), thursdayEvening)).toBe(false);
    expect(canStillRing(unix(local(27, 5, 30)), thursdayEvening)).toBe(true);
  });

  it('stores the one-day time and drops a malformed one', () => {
    expect(parseAlarmPlan(serializeAlarmPlan(early))).toEqual(early);
    for (const oneDay of ['x', { date: friday }, { date: 'tomorrow', minutes: 330 }, { date: friday, minutes: 1440 }, { date: friday, minutes: 5.5 }]) {
      expect(parseAlarmPlan(JSON.stringify({ ...PLAN, oneDay })).oneDay).toBeNull();
    }
    expect(parseAlarmPlan(JSON.stringify({ enabled: true, minutes: 420, mode: 'exact', windowMin: 30 })).oneDay).toBeNull();
  });
});
