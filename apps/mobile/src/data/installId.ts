import { getRandomBytes } from 'expo-crypto';
import { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, getItemAsync, setItemAsync } from 'expo-secure-store';

import { keyToHex } from './keyHex';

const INSTALL_ITEM = 'openhoop.install.id';
const OPTIONS = { keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const INSTALL_ID = /^[0-9a-f]{32}$/;

export function isInstallId(text: string | null): text is string {
  return text !== null && INSTALL_ID.test(text);
}

let loading: Promise<string> | null = null;

/** A random id of this install that never leaves the phone's secure storage, so a copy can tell which phone made it. */
export function installId(): Promise<string> {
  loading ??= (async () => {
    const stored = await getItemAsync(INSTALL_ITEM, OPTIONS);
    if (isInstallId(stored)) return stored;
    const fresh = keyToHex(getRandomBytes(16));
    await setItemAsync(INSTALL_ITEM, fresh, OPTIONS);
    return fresh;
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}
