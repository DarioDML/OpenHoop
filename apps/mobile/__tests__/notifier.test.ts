import * as Notifications from 'expo-notifications';

import { expoNotifier } from '@/data/notifier';

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
  clearLastNotificationResponseAsync: jest.fn(async () => undefined),
  dismissNotificationAsync: jest.fn(async () => undefined),
  getAllScheduledNotificationsAsync: jest.fn(async () => [{ identifier: 'digest:2026-11-26' }]),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  setNotificationCategoryAsync: jest.fn(async () => null),
  setNotificationChannelAsync: jest.fn(async () => null),
  setNotificationHandler: jest.fn(),
}));

const mocked = jest.mocked(Notifications);

function status(granted: boolean, canAskAgain: boolean): Notifications.NotificationPermissionsStatus {
  return { granted, canAskAgain, expires: 'never', status: granted ? Notifications.PermissionStatus.GRANTED : Notifications.PermissionStatus.DENIED };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('expo notifier', () => {
  it('maps the permission status', async () => {
    mocked.getPermissionsAsync.mockResolvedValueOnce(status(true, true));
    expect(await expoNotifier.permission()).toBe('granted');
    mocked.getPermissionsAsync.mockResolvedValueOnce(status(false, true));
    expect(await expoNotifier.permission()).toBe('undetermined');
    mocked.getPermissionsAsync.mockResolvedValueOnce(status(false, false));
    expect(await expoNotifier.permission()).toBe('denied');
  });

  it('asks for permission only when requested', async () => {
    mocked.requestPermissionsAsync.mockResolvedValueOnce(status(true, true));
    expect(await expoNotifier.request('Alerts')).toBe('granted');
    expect(mocked.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mocked.getPermissionsAsync).not.toHaveBeenCalled();
  });

  it('replaces every scheduled notification with local date triggers', async () => {
    const now = Date.UTC(2026, 10, 25, 12);
    await expoNotifier.replaceAll(
      [
        { id: 'digest:2026-11-26', kind: 'digest', at: now + 3_600_000, title: 'Morning digest', body: 'No data' },
        { id: 'sync:1', kind: 'syncFailed', at: now - 1, title: 'Sync failed', body: 'Try again' },
      ],
      'Alerts',
      now,
    );
    expect(mocked.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    const [first, second] = mocked.scheduleNotificationAsync.mock.calls.map((call) => call[0]);
    expect(first).toMatchObject({ identifier: 'digest:2026-11-26', content: { title: 'Morning digest', body: 'No data', data: { kind: 'digest' } }, trigger: { type: 'date', date: now + 3_600_000 } });
    expect(second?.identifier).toBe('sync:1');
    expect(second?.trigger === null || (second?.trigger !== undefined && !('type' in second.trigger))).toBe(true);
    expect(mocked.setNotificationHandler).toHaveBeenCalled();
  });

  it('gives the low battery reminder its two buttons', async () => {
    const now = Date.UTC(2026, 10, 25, 12);
    await expoNotifier.replaceAll(
      [
        { id: 'battery:1', kind: 'lowBattery', at: now - 1, title: 'Low', body: 'Charge', actions: { open: 'Open Band', later: 'Not now' } },
        { id: 'sync:1', kind: 'syncFailed', at: now - 1, title: 'Sync failed', body: 'Try again' },
      ],
      'Alerts',
      now,
    );
    expect(mocked.setNotificationCategoryAsync).toHaveBeenCalledTimes(1);
    const [category, actions] = mocked.setNotificationCategoryAsync.mock.calls[0] ?? [];
    expect(actions?.map((action) => [action.identifier, action.buttonTitle, action.options?.opensAppToForeground])).toEqual([
      ['open', 'Open Band', true],
      ['later', 'Not now', false],
    ]);
    const [battery, sync] = mocked.scheduleNotificationAsync.mock.calls.map((call) => call[0]);
    expect(battery?.content.categoryIdentifier).toBe(category);
    expect(sync?.content.categoryIdentifier).toBeUndefined();
  });

  it('dismisses the reminder on Not now without opening the app', async () => {
    mocked.getLastNotificationResponseAsync.mockResolvedValueOnce({ ...response({ kind: 'lowBattery' }), actionIdentifier: 'later' });
    const listener = jest.fn();
    const stop = expoNotifier.onOpened(listener);
    await waitForCalls(() => mocked.dismissNotificationAsync.mock.calls.length > 0);
    expect(mocked.dismissNotificationAsync).toHaveBeenCalledWith('sync:1');
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it('opens the band page on Open Band', async () => {
    mocked.getLastNotificationResponseAsync.mockResolvedValueOnce({ ...response({ kind: 'lowBattery' }), actionIdentifier: 'open' });
    const listener = jest.fn();
    const stop = expoNotifier.onOpened(listener);
    await waitForCalls(() => listener.mock.calls.length > 0);
    expect(listener).toHaveBeenCalledWith({ kind: 'lowBattery', id: 'sync:1' });
    stop();
  });

  it('reports which alerts the phone still has scheduled', async () => {
    expect(await expoNotifier.scheduledIds()).toEqual(new Set(['digest:2026-11-26']));
  });

  it('opens the inbox once for a tap that launched the app', async () => {
    mocked.getLastNotificationResponseAsync.mockResolvedValueOnce(response({}));
    const listener = jest.fn();
    const stop = expoNotifier.onOpened(listener);
    await waitForCalls(() => mocked.clearLastNotificationResponseAsync.mock.calls.length > 0);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ kind: null, id: 'sync:1' });
    stop();
  });

  it('passes the kind a tapped notification carries', async () => {
    mocked.getLastNotificationResponseAsync.mockResolvedValueOnce(response({ kind: 'windDown' }));
    const listener = jest.fn();
    const stop = expoNotifier.onOpened(listener);
    await waitForCalls(() => mocked.clearLastNotificationResponseAsync.mock.calls.length > 0);
    expect(listener).toHaveBeenCalledWith({ kind: 'windDown', id: 'sync:1' });
    stop();
  });

  it('ignores a kind it does not know', async () => {
    mocked.getLastNotificationResponseAsync.mockResolvedValueOnce(response({ kind: 'party' }));
    const listener = jest.fn();
    const stop = expoNotifier.onOpened(listener);
    await waitForCalls(() => mocked.clearLastNotificationResponseAsync.mock.calls.length > 0);
    expect(listener).toHaveBeenCalledWith({ kind: null, id: 'sync:1' });
    stop();
  });
});

function response(data: Record<string, unknown>): Notifications.NotificationResponse {
  return {
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: { date: 0, request: { identifier: 'sync:1', content: { title: 't', subtitle: null, body: 'b', data, sound: null, categoryIdentifier: null, threadIdentifier: null }, trigger: null } },
  };
}

async function waitForCalls(done: () => boolean): Promise<void> {
  for (let i = 0; i < 20 && !done(); i += 1) await Promise.resolve();
}
