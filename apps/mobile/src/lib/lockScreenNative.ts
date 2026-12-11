import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { LockScreenContent } from '@/data/lockScreenSet';

type LockScreenEvents = { onAction: (event: { action: string; token: string }) => void };

declare class StrengthLockScreenModule extends NativeModule<LockScreenEvents> {
  isSupported(): boolean;
  show(content: LockScreenContent): Promise<boolean>;
  end(): Promise<void>;
  ack(token: string): void;
}

export const LOCK_SCREEN_ACTIONS = ['setDone', 'skipRest', 'restEnd'] as const;
export type LockScreenAction = (typeof LOCK_SCREEN_ACTIONS)[number];

export interface LockScreen {
  available(): boolean;
  show(content: LockScreenContent): Promise<boolean>;
  end(): Promise<void>;
  onAction(listener: (action: LockScreenAction, done: () => void) => void): () => void;
}

function actionOf(value: unknown): LockScreenAction | null {
  return LOCK_SCREEN_ACTIONS.find((action) => action === value) ?? null;
}

export function lockScreenFor(native: StrengthLockScreenModule | null): LockScreen {
  return {
    available: () => native !== null,
    show: async (content) => (native === null ? false : native.show({ ...content })),
    end: async () => {
      if (native !== null) await native.end();
    },
    onAction: (listener) => {
      if (native === null) return () => undefined;
      const subscription = native.addListener('onAction', (event) => {
        const action = actionOf(event.action);
        if (action !== null) listener(action, () => native.ack(event.token));
      });
      return () => subscription.remove();
    },
  };
}

export const lockScreen: LockScreen = lockScreenFor(requireOptionalNativeModule<StrengthLockScreenModule>('StrengthLockScreen'));
