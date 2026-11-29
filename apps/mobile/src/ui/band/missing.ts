import type { DeviceStatus } from '@/data/types';
import type { TranslationKey } from '@/i18n';

export function bandPaired(device: DeviceStatus): boolean {
  return device.name !== null || device.model !== null;
}

export function missingBandValue(device: DeviceStatus): TranslationKey {
  if (!bandPaired(device)) return 'bandPage.missing.pair';
  if (device.lastSyncAt === null) return 'bandPage.missing.firstSync';
  return 'bandPage.missing.notSent';
}

export function missingBacklog(device: DeviceStatus): TranslationKey {
  const reason = missingBandValue(device);
  return reason === 'bandPage.missing.notSent' ? 'bandPage.missing.nextConnection' : reason;
}
