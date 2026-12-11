import { parseNotificationState, serializeNotificationState, type NotificationState } from '@/data/notificationState';
import { alertText } from '@/lib/notificationText';
import { isAlertKind, targetOf } from '@/lib/notificationTargets';
import type { NotificationPrefs } from '@/data/userData';
import { SENT_LIMIT, planAlerts, planYearStory, reconcile, trimSent, yearStoryAlertId, type Alert, type AlertPayload, type PlanInput, type YearStoryAnswer, type YearStoryFact } from '@/lib/notificationPlan';

const PREFS: NotificationPrefs = { enabled: true, morningDigest: false, syncProblems: false, goals: false, quietStart: '22:00', quietEnd: '07:00' };
const FACT: YearStoryFact = { year: 2026, slides: 12, days: 341, short: false };

const NONE: YearStoryAnswer = { state: 'none' };
const UNKNOWN: YearStoryAnswer = { state: 'unknown' };

function told(fact: YearStoryFact): YearStoryAnswer {
  return { state: 'fact', fact };
}

function plan(now: Date, patch: Partial<PlanInput> = {}): Pick<PlanInput, 'now' | 'prefs' | 'sent' | 'yearStory'> {
  return { now, prefs: PREFS, sent: [], yearStory: told(FACT), ...patch };
}

function payload(slides: number, short: boolean, days = 341): AlertPayload {
  return { kind: 'yearStory', year: 2026, slides, days, short };
}

describe('the year story notification', () => {
  it('names the year and the number of slides, with minutes rounded from six slides a minute', () => {
    expect(alertText('en', payload(12, false))).toEqual({ title: 'Your 2026, looking back', body: '12 slides from your own data. About 2 minutes.' });
    expect(alertText('en', payload(3, false)).body).toBe('3 slides from your own data. About 1 minute.');
    expect(alertText('nl', payload(12, false))).toEqual({ title: 'Jouw 2026, terugblik', body: '12 slides uit je eigen gegevens. Ongeveer 2 minuten.' });
    expect(alertText('nl', payload(3, false)).body).toBe('3 slides uit je eigen gegevens. Ongeveer 1 minuut.');
  });

  it('promises no months for a short story', () => {
    expect(alertText('en', payload(5, true, 26))).toEqual({ title: 'Your first 26 days, looking back', body: '5 slides. A longer one comes as your history grows.' });
    expect(alertText('nl', payload(5, true, 26))).toEqual({ title: 'Je eerste 26 dagen, terugblik', body: '5 slides. Een langere komt als je geschiedenis groeit.' });
  });

  it('opens the Looking back page', () => {
    expect(isAlertKind('yearStory')).toBe(true);
    expect(targetOf('yearStory')).toBe('/you/looking-back');
  });

  it('survives storage, and a broken one is dropped', () => {
    const alert: Alert = { ...payload(12, false), id: yearStoryAlertId(2026), at: 1_800_000_000_000 };
    expect(alert.id).toBe('year-story:2026');
    const state: NotificationState = { pending: [alert], inbox: [{ ...alert, read: true }], sent: ['year-story:2026'] };
    expect(parseNotificationState(serializeNotificationState(state))).toEqual(state);
    const broken = (patch: Record<string, string | number | boolean>): NotificationState =>
      parseNotificationState(JSON.stringify({ pending: [{ ...alert, ...patch }], inbox: [], sent: [] }));
    expect(broken({ year: 2027 }).pending).toEqual([]);
    expect(broken({ year: 1999, id: 'year-story:1999' }).pending).toEqual([]);
    expect(broken({ slides: 0 }).pending).toEqual([]);
    expect(broken({ slides: 21 }).pending).toEqual([]);
    expect(broken({ days: 0 }).pending).toEqual([]);
    expect(broken({ days: 367 }).pending).toEqual([]);
    expect(broken({ short: 'no' }).pending).toEqual([]);
    expect(broken({}).pending).toEqual([alert]);
  });
});

describe('planning the year story notice', () => {
  it('plans it on 27 December at the digest time', () => {
    const alert = planYearStory(plan(new Date(2026, 11, 24, 12, 0)));
    expect(alert).toEqual({ kind: 'yearStory', id: 'year-story:2026', at: new Date(2026, 11, 27, 7, 0).getTime(), ...FACT });
  });

  it('is not planned before the three days ahead of 27 December, nor in other months', () => {
    expect(planYearStory(plan(new Date(2026, 11, 20, 12, 0)))).toBeNull();
    expect(planYearStory(plan(new Date(2026, 5, 20, 12, 0)))).toBeNull();
    expect(planYearStory(plan(new Date(2027, 1, 1, 8, 0), { yearStory: told({ ...FACT, year: 2027 }) }))).toBeNull();
  });

  it('waits for quiet hours to end', () => {
    const alert = planYearStory(plan(new Date(2026, 11, 24, 12, 0), { prefs: { ...PREFS, quietEnd: '08:30' } }));
    expect(alert?.at).toBe(new Date(2026, 11, 27, 8, 30).getTime());
  });

  it('comes at the next digest time while unsent, up to 31 January', () => {
    const january = planYearStory(plan(new Date(2027, 0, 10, 9, 0)));
    expect(january).toMatchObject({ id: 'year-story:2026', at: new Date(2027, 0, 11, 7, 0).getTime(), year: 2026 });
    expect(planYearStory(plan(new Date(2027, 0, 31, 6, 0)))?.at).toBe(new Date(2027, 0, 31, 7, 0).getTime());
    expect(planYearStory(plan(new Date(2027, 0, 31, 8, 0)))).toBeNull();
    expect(planYearStory(plan(new Date(2027, 0, 30, 23, 0), { prefs: { ...PREFS, quietEnd: '07:00' } }))?.at).toBe(new Date(2027, 0, 31, 7, 0).getTime());
  });

  it('moves out of quiet hours on the last day and drops what would land on 1 February', () => {
    const late = { ...PREFS, quietStart: '06:00', quietEnd: '23:30' };
    expect(planYearStory(plan(new Date(2027, 0, 31, 6, 0), { prefs: late }))?.at).toBe(new Date(2027, 0, 31, 23, 30).getTime());
    expect(planYearStory(plan(new Date(2027, 0, 31, 23, 45)))).toBeNull();
  });

  it('is not planned for another year, nor when it was sent', () => {
    expect(planYearStory(plan(new Date(2027, 0, 10, 9, 0), { yearStory: told({ ...FACT, year: 2027 }) }))).toBeNull();
    expect(planYearStory(plan(new Date(2026, 11, 28, 9, 0), { sent: ['year-story:2026'] }))).toBeNull();
  });

  it('never comes twice, even after 150 other alerts', () => {
    const digests = Array.from({ length: 150 }, (_, index) => `risk:${index + 1}`);
    const first = { pending: [], inbox: [], sent: ['year-story:2026', ...digests] };
    const kept = reconcile(first, new Date(2027, 0, 20, 9, 0), true, new Set());
    expect(kept.sent).toContain('year-story:2026');
    expect(kept.sent.length).toBeLessThanOrEqual(SENT_LIMIT + 1);
    const stored = parseNotificationState(serializeNotificationState(first));
    expect(stored.sent).toContain('year-story:2026');
    expect(planYearStory(plan(new Date(2027, 0, 20, 9, 0), { sent: stored.sent }))).toBeNull();
  });

  it('trims the sent list to the last hundred others and every year story id', () => {
    const others = Array.from({ length: 130 }, (_, index) => `risk:${index + 1}`);
    const trimmed = trimSent(['year-story:2025', ...others, 'year-story:2026']);
    expect(trimmed.filter((id) => id.startsWith('year-story:'))).toEqual(['year-story:2025', 'year-story:2026']);
    expect(trimmed.filter((id) => !id.startsWith('year-story:'))).toEqual(others.slice(-SENT_LIMIT));
    expect(trimSent(['a'])).toEqual(['a']);
  });

  it('stays off when the switch, notifications or the story say so', () => {
    const now = new Date(2026, 11, 24, 12, 0);
    expect(planYearStory(plan(now, { prefs: { ...PREFS, yearStoryReady: false } }))).toBeNull();
    expect(planYearStory(plan(now, { prefs: { ...PREFS, enabled: false } }))).toBeNull();
    expect(planYearStory(plan(now, { yearStory: NONE }))).toBeNull();
    expect(planYearStory(plan(now, { yearStory: UNKNOWN }))).toBeNull();
    expect(planYearStory(plan(now, { yearStory: undefined }))).toBeNull();
  });

  it('joins the planned alerts only while its switch is on', () => {
    const now = new Date(2026, 11, 24, 12, 0);
    const base: PlanInput = { ...plan(now), pending: [], factsFor: () => null, lastSyncAt: null, watchBand: false };
    expect(planAlerts(base).map((alert) => alert.id)).toEqual(['year-story:2026']);
    expect(planAlerts({ ...base, prefs: { ...PREFS, yearStoryReady: false } })).toEqual([]);
    expect(planAlerts({ ...base, yearStory: NONE })).toEqual([]);
  });

  describe('when the story could not be read', () => {
    const due: Alert = { kind: 'yearStory', id: 'year-story:2026', at: new Date(2026, 11, 27, 7, 0).getTime(), ...FACT };
    const later: Alert = { ...due, at: new Date(2026, 11, 28, 7, 0).getTime() };
    const base = (now: Date, pending: Alert[], yearStory: YearStoryAnswer): PlanInput => ({ ...plan(now), yearStory, pending, factsFor: () => null, lastSyncAt: null, watchBand: false });

    it('leaves a pending notice exactly as it is and adds none', () => {
      const now = new Date(2026, 11, 26, 12, 0);
      expect(planAlerts(base(now, [due], UNKNOWN))).toEqual([due]);
      expect(planAlerts(base(new Date(2026, 11, 27, 7, 5), [due], UNKNOWN))).toEqual([due]);
      expect(planAlerts(base(now, [], UNKNOWN))).toEqual([]);
      expect(planAlerts(base(now, [later], UNKNOWN))).toEqual([later]);
    });

    it('drops a pending or due notice when there is nothing to tell', () => {
      expect(planAlerts(base(new Date(2026, 11, 26, 12, 0), [due], NONE))).toEqual([]);
      expect(planAlerts(base(new Date(2026, 11, 27, 7, 5), [due], NONE))).toEqual([]);
    });

    it('drops it when its switch is off, even if the story could not be read', () => {
      expect(planAlerts({ ...base(new Date(2026, 11, 26, 12, 0), [due], UNKNOWN), prefs: { ...PREFS, yearStoryReady: false } })).toEqual([]);
      expect(planAlerts({ ...base(new Date(2026, 11, 26, 12, 0), [due], UNKNOWN), prefs: { ...PREFS, enabled: false } })).toEqual([]);
    });

    it('plans it when there is a fact, keeping one that is already due', () => {
      expect(planAlerts(base(new Date(2026, 11, 26, 12, 0), [], told(FACT)))).toEqual([due]);
      expect(planAlerts(base(new Date(2026, 11, 27, 7, 5), [due], told(FACT)))).toEqual([due]);
    });

    it('does not touch the other kinds', () => {
      const digest = { ...base(new Date(2026, 11, 26, 12, 0), [], UNKNOWN), prefs: { ...PREFS, morningDigest: true } };
      expect(planAlerts(digest).map((alert) => alert.kind)).toEqual(['digest', 'digest', 'digest']);
    });
  });
});

describe('the dates of the year story notice', () => {
  const at = (now: Date, patch: Partial<PlanInput> = {}): { at: number | null; id: string | null } => {
    const alert = planYearStory(plan(now, patch));
    return { at: alert?.at ?? null, id: alert?.id ?? null };
  };
  const slot = (year: number, month: number, day: number, hour: number, minute = 0): number => new Date(year, month, day, hour, minute).getTime();

  it('is due at 07:00 on 27 December from the evening before', () => {
    expect(at(new Date(2026, 11, 26, 23, 59))).toEqual({ at: slot(2026, 11, 27, 7), id: 'year-story:2026' });
    expect(at(new Date(2026, 11, 27, 6, 59))).toEqual({ at: slot(2026, 11, 27, 7), id: 'year-story:2026' });
  });

  it('moves to the next digest time once 07:00 on 27 December has come', () => {
    expect(at(new Date(2026, 11, 27, 7, 0))).toEqual({ at: slot(2026, 11, 28, 7), id: 'year-story:2026' });
  });

  it('waits for the end of quiet hours that span 07:00', () => {
    const prefs = { ...PREFS, quietStart: '23:00', quietEnd: '08:00' };
    expect(at(new Date(2026, 11, 26, 12, 0), { prefs })).toEqual({ at: slot(2026, 11, 27, 8), id: 'year-story:2026' });
  });

  it('keeps the same id on 31 December, 1 January and 31 January, and stays quiet once it is sent', () => {
    expect(at(new Date(2026, 11, 31, 12, 0))).toEqual({ at: slot(2027, 0, 1, 7), id: 'year-story:2026' });
    expect(at(new Date(2027, 0, 1, 12, 0))).toEqual({ at: slot(2027, 0, 2, 7), id: 'year-story:2026' });
    expect(at(new Date(2027, 0, 31, 5, 0))).toEqual({ at: slot(2027, 0, 31, 7), id: 'year-story:2026' });
    for (const now of [new Date(2026, 11, 31, 12, 0), new Date(2027, 0, 1, 12, 0), new Date(2027, 0, 31, 5, 0)]) {
      expect(at(now, { sent: ['year-story:2026'] })).toEqual({ at: null, id: null });
    }
  });

  it('is dropped after the digest time on 31 January and on 1 February', () => {
    expect(at(new Date(2027, 0, 31, 7, 30))).toEqual({ at: null, id: null });
    expect(at(new Date(2027, 1, 1, 6, 0))).toEqual({ at: null, id: null });
  });

  it('comes the next morning for someone who first opens the app on 15 January', () => {
    expect(at(new Date(2027, 0, 15, 10, 0))).toEqual({ at: slot(2027, 0, 16, 7), id: 'year-story:2026' });
  });
});

