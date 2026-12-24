import { itemAt } from '@openhoop/protocol/guards';
import { NO_FEELING_LOGS } from '@/data/feelingFirst';
import { parseNotificationState, parseSyncBattery, serializeNotificationState, serializeSyncBattery } from '@/data/notificationState';
import { defaultUserData, parseUserData, type NotificationPrefs } from '@/data/userData';
import {
  BATTERY_SILENCE_MS,
  BATTERY_SILENCE_PERCENT,
  batteryWentQuiet,
  DATA_AT_RISK_DAYS,
  DIGEST_HORIZON_DAYS,
  INBOX_LIMIT,
  goalFacts,
  planGoals,
  isQuiet,
  localDay,
  outOfQuiet,
  stepsGoalFacts,
  planAlerts,
  planCoachCheckin,
  planDataAtRisk,
  planLowBattery,
  planStepsGoal,
  planDigests,
  reconcile,
  syncFailedAlert,
  updateAlert,
  trimInbox,
  unreadCount,
  type Alert,
  type InboxEntry,
  type PlanInput,
} from '@/lib/notificationPlan';
import { alertActions, alertText } from '@/lib/notificationText';
import { createFixtureDays } from '@/data/fixtureSource';
import { defaultPlan, planWeek } from '@/data/weeklyPlan';

import { expectLoadOnDisplayScale, expectNoRawLoadScale } from './support/loadScale';

const DAY_MS = 86_400_000;
const PREFS: NotificationPrefs = { enabled: true, morningDigest: true, syncProblems: true, goals: true, quietStart: '22:00', quietEnd: '07:00' };

function at(day: number, hour: number, minute = 0): Date {
  return new Date(2026, 10, day, hour, minute);
}

function input(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    now: at(25, 12),
    prefs: PREFS,
    pending: [],
    sent: [],
    factsFor: () => null,
    lastSyncAt: null,
    watchBand: false,
    ...overrides,
  };
}


describe('quiet hours', () => {
  it('treats a window that crosses midnight as quiet on both sides of it', () => {
    expect(isQuiet(at(25, 22), '22:00', '07:00')).toBe(true);
    expect(isQuiet(at(25, 23, 59), '22:00', '07:00')).toBe(true);
    expect(isQuiet(at(26, 0), '22:00', '07:00')).toBe(true);
    expect(isQuiet(at(26, 6, 59), '22:00', '07:00')).toBe(true);
    expect(isQuiet(at(26, 7), '22:00', '07:00')).toBe(false);
    expect(isQuiet(at(25, 21, 59), '22:00', '07:00')).toBe(false);
  });

  it('handles a daytime window and an empty window', () => {
    expect(isQuiet(at(25, 13, 30), '13:00', '15:00')).toBe(true);
    expect(isQuiet(at(25, 15), '13:00', '15:00')).toBe(false);
    expect(isQuiet(at(25, 3), '08:00', '08:00')).toBe(false);
  });

  it('moves an alert in the evening to the end of quiet hours the next morning', () => {
    expect(outOfQuiet(at(25, 23, 15), PREFS)).toEqual(at(26, 7));
  });

  it('moves an alert after midnight to the same morning', () => {
    expect(outOfQuiet(at(26, 2), PREFS)).toEqual(at(26, 7));
  });

  it('leaves an alert outside quiet hours alone', () => {
    expect(outOfQuiet(at(25, 12), PREFS)).toEqual(at(25, 12));
  });
});

describe('morning digest', () => {
  it('plans one digest per day at 07:00, starting tomorrow when today has passed', () => {
    const plan = planDigests(input());
    expect(plan).toHaveLength(DIGEST_HORIZON_DAYS);
    expect(plan.map((alert) => alert.at)).toEqual([at(26, 7).getTime(), at(27, 7).getTime(), at(28, 7).getTime()]);
    expect(new Set(plan.map((alert) => alert.id)).size).toBe(plan.length);
  });

  it('includes today when it is still early', () => {
    const plan = planDigests(input({ now: at(25, 6, 30) }));
    expect(plan[0]?.id).toBe(`digest:${localDay(at(25, 7))}`);
  });

  it('waits for quiet hours to end', () => {
    const plan = planDigests(input({ now: at(25, 6), prefs: { ...PREFS, quietStart: '23:00', quietEnd: '09:30' } }));
    expect(plan[0]?.at).toBe(at(25, 9, 30).getTime());
  });

  it('never sends a second digest for a day that already had one', () => {
    const now = at(25, 8);
    const first = planDigests(input({ now: at(25, 6) }))[0];
    if (first === undefined) throw new Error('expected a digest');
    const later = planDigests(input({ now, sent: [first.id], prefs: { ...PREFS, quietEnd: '09:00' } }));
    expect(later.map((alert) => alert.id)).not.toContain(first.id);
    expect(later.every((alert) => alert.at > now.getTime())).toBe(true);
  });

  it('collapses days that quiet hours push onto the same date', () => {
    const plan = planDigests(input({ now: at(25, 5), prefs: { ...PREFS, quietStart: '06:00', quietEnd: '05:00' } }));
    expect(new Set(plan.map((alert) => alert.id)).size).toBe(plan.length);
  });

  it('uses the day facts when they exist and is honest when they do not', () => {
    const facts = { readiness: 72.4, sleepScore: 81, load: 11.25 };
    const plan = planDigests(input({ now: at(25, 6), factsFor: (day) => (day === localDay(at(25, 6)) ? facts : null) }));
    const [today, tomorrow] = plan;
    if (today?.kind !== 'digest' || tomorrow?.kind !== 'digest') throw new Error('expected digests');
    expect(alertText('en', today)).toEqual({ title: 'Morning digest', body: "Readiness 72% · Sleep score 81 · Yesterday's Load 54" });
    expect(alertText('nl', today).body).toBe('Paraatheid 72% · Slaapscore 81 · Belasting gisteren 54');
    expect(alertText('en', tomorrow).body).toBe('No data for today yet. Open OpenHoop to sync your band.');
  });

  it('writes the digest Load on the 0–100 scale, even above the model maximum', () => {
    const facts = { readiness: 72, sleepScore: 81, load: 25 };
    const [today] = planDigests(input({ now: at(25, 6), factsFor: (day) => (day === localDay(at(25, 6)) ? facts : null) }));
    if (today?.kind !== 'digest') throw new Error('expected a digest');
    for (const language of ['en', 'nl'] as const) {
      const { body } = alertText(language, today);
      expectNoRawLoadScale([body]);
      expectLoadOnDisplayScale(body);
    }
    expect(alertText('en', today).body).toBe("Readiness 72% · Sleep score 81 · Yesterday's Load 100");
  });
});

describe('low battery silence', () => {
  const lastSyncAt = at(25, 9).getTime();
  const low = { percent: 10, syncAt: lastSyncAt };
  const band = { watchBand: true, lastSyncAt, battery: low };

  it('plans one reminder for just after 12 hours of silence when the last reading was low', () => {
    const alert = planLowBattery(input({ ...band, now: at(25, 10) }));
    expect(alert).toEqual({ kind: 'lowBattery', id: `battery:${lastSyncAt}`, at: lastSyncAt + BATTERY_SILENCE_MS + 1, percent: 10, hours: 12 });
    expect(alertText('en', { kind: 'lowBattery', percent: 10, hours: 14 })).toEqual({
      title: 'Band battery was low',
      body: 'It was at 10% when it last synced, 14 hours ago. Charge it and open OpenHoop so tonight is recorded.',
    });
    expect(alertText('en', { kind: 'lowBattery', percent: 10 }).body).toContain('12 hours ago');
    expect(alertText('nl', { kind: 'lowBattery', percent: 10 }).title).toBe('Bandbatterij was bijna leeg');
    expect(alertActions('en', { kind: 'lowBattery', percent: 10 })).toEqual({ actions: { open: 'Open Band', later: 'Not now' } });
    expect(alertActions('nl', { kind: 'lowBattery', percent: 10 }).actions?.later).toBe('Niet nu');
    expect(alertActions('en', { kind: 'syncFailed' })).toEqual({});
  });

  it('counts the hours of silence up to when the reminder goes out', () => {
    const late = planLowBattery(input({ ...band, now: at(26, 12) }));
    expect(late?.kind === 'lowBattery' ? late.hours : null).toBe(27);
  });

  it('shows the quiet low battery on the band page only past the same limits', () => {
    const syncS = lastSyncAt / 1000;
    const quietS = syncS + BATTERY_SILENCE_MS / 1000 + 60;
    expect(batteryWentQuiet(10, syncS, quietS)).toBe(true);
    expect(batteryWentQuiet(BATTERY_SILENCE_PERCENT, syncS, quietS)).toBe(false);
    expect(batteryWentQuiet(10, syncS, syncS + 3_600)).toBe(false);
    expect(batteryWentQuiet(null, syncS, quietS)).toBe(false);
    expect(batteryWentQuiet(10, null, quietS)).toBe(false);
  });

  it('fires right away when the silence already passed and waits out quiet hours', () => {
    expect(planLowBattery(input({ ...band, now: at(26, 12) }))?.at).toBe(at(26, 12).getTime());
    expect(planLowBattery(input({ ...band, now: at(25, 23) }))?.at).toBe(at(26, 7).getTime());
  });

  it(`needs a reading under ${BATTERY_SILENCE_PERCENT}% from the latest sync`, () => {
    expect(planLowBattery(input({ ...band, battery: { percent: BATTERY_SILENCE_PERCENT, syncAt: lastSyncAt } }))).toBeNull();
    expect(planLowBattery(input({ ...band, battery: { percent: 10, syncAt: lastSyncAt - 1_000 } }))).toBeNull();
    expect(planLowBattery(input({ ...band, battery: null }))).toBeNull();
  });

  it('starts a new episode with every sync and fires once per episode', () => {
    expect(planLowBattery(input({ ...band, sent: [`battery:${lastSyncAt}`] }))).toBeNull();
    const next = lastSyncAt + 3_600_000;
    expect(planLowBattery(input({ ...band, sent: [`battery:${lastSyncAt}`], lastSyncAt: next, battery: { percent: 10, syncAt: next } }))?.id).toBe(`battery:${next}`);
  });

  it('has its own switch, apart from sync alerts, and stays off without notifications or a band', () => {
    expect(planLowBattery(input({ ...band, prefs: { ...PREFS, enabled: false } }))).toBeNull();
    expect(planLowBattery(input({ ...band, prefs: { ...PREFS, lowBattery: false } }))).toBeNull();
    expect(planLowBattery(input({ ...band, prefs: { ...PREFS, syncProblems: false } }))).not.toBeNull();
    expect(planAlerts(input({ ...band, now: at(25, 10), prefs: { ...PREFS, syncProblems: false } })).filter((alert) => alert.kind === 'lowBattery')).toHaveLength(1);
    expect(planLowBattery(input({ ...band, watchBand: false }))).toBeNull();
    expect(planAlerts(input({ ...band, prefs: { ...PREFS, enabled: false } })).some((alert) => alert.kind === 'lowBattery')).toBe(false);
    expect(planAlerts(input({ ...band, now: at(25, 10) })).filter((alert) => alert.kind === 'lowBattery')).toHaveLength(1);
  });

  it('keeps the reading and the alert across a restart', () => {
    expect(parseSyncBattery(serializeSyncBattery({ percent: 10, syncAt: 1_000 }))).toEqual({ percent: 10, syncAt: 1_000 });
    expect(parseSyncBattery('{"percent":120,"syncAt":1000}')).toBeNull();
    expect(parseSyncBattery('nope')).toBeNull();
    const alert: Alert = { kind: 'lowBattery', id: 'battery:1000', at: 2_000, percent: 10 };
    expect(parseNotificationState(serializeNotificationState({ pending: [alert], inbox: [], sent: [] })).pending).toEqual([alert]);
    const timed: Alert = { ...alert, hours: 14 };
    expect(parseNotificationState(serializeNotificationState({ pending: [timed], inbox: [], sent: [] })).pending).toEqual([timed]);
  });
});

describe('data at risk', () => {
  const lastSyncAt = at(25, 12).getTime();

  it(`fires ${DATA_AT_RISK_DAYS} days after the last successful sync`, () => {
    const alert = planDataAtRisk(input({ watchBand: true, lastSyncAt, now: at(25, 13) }));
    expect(alert).toEqual({ kind: 'dataAtRisk', id: `risk:${lastSyncAt}`, at: lastSyncAt + DATA_AT_RISK_DAYS * DAY_MS, days: DATA_AT_RISK_DAYS });
  });

  it('fires right away when the threshold has already passed', () => {
    const now = at(28, 15);
    const alert = planDataAtRisk(input({ watchBand: true, lastSyncAt, now }));
    expect(alert?.at).toBe(now.getTime());
    expect(alert?.kind === 'dataAtRisk' ? alert.days : null).toBe(3);
  });

  it('respects quiet hours', () => {
    const late = at(25, 23).getTime();
    const alert = planDataAtRisk(input({ watchBand: true, lastSyncAt: late, now: at(25, 23, 30) }));
    expect(alert?.at).toBe(at(28, 7).getTime());
  });

  it('is not planned without a band, without a sync, or once it was sent', () => {
    expect(planDataAtRisk(input({ watchBand: false, lastSyncAt }))).toBeNull();
    expect(planDataAtRisk(input({ watchBand: true, lastSyncAt: null }))).toBeNull();
    const first = planDataAtRisk(input({ watchBand: true, lastSyncAt }));
    if (first === null) throw new Error('expected an alert');
    expect(planDataAtRisk(input({ watchBand: true, lastSyncAt, now: at(29, 12), sent: [first.id] }))).toBeNull();
  });

  it('moves forward after a new sync', () => {
    const first = planDataAtRisk(input({ watchBand: true, lastSyncAt }));
    const next = planDataAtRisk(input({ watchBand: true, lastSyncAt: lastSyncAt + DAY_MS }));
    expect(next?.at).toBe((first?.at ?? 0) + DAY_MS);
  });
});

describe('sync failures', () => {
  it('sends at most one alert in six hours', () => {
    const first = syncFailedAlert(at(25, 12), PREFS, []);
    if (first === null) throw new Error('expected an alert');
    expect(syncFailedAlert(at(25, 14), PREFS, [first.id])).toBeNull();
    expect(syncFailedAlert(at(25, 19), PREFS, [first.id])).not.toBeNull();
  });

  it('respects the preference and quiet hours', () => {
    expect(syncFailedAlert(at(25, 12), { ...PREFS, syncProblems: false }, [])).toBeNull();
    expect(syncFailedAlert(at(25, 23), PREFS, [])?.at).toBe(at(26, 7).getTime());
  });
});

describe('planAlerts', () => {
  it('plans nothing while notifications are off', () => {
    expect(planAlerts(input({ prefs: { ...PREFS, enabled: false }, watchBand: true, lastSyncAt: at(25, 12).getTime() }))).toEqual([]);
  });

  it('defaults to the digest and sync problems', () => {
    const prefs = defaultUserData().notifications;
    expect(prefs).toMatchObject({ enabled: false, morningDigest: true, syncProblems: true });
    const plan = planAlerts(input({ prefs: { ...prefs, enabled: true }, watchBand: true, lastSyncAt: at(25, 12).getTime() }));
    expect(new Set(plan.map((alert) => alert.kind))).toEqual(new Set(['digest', 'dataAtRisk']));
  });

  it('drops a category that is turned off and sorts by time', () => {
    const fresh = syncFailedAlert(at(25, 12), PREFS, []);
    const plan = planAlerts(input({ prefs: { ...PREFS, morningDigest: false }, fresh: fresh === null ? [] : [fresh] }));
    expect(plan.map((alert) => alert.kind)).toEqual(['syncFailed']);
    const all = planAlerts(input({ watchBand: true, lastSyncAt: at(25, 12).getTime() }));
    expect(all.map((alert) => alert.at)).toEqual([...all.map((alert) => alert.at)].sort((a, b) => a - b));
  });
});

describe('weekly goal alerts', () => {
  const sleepMet = { goal: 'sleep' as const, week: '2026-11-23', count: 4, target: 4, scoreMin: 80 };
  const loadShort = { goal: 'load' as const, week: '2026-11-23', count: 2, target: 5, scoreMin: null };

  it('sends one alert per goal and week once it is reached', () => {
    const plan = planAlerts(input({ goals: [sleepMet, loadShort] }));
    const goals = plan.filter((alert) => alert.kind === 'goal');
    expect(goals).toEqual([{ kind: 'goal', id: 'goal:sleep:2026-11-23', at: at(25, 12).getTime(), ...sleepMet }]);
    expect(planGoals(input({ goals: [sleepMet], sent: ['goal:sleep:2026-11-23'] }))).toEqual([]);
    expect(planAlerts(input({ prefs: { ...PREFS, goals: false }, goals: [sleepMet] })).some((alert) => alert.kind === 'goal')).toBe(false);
  });

  it('waits for quiet hours to end and keeps a waiting goal alert', () => {
    const night = at(25, 23);
    const [alert] = planGoals(input({ now: night, goals: [sleepMet] }));
    expect(alert?.at).toBe(at(26, 7).getTime());
    const again = planAlerts(input({ now: night, pending: alert === undefined ? [] : [alert], goals: [sleepMet] }));
    expect(again.filter((entry) => entry.kind === 'goal')).toHaveLength(1);
  });

  it('builds goal facts from the plan week, only for switched-on goals that are met', () => {
    const now = new Date('2026-11-25T12:00:00Z');
    const days = createFixtureDays(now);
    const week = { days, sessions: [], activities: [], steps: [], logs: NO_FEELING_LOGS, today: '2026-11-25', nowS: Math.floor(now.getTime() / 1000), tzOffsetS: 0 };
    expect(goalFacts(null, week)).toEqual([]);
    const plan = { ...defaultPlan(null), goals: ['loadDays' as const, 'sleepScore' as const, 'steps' as const], loadDays: 1, sleepNights: 1, sleepScoreMin: 50, steps: 1000 };
    const progress = planWeek(plan, week).goals;
    const facts = goalFacts(plan, week);
    const metGoals = progress.filter((g) => g.state === 'met' && g.goal !== 'steps').map((g) => (g.goal === 'loadDays' ? 'load' : 'sleep'));
    expect(facts.map((fact) => fact.goal)).toEqual(metGoals);
    expect(facts.every((fact) => fact.week === '2026-11-23')).toBe(true);
    expect(facts.find((fact) => fact.goal === 'sleep')?.scoreMin ?? 50).toBe(50);
    expect(goalFacts({ ...plan, goals: [] }, week)).toEqual([]);
    expect(goalFacts({ ...plan, goals: ['strength'] }, week)).toEqual([]);
    expect(alertText('en', { kind: 'goal', ...sleepMet })).toEqual({ title: 'Sleep goal reached', body: 'Week review: 4 of 4 nights at 80%+.' });
  });

  it('sends no burst of goal alerts after an upgrade from saved settings without the switch', () => {
    const upgraded = parseUserData(JSON.stringify({ notifications: { enabled: true, morningDigest: true, syncProblems: true, quietStart: '22:00', quietEnd: '07:00' } })).notifications;
    expect(planAlerts(input({ prefs: upgraded, goals: [sleepMet] })).some((alert) => alert.kind === 'goal')).toBe(false);
  });

  it('stores and reads goal alerts back', () => {
    const entry: InboxEntry = { kind: 'goal', id: 'goal:sleep:2026-11-23', at: at(25, 12).getTime(), ...sleepMet, read: false };
    const state = parseNotificationState(serializeNotificationState({ pending: [], inbox: [entry], sent: ['goal:sleep:2026-11-23'] }));
    expect(state.inbox).toEqual([entry]);
    expect(state.sent).toEqual(['goal:sleep:2026-11-23']);
    const broken = parseNotificationState(JSON.stringify({ inbox: [{ ...entry, id: 'goal:sleep:2026-11-30' }] }));
    expect(broken.inbox).toEqual([]);
    const noScore = parseNotificationState(JSON.stringify({ inbox: [{ ...entry, scoreMin: null }] }));
    expect(noScore.inbox).toEqual([]);
  });
});

describe('inbox', () => {
  const digest: Alert = { kind: 'digest', id: 'digest:2026-11-25', at: at(25, 7).getTime(), day: '2026-11-25', readiness: null, sleepScore: null, load: null };
  const later: Alert = { kind: 'digest', id: 'digest:2026-11-26', at: at(26, 7).getTime(), day: '2026-11-26', readiness: null, sleepScore: null, load: null };

  const none: ReadonlySet<string> = new Set();

  it('moves delivered alerts into the inbox once their time has passed', () => {
    const result = reconcile({ pending: [digest, later], inbox: [], sent: [] }, at(25, 12), true, none);
    expect(result.inbox.map((entry) => entry.id)).toEqual([digest.id]);
    expect(result.sent).toEqual([digest.id]);
    expect(result.pending).toEqual([later]);
    expect(unreadCount(result.inbox)).toBe(1);
  });

  it('records nothing when the phone did not allow notifications', () => {
    expect(reconcile({ pending: [digest], inbox: [], sent: [] }, at(25, 12), false, none).inbox).toEqual([]);
  });

  it('waits while the phone still has a late alert scheduled, then sends it right away', () => {
    const result = reconcile({ pending: [digest], inbox: [], sent: [] }, at(25, 12), true, new Set([digest.id]));
    expect(result.inbox).toEqual([]);
    expect(result.pending).toEqual([digest]);
    const plan = planAlerts(input({ now: at(25, 12), pending: result.pending, sent: result.sent }));
    expect(plan[0]).toEqual(digest);
  });

  it('does not send an alert again after the inbox is cleared', () => {
    const lastSyncAt = at(20, 12).getTime();
    const risk = planDataAtRisk(input({ watchBand: true, lastSyncAt, now: at(25, 12) }));
    if (risk === null) throw new Error('expected an alert');
    const delivered = reconcile({ pending: [risk], inbox: [], sent: [] }, at(25, 13), true, none);
    const cleared = { ...delivered, inbox: [] };
    expect(planAlerts(input({ watchBand: true, lastSyncAt, now: at(25, 14), sent: cleared.sent })).map((alert) => alert.id)).not.toContain(risk.id);
    expect(reconcile(cleared, at(25, 15), true, none).inbox).toEqual([]);
  });

  it('keeps 30 days and at most the limit, newest first, without duplicates', () => {
    const now = at(25, 12);
    const many: InboxEntry[] = Array.from({ length: INBOX_LIMIT + 10 }, (_, i) => ({ kind: 'syncFailed', id: `sync:${i + 1}`, at: now.getTime() - i * 60_000, read: true }));
    const old: InboxEntry = { kind: 'syncFailed', id: 'sync:9', at: now.getTime() - 31 * DAY_MS, read: false };
    const trimmed = trimInbox([...many, itemAt(many, 0), old], now);
    expect(trimmed).toHaveLength(INBOX_LIMIT);
    expect(trimmed[0]?.id).toBe('sync:1');
    expect(trimmed.some((entry) => entry.id === old.id && !entry.read)).toBe(false);
  });

  it('round-trips through storage and rejects tampered entries', () => {
    const state = { pending: [later], inbox: [{ ...digest, read: true }], sent: [digest.id] };
    expect(parseNotificationState(serializeNotificationState(state))).toEqual(state);
    const tampered = JSON.stringify({
      pending: [{ kind: 'digest', id: 'digest:2026-11-25', at: 1, day: '2026-11-26' }, { kind: 'dataAtRisk', id: 'risk:1', at: 5, days: -1 }, 'x'],
      inbox: [{ kind: 'evil', id: 'sync:1', at: 5 }, { kind: 'syncFailed', id: 'sync:2', at: 5, read: 'yes' }],
      sent: ['sync:2', 'drop table', 7],
    });
    expect(parseNotificationState(tampered)).toEqual({
      pending: [],
      inbox: [{ kind: 'syncFailed', id: 'sync:2', at: 5, read: false }],
      sent: ['sync:2'],
    });
    expect(parseNotificationState('not json')).toEqual({ pending: [], inbox: [], sent: [] });
  });

  it('keeps the notification switch off for older saved preferences', () => {
    expect(parseUserData(JSON.stringify({ notifications: { morningDigest: false } })).notifications).toEqual({
      enabled: false,
      morningDigest: false,
      syncProblems: true,
      goals: false,
      coachCheckins: false,
      appUpdates: true,
      lowBattery: false,
      strengthLockScreen: true,
      quietStart: '22:00',
      quietEnd: '07:00',
    });
  });

  it('turns the low battery reminder on for new installs and for users who had notifications on', () => {
    expect(defaultUserData().notifications.lowBattery).toBe(true);
    expect(parseUserData(null).notifications.lowBattery).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: true, syncProblems: false } })).notifications.lowBattery).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: false } })).notifications.lowBattery).toBe(false);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: true, lowBattery: false } })).notifications.lowBattery).toBe(false);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: false, lowBattery: true } })).notifications.lowBattery).toBe(true);
  });
});

describe('wind-down reminder', () => {
  const bedtime = at(25, 22, 55).getTime();
  const windDown = { at: bedtime - 30 * 60_000, bed: 22 * 60 + 55 };

  it('plans the reminder even when the other alerts are off, and ignores one in the past', () => {
    const planned = planAlerts(input({ prefs: { ...PREFS, enabled: false }, windDown }));
    expect(planned).toEqual([{ kind: 'windDown', id: `wind:${windDown.at}`, at: windDown.at, bed: windDown.bed }]);
    expect(planAlerts(input({ prefs: { ...PREFS, enabled: false }, windDown, now: at(25, 23) }))).toEqual([]);
    expect(planAlerts(input({ windDown })).some((alert) => alert.kind === 'windDown')).toBe(true);
  });

  it('keeps a due reminder for the inbox and reads it back from storage', () => {
    const due: Alert = { kind: 'windDown', id: `wind:${windDown.at}`, at: windDown.at, bed: windDown.bed };
    expect(planAlerts(input({ prefs: { ...PREFS, enabled: false }, pending: [due], now: at(25, 23) }))).toEqual([due]);
    const state = { pending: [due], inbox: [{ ...due, read: false }], sent: [due.id] };
    expect(parseNotificationState(serializeNotificationState(state))).toEqual(state);
    expect(parseNotificationState(JSON.stringify({ pending: [{ ...due, bed: 2000 }], inbox: [], sent: [] })).pending).toEqual([]);
  });

  it('replaces a pending reminder when a new one is set and drops it when cancelled', () => {
    const old: Alert = { kind: 'windDown', id: `wind:${windDown.at}`, at: windDown.at, bed: windDown.bed };
    const later = { at: windDown.at + 3_600_000, bed: windDown.bed + 60 };
    expect(planAlerts(input({ prefs: { ...PREFS, enabled: false }, pending: [old], windDown: later }))).toEqual([{ kind: 'windDown', id: `wind:${later.at}`, at: later.at, bed: later.bed }]);
    expect(planAlerts(input({ prefs: { ...PREFS, enabled: false }, pending: [old], windDown: null }))).toEqual([]);
  });

  it('says when to be in bed', () => {
    const text = alertText('en', { kind: 'windDown', bed: 22 * 60 + 55 });
    expect(text.title).toBe('Time to wind down');
    expect(text.body).toBe('Dim the lights and put the screen away. Aim to be in bed by 22:55.');
  });

  it('stores the reminder in user data and drops damaged values', () => {
    const data = { ...defaultUserData(), windDown };
    expect(parseUserData(JSON.stringify(data)).windDown).toEqual(windDown);
    expect(parseUserData(JSON.stringify({ ...data, windDown: { at: -1, bed: 60 } })).windDown).toBeNull();
    expect(parseUserData(JSON.stringify({ ...data, windDown: { at: 5, bed: 1440 } })).windDown).toBeNull();
    expect(parseUserData(JSON.stringify({ ...data, sleepGoal: 'getBy' })).sleepGoal).toBe('getBy');
    expect(parseUserData(JSON.stringify({ ...data, sleepGoal: 'nap' })).sleepGoal).toBeNull();
  });
});

describe('steps goal hits and coach check-ins', () => {
  const goal = (steps: number | null, stepsGoal: number | null, day = '2026-11-25') => [{ day, steps, stepsGoal }];

  it('sends a goal hit once when today reaches the steps goal, only when switched on', () => {
    const now = at(25, 15);
    expect(planStepsGoal(input({ now, steps: goal(9_000, 10_000) }))).toEqual([]);
    expect(planStepsGoal(input({ now, steps: goal(12_000, null) }))).toEqual([]);
    const [hit] = planStepsGoal(input({ now, steps: goal(12_000, 10_000) }));
    expect(hit).toEqual({ kind: 'stepsGoal', id: 'steps:2026-11-25', at: now.getTime(), day: '2026-11-25', value: 12_000, target: 10_000 });
    expect(planStepsGoal(input({ now, steps: goal(12_000, 10_000), sent: ['steps:2026-11-25'] }))).toEqual([]);
    expect(planStepsGoal(input({ now, steps: goal(12_000, 10_000, '2026-11-24') }))).toEqual([]);
    expect(planAlerts(input({ now, steps: goal(12_000, 10_000), prefs: { ...PREFS, morningDigest: false, goals: false } })).some((alert) => alert.kind === 'stepsGoal')).toBe(false);
    expect(planAlerts(input({ now, steps: goal(12_000, 10_000), prefs: { ...PREFS, morningDigest: false, goals: true } })).map((alert) => alert.id)).toEqual([
      'steps:2026-11-25',
    ]);
  });

  it('does not carry a goal hit reached in quiet hours over to the next day', () => {
    expect(planStepsGoal(input({ now: at(25, 23), steps: goal(12_000, 10_000) }))).toEqual([]);
  });

  it('plans at most one coach check-in a day, only when the coach may use the network', () => {
    const prefs = { ...PREFS, morningDigest: false, coachCheckins: true };
    expect(planCoachCheckin(input({ now: at(25, 12), prefs }))).toBeNull();
    const checkin = planCoachCheckin(input({ now: at(25, 12), prefs, coachReady: true }));
    expect(checkin).toEqual({ kind: 'coachCheckin', id: 'coach:2026-11-25', at: at(25, 19).getTime(), day: '2026-11-25' });
    expect(planCoachCheckin(input({ now: at(25, 20), prefs, coachReady: true }))?.id).toBe('coach:2026-11-26');
    expect(planCoachCheckin(input({ now: at(25, 12), prefs, coachReady: true, sent: ['coach:2026-11-25'] }))?.id).toBe('coach:2026-11-26');
    expect(planAlerts(input({ now: at(25, 12), prefs, coachReady: true })).map((alert) => alert.id)).toEqual(['coach:2026-11-25']);
    expect(planAlerts(input({ now: at(25, 12), prefs: { ...prefs, coachCheckins: false }, coachReady: true }))).toEqual([]);
  });

  it('builds goal facts from today only', () => {
    const today = { day: '2026-11-25', steps: 8_000 };
    const yesterday = { day: '2026-11-24', steps: 20_000 };
    expect(stepsGoalFacts([yesterday, today] as unknown as Parameters<typeof stepsGoalFacts>[0], 10_000, at(25, 9))).toEqual([{ day: '2026-11-25', steps: 8_000, stepsGoal: 10_000 }]);
  });

  it('writes the texts and round-trips the new kinds through storage', () => {
    const hit: Alert = { kind: 'stepsGoal', id: 'steps:2026-11-25', at: 5, day: '2026-11-25', value: 12_000, target: 10_000 };
    const coach: Alert = { kind: 'coachCheckin', id: 'coach:2026-11-25', at: 6, day: '2026-11-25' };
    expect(alertText('en', hit)).toEqual({ title: 'Goal hit', body: '12000 steps today. Your goal was 10000.' });
    expect(alertText('nl', coach).title).toBe('Check-in van de coach');
    const state = { pending: [hit, coach], inbox: [], sent: [] };
    expect(parseNotificationState(serializeNotificationState(state))).toEqual(state);
    const tampered = JSON.stringify({ pending: [{ ...hit, day: '2026-11-26' }, { ...coach, id: 'coach:x' }, { ...hit, value: -1 }], inbox: [], sent: [] });
    expect(parseNotificationState(tampered).pending).toEqual([]);
  });
});

describe('update alerts', () => {
  it('announces a version once, outside quiet hours', () => {
    const alert = updateAlert(at(25, 12), PREFS, '0.3.0');
    expect(alert).toEqual({ kind: 'update', id: 'update:0.3.0', at: at(25, 12).getTime(), version: '0.3.0' });
    expect(updateAlert(at(25, 23), PREFS, '0.3.0')?.at).toBe(at(26, 7).getTime());
  });

  it('respects the master switch and its own switch, which starts on', () => {
    expect(updateAlert(at(25, 12), { ...PREFS, enabled: false }, '0.3.0')).toBeNull();
    expect(updateAlert(at(25, 12), { ...PREFS, appUpdates: false }, '0.3.0')).toBeNull();
    expect(defaultUserData().notifications.appUpdates).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: true } })).notifications.appUpdates).toBe(true);
    expect(parseUserData(JSON.stringify({ notifications: { enabled: true, appUpdates: false } })).notifications.appUpdates).toBe(false);
  });

  it('plans a fresh update alert and keeps it while it waits for the end of quiet hours', () => {
    const fresh = updateAlert(at(25, 23), PREFS, '0.3.0');
    if (fresh === null) throw new Error('expected an alert');
    expect(planAlerts(input({ now: at(25, 23), fresh: [fresh] }))).toContainEqual(fresh);
    expect(planAlerts(input({ now: at(25, 23, 30), pending: [fresh] }))).toContainEqual(fresh);
  });

  it('drops update alerts when their switch is off and never plans one already sent', () => {
    const fresh = updateAlert(at(25, 12), PREFS, '0.3.0');
    if (fresh === null) throw new Error('expected an alert');
    expect(planAlerts(input({ prefs: { ...PREFS, appUpdates: false }, fresh: [fresh] }))).not.toContainEqual(fresh);
    expect(planAlerts(input({ sent: [fresh.id], fresh: [fresh] }))).not.toContainEqual(fresh);
  });

  it('reads as the new version', () => {
    expect(alertText('en', { kind: 'update', version: '0.3.0' })).toEqual({ title: 'OpenHoop 0.3.0 is out', body: "See what's new and update." });
    expect(alertText('nl', { kind: 'update', version: '0.3.0' })).toEqual({ title: 'OpenHoop 0.3.0 is uit', body: 'Bekijk wat er nieuw is en werk bij.' });
  });
});
