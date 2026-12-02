import { parseNotificationState, serializeNotificationState } from '@/data/notificationState';
import type { NotificationPrefs } from '@/data/userData';
import { COPY_REMINDER_DAYS, copyReminderId, planAlerts, planCopyReminder, type PlanInput } from '@/lib/notificationPlan';
import { alertText } from '@/lib/notificationText';
import { targetOf } from '@/lib/notificationTargets';

const PREFS: NotificationPrefs = { enabled: true, morningDigest: false, syncProblems: false, goals: false, quietStart: '22:00', quietEnd: '07:00' };
const COPY_AT = new Date(2026, 9, 1, 9, 0).getTime() / 1000;

function input(now: Date, copy: PlanInput['copy'], sent: string[] = []): PlanInput {
  return { now, prefs: PREFS, pending: [], sent, factsFor: () => null, lastSyncAt: null, watchBand: false, copy };
}

function daysAfterCopy(days: number, hour = 12): Date {
  const copy = new Date(COPY_AT * 1000);
  return new Date(copy.getFullYear(), copy.getMonth(), copy.getDate() + days, hour);
}

describe('the copy reminder', () => {
  it('is planned a month after the last copy, at mid-morning', () => {
    const alert = planCopyReminder(input(daysAfterCopy(3), { lastAt: COPY_AT, reminder: null }));
    expect(alert).toEqual({ kind: 'copyReminder', id: copyReminderId(COPY_AT, 1), at: daysAfterCopy(COPY_REMINDER_DAYS, 10).getTime(), days: COPY_REMINDER_DAYS });
  });

  it('comes right away when the month has passed, then once more each month', () => {
    const now = daysAfterCopy(45);
    const first = planCopyReminder(input(now, { lastAt: COPY_AT, reminder: true }));
    expect(first).toMatchObject({ id: copyReminderId(COPY_AT, 1), at: now.getTime(), days: 45 });
    const next = planCopyReminder(input(now, { lastAt: COPY_AT, reminder: true }, [copyReminderId(COPY_AT, 1)]));
    expect(next).toMatchObject({ id: copyReminderId(COPY_AT, 2), at: daysAfterCopy(2 * COPY_REMINDER_DAYS, 10).getTime() });
  });

  it('waits for the end of quiet hours', () => {
    const alert = planCopyReminder(input(daysAfterCopy(40, 23), { lastAt: COPY_AT, reminder: null }));
    expect(alert?.at).toBe(daysAfterCopy(41, 7).getTime());
  });

  it('is off before the first copy and when the wearer turned it off, and starts over after a new copy', () => {
    expect(planCopyReminder(input(daysAfterCopy(40), { lastAt: null, reminder: true }))).toBeNull();
    expect(planCopyReminder(input(daysAfterCopy(40), { lastAt: COPY_AT, reminder: false }))).toBeNull();
    expect(planCopyReminder(input(daysAfterCopy(40), null))).toBeNull();
    const newer = COPY_AT + 35 * 86_400;
    expect(planCopyReminder(input(daysAfterCopy(40), { lastAt: newer, reminder: null }))?.id).toBe(copyReminderId(newer, 1));
  });

  it('goes out with the other notifications, and only when notifications are on', () => {
    const now = daysAfterCopy(40);
    expect(planAlerts(input(now, { lastAt: COPY_AT, reminder: null })).map((alert) => alert.kind)).toEqual(['copyReminder']);
    expect(planAlerts({ ...input(now, { lastAt: COPY_AT, reminder: null }), prefs: { ...PREFS, enabled: false } })).toEqual([]);
  });

  it('says how old the copy is in both languages and opens the data page', () => {
    const alert = { kind: 'copyReminder' as const, days: 30 };
    expect(alertText('en', alert)).toEqual({ title: 'Time for a new copy', body: 'Your last copy of your data is 30 days old. Make a new one so nothing since then is only on this phone.' });
    expect(alertText('nl', alert).title).toBe('Tijd voor een nieuwe kopie');
    expect(alertText('nl', alert).body).toContain('30 dagen');
    expect(targetOf('copyReminder')).toBe('/you/data');
  });

  it('survives being stored with the notification plan, and a broken one is dropped', () => {
    const alert = planCopyReminder(input(daysAfterCopy(40), { lastAt: COPY_AT, reminder: null }));
    if (alert === null) throw new Error('expected a reminder');
    expect(parseNotificationState(serializeNotificationState({ pending: [alert], inbox: [], sent: [] })).pending).toEqual([alert]);
    const broken = parseNotificationState(JSON.stringify({ pending: [{ ...alert, days: -1 }, { ...alert, id: 'copy:x:1' }] }));
    expect(broken.pending).toEqual([]);
  });
});
