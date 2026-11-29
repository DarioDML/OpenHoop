import { router } from 'expo-router';
import { useEffect } from 'react';

import { targetOf } from '@/lib/notificationTargets';

import { useAppData } from './context';
import { expoNotifier } from './notifier';

export function useNotificationOpen(): void {
  const { refreshNotifications, markInboxRead } = useAppData();
  useEffect(
    () =>
      expoNotifier.onOpened(({ kind, id }) => {
        if (kind === null) {
          router.push('/home/notifications');
          return;
        }
        router.push(targetOf(kind));
        if (id !== null) void refreshNotifications().then(() => markInboxRead([id]));
      }),
    [refreshNotifications, markInboxRead],
  );
}
