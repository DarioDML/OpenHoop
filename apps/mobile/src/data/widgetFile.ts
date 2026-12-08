import { buildWidgetFile, type WidgetBattery, type WidgetFile } from '@/lib/widgetSnapshot';

import { aimAt } from './loadDerived';
import { loadTargetsHidden } from './pregnancyPrefs';
import { readinessNightsLeft } from './progress';
import { hiddenMetrics } from './stealth';
import type { AppData, DeviceStatus, Language } from './types';

interface Input extends Pick<AppData, 'days' | 'userData' | 'cycle'> {
  language: Language;
  syncedAt: number | null;
  device?: Pick<DeviceStatus, 'batteryPercent' | 'batteryPack' | 'band'> | null;
}

export function widgetBattery(device: Input['device']): WidgetBattery | null {
  if (device === null || device === undefined) return null;
  return { percent: device.batteryPercent, charging: device.band?.charging?.charging === true, packPercent: device.batteryPack?.socPercent ?? null };
}

export function widgetFileOf({ days, userData, cycle, language, syncedAt, device }: Input): WidgetFile {
  return buildWidgetFile({
    enabled: userData.widgetValues,
    day: days[days.length - 1],
    syncedAt,
    language,
    readinessNightsLeft: readinessNightsLeft(days, days.length - 1),
    loadTarget: loadTargetsHidden(userData.pregnancyPrefs, cycle) ? null : aimAt(days, days.length - 1, userData),
    battery: widgetBattery(device),
    hidden: hiddenMetrics(userData.stealthMode),
  });
}
