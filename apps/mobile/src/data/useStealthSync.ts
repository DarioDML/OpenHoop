import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useT } from '@/i18n/useT';
import { stealthNative } from '@/lib/stealthNative';

import { useAppData } from './context';
import { reconcileStealth } from './stealth';

export function useStealthSync(): void {
  const { t } = useT();
  const { ready, userData, updateUserData } = useAppData();
  const mode = userData.stealthMode;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const sync = useCallback(() => {
    if (!ready || !stealthNative.available()) return;
    const result = reconcileStealth(modeRef.current, stealthNative.read());
    if (result.native !== null) stealthNative.write(result.native);
    if (result.app !== null) void updateUserData({ stealthMode: result.app });
  }, [ready, updateUserData]);

  useEffect(() => {
    sync();
  }, [sync, mode]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    const stop = stealthNative.onChange(sync);
    return () => {
      subscription.remove();
      stop();
    };
  }, [sync]);

  useEffect(() => {
    if (!ready) return;
    stealthNative.setLabels({
      tile: t('stealth.native.tile'),
      on: t('stealth.native.on'),
      off: t('stealth.native.off'),
      toastOn: t('stealth.native.toastOn'),
      toastOff: t('stealth.native.toastOff'),
      shortcut: t('stealth.native.tile'),
      shortcutLong: t('stealth.native.shortcutLong'),
    });
  }, [ready, t]);
}
