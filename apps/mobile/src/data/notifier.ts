import {
  AndroidImportance,
  SchedulableTriggerInputTypes,
  addNotificationReceivedListener,
  addNotificationResponseReceivedListener,
  cancelAllScheduledNotificationsAsync,
  clearLastNotificationResponseAsync,
  dismissNotificationAsync,
  getAllScheduledNotificationsAsync,
  getLastNotificationResponseAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationCategoryAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationPermissionsStatus,
  type NotificationResponse,
} from 'expo-notifications';
import { Platform } from 'react-native';

import type { AlertKind } from '@/lib/notificationPlan';
import { isAlertKind } from '@/lib/notificationTargets';

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export interface ScheduledText {
  id: string;
  kind: AlertKind;
  at: number;
  title: string;
  body: string;
  actions?: NotificationActions;
}

export interface NotificationActions {
  open: string;
  later: string;
}

export interface OpenedNotification {
  kind: AlertKind | null;
  id: string | null;
}

export interface Notifier {
  permission(): Promise<PermissionState>;
  request(channelName: string): Promise<PermissionState>;
  replaceAll(items: readonly ScheduledText[], channelName: string, now: number): Promise<void>;
  cancelAll(): Promise<void>;
  scheduledIds(): Promise<ReadonlySet<string>>;
  onReceived(listener: () => void): () => void;
  onOpened(listener: (opened: OpenedNotification) => void): () => void;
}

const CHANNEL_ID = 'openhoop-alerts';
const ACTION_OPEN = 'open';
const ACTION_LATER = 'later';

function categoryId(kind: AlertKind): string {
  return `openhoop_${kind}`;
}

function toState(status: NotificationPermissionsStatus): PermissionState {
  if (status.granted) return 'granted';
  const ios = status.ios?.status;
  if (ios !== undefined && ios >= 2) return 'granted';
  return status.canAskAgain ? 'undetermined' : 'denied';
}

async function ensureChannel(name: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  await setNotificationChannelAsync(CHANNEL_ID, { name, importance: AndroidImportance.DEFAULT, showBadge: true });
}

function openedOf(response: NotificationResponse): OpenedNotification {
  const { identifier, content } = response.notification.request;
  const kind: unknown = content.data?.kind;
  return { kind: isAlertKind(kind) ? kind : null, id: identifier === '' ? null : identifier };
}

let handlerSet = false;

function ensureHandler(): void {
  if (handlerSet) return;
  handlerSet = true;
  setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

export const expoNotifier: Notifier = {
  async permission() {
    return toState(await getPermissionsAsync());
  },
  async request(channelName) {
    await ensureChannel(channelName);
    return toState(await requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } }));
  },
  async replaceAll(items, channelName, now) {
    ensureHandler();
    await ensureChannel(channelName);
    await cancelAllScheduledNotificationsAsync();
    for (const item of items) {
      const category = item.actions === undefined ? null : categoryId(item.kind);
      if (category !== null && item.actions !== undefined) {
        await setNotificationCategoryAsync(category, [
          { identifier: ACTION_OPEN, buttonTitle: item.actions.open, options: { opensAppToForeground: true } },
          { identifier: ACTION_LATER, buttonTitle: item.actions.later, options: { opensAppToForeground: false } },
        ]).catch(() => null);
      }
      await scheduleNotificationAsync({
        identifier: item.id,
        content: { title: item.title, body: item.body, data: { kind: item.kind }, ...(category === null ? {} : { categoryIdentifier: category }) },
        trigger: item.at <= now ? (Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null) : { type: SchedulableTriggerInputTypes.DATE, date: item.at, channelId: CHANNEL_ID },
      });
    }
  },
  async cancelAll() {
    await cancelAllScheduledNotificationsAsync();
  },
  async scheduledIds() {
    const requests = await getAllScheduledNotificationsAsync();
    return new Set(requests.map((request) => request.identifier));
  },
  onReceived(listener) {
    ensureHandler();
    const subscription = addNotificationReceivedListener(() => listener());
    return () => subscription.remove();
  },
  onOpened(listener) {
    let active = true;
    const handle = (response: NotificationResponse): void => {
      if (response.actionIdentifier === ACTION_LATER) {
        void dismissNotificationAsync(response.notification.request.identifier).catch(() => undefined);
        return;
      }
      listener(openedOf(response));
    };
    void getLastNotificationResponseAsync()
      .then(async (response) => {
        if (response === null || !active) return;
        await clearLastNotificationResponseAsync();
        handle(response);
      })
      .catch(() => undefined);
    const subscription = addNotificationResponseReceivedListener(handle);
    return () => {
      active = false;
      subscription.remove();
    };
  },
};
