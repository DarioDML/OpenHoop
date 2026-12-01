import { requireOptionalNativeModule } from 'expo';

import { isIos } from './platform';

interface DeviceSupportModule {
  excludeFromBackup(uri: string): void;
  isExcludedFromBackup(uri: string): boolean;
}

const native = isIos() ? requireOptionalNativeModule<DeviceSupportModule>('OpenHoopDevice') : null;

/**
 * iOS backs up Documents to iCloud unless a folder opts out, and the database key never leaves the phone, so a
 * restored copy could not be opened anyway.
 */
export function keepOutOfBackups(uri: string): boolean {
  if (native === null) return false;
  try {
    native.excludeFromBackup(uri);
    return native.isExcludedFromBackup(uri);
  } catch {
    return false;
  }
}
