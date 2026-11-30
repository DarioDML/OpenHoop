import { router } from 'expo-router';
import { useEffect } from 'react';

import { targetOf } from '@/lib/notificationTargets';
import { openTab } from '@/lib/openTab';

import { useAppData } from './context';
import { expoNotifier } from './notifier';

export function useNotificationOpen(): void {
  const { refreshNotifications, markInboxRead } = useAppData();
  useEffect(
    () =>
      expoNotifier.onOpened(({ kind, id }) => {
        if (kind === null) {
          router.push('/notifications');
          return;
        }
        openTab(targetOf(kind));
        if (id !== null) void refreshNotifications().then(() => markInboxRead([id]));
      }),
    [refreshNotifications, markInboxRead],
  );
}
