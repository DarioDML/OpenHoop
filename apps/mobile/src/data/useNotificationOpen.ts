import { useEffect, useRef } from 'react';

import { openTab } from '@/lib/openTab';

import { useAppData } from './context';
import { expoNotifier } from './notifier';
import { useOpenAlert } from './useOpenAlert';

export function useNotificationOpen(): void {
  const { refreshNotifications, markInboxRead } = useAppData();
  const openAlert = useOpenAlert();
  const openRef = useRef(openAlert);
  openRef.current = openAlert;
  useEffect(
    () =>
      expoNotifier.onOpened(({ kind, id }) => {
        if (kind === null) {
          openTab('/notifications');
          return;
        }
        openRef.current(kind);
        if (id !== null) void refreshNotifications().then(() => markInboxRead([id]));
      }),
    [refreshNotifications, markInboxRead],
  );
}
