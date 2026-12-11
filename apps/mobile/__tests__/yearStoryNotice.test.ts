import { parseNotificationState, serializeNotificationState, type NotificationState } from '@/data/notificationState';
import { alertText } from '@/lib/notificationText';
import { isAlertKind, targetOf } from '@/lib/notificationTargets';
import { yearStoryAlertId, type Alert, type AlertPayload } from '@/lib/notificationPlan';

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
