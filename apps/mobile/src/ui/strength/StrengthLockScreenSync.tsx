import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useAppData } from '@/data/context';
import { sameLockScreenContent, type LockScreenContent } from '@/data/lockScreenSet';
import { lockScreen, type LockScreenAction } from '@/lib/lockScreenNative';

export type LockScreenHandlers = Readonly<Record<LockScreenAction, () => Promise<void> | void>>;

/** Mirrors the live strength session on the lock screen while this is mounted; content null takes it away. */
export function StrengthLockScreenSync({ content, handlers }: { content: LockScreenContent | null; handlers: LockScreenHandlers }): null {
  const { notificationPermission, requestNotificationPermission } = useAppData();
  const shown = useRef<LockScreenContent | null>(null);
  const asked = useRef(false);
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(
    () =>
      lockScreen.onAction((action, done) => {
        void Promise.resolve(latest.current[action]()).finally(done);
      }),
    [],
  );

  useEffect(() => {
    if (sameLockScreenContent(shown.current, content)) return;
    shown.current = content;
    if (content === null) {
      void lockScreen.end();
      return;
    }
    if (notificationPermission === 'undetermined' && !asked.current) {
      asked.current = true;
      void requestNotificationPermission().then(() => (shown.current === null ? undefined : lockScreen.show(shown.current)));
    }
    void lockScreen.show(content);
  }, [content, notificationPermission, requestNotificationPermission]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && shown.current !== null) void lockScreen.show(shown.current);
    });
    return () => {
      subscription.remove();
      shown.current = null;
      void lockScreen.end();
    };
  }, []);

  return null;
}
