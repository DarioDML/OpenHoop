import { NativeModule, requireOptionalNativeModule } from 'expo';

import { isIos } from './platform';

type AndroidEvents = { onBackgroundStop: () => void };

declare class AndroidBackgroundSync extends NativeModule<AndroidEvents> {
  scheduleBackgroundSync(intervalMinutes: number): void;
  cancelBackgroundSync(): void;
  setBackgroundNotBefore(atMs: number): void;
  backgroundSkip(): { reason: string; at: number } | null;
  ignoresBatteryOptimisation(): boolean;
  openBatterySettings(): boolean;
}

export const BACKGROUND_SYNC_TASK = 'OpenHoopBackgroundSync';

export interface BackgroundScheduler {
  /** Only Android runs the app without it being opened; an iPhone syncs while the app is open. */
  available(): boolean;
  schedule(intervalMinutes: number): void;
  cancel(): void;
  notBefore(atS: number | null): void;
  lastSkip(): { reason: string; at: number } | null;
  /** Null where the phone has no such setting. */
  unrestrictedBattery(): boolean | null;
  openBatterySettings(): boolean;
  onStop(stop: () => void): () => void;
}

const native = isIos() ? null : requireOptionalNativeModule<AndroidBackgroundSync>('SmartWake');

export const backgroundScheduler: BackgroundScheduler = {
  available: () => native !== null,
  schedule: (intervalMinutes) => native?.scheduleBackgroundSync(intervalMinutes),
  cancel: () => native?.cancelBackgroundSync(),
  notBefore: (atS) => native?.setBackgroundNotBefore(atS === null ? 0 : atS * 1000),
  lastSkip: () => {
    const skip = native?.backgroundSkip() ?? null;
    return skip === null ? null : { reason: skip.reason, at: Math.floor(skip.at / 1000) };
  },
  unrestrictedBattery: () => (native === null ? null : native.ignoresBatteryOptimisation()),
  openBatterySettings: () => native?.openBatterySettings() ?? false,
  onStop: (stop) => {
    if (native === null) return () => undefined;
    const subscription = native.addListener('onBackgroundStop', stop);
    return () => subscription.remove();
  },
};
