import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { BackgroundTrigger } from '@/data/backgroundSync/log';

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

type IosEvents = { onSyncWake: (event: { reason: string }) => void; onSyncStop: () => void };

declare class IosBackgroundSync extends NativeModule<IosEvents> {
  canScheduleExact(): boolean;
  scheduleSync(atMs: number, bandId: string): boolean;
  cancelSync(): void;
  finishSync(): void;
}

export const BACKGROUND_SYNC_TASK = 'OpenHoopBackgroundSync';

export interface BackgroundScheduler {
  /** Whether the phone can run the app for a sync without it being opened. */
  available(): boolean;
  /** Android: a periodic job. An iPhone is asked per run through planNext instead. */
  schedule(intervalMinutes: number): void;
  /** iPhone: wake the app at this time to sync with this band. Android plans its own runs. */
  planNext(atS: number, bleId: string): void;
  cancel(): void;
  notBefore(atS: number | null): void;
  lastSkip(): { reason: string; at: number } | null;
  /** Null where the phone has no such setting. */
  unrestrictedBattery(): boolean | null;
  openBatterySettings(): boolean;
  onStop(stop: () => void): () => void;
}

const android = isIos() ? null : requireOptionalNativeModule<AndroidBackgroundSync>('SmartWake');
const ios = isIos() ? requireOptionalNativeModule<IosBackgroundSync>('SmartWake') : null;

const androidScheduler: BackgroundScheduler = {
  available: () => android !== null,
  schedule: (intervalMinutes) => android?.scheduleBackgroundSync(intervalMinutes),
  planNext: () => undefined,
  cancel: () => android?.cancelBackgroundSync(),
  notBefore: (atS) => android?.setBackgroundNotBefore(atS === null ? 0 : atS * 1000),
  lastSkip: () => {
    const skip = android?.backgroundSkip() ?? null;
    return skip === null ? null : { reason: skip.reason, at: Math.floor(skip.at / 1000) };
  },
  unrestrictedBattery: () => (android === null ? null : android.ignoresBatteryOptimisation()),
  openBatterySettings: () => android?.openBatterySettings() ?? false,
  onStop: (stop) => {
    if (android === null) return () => undefined;
    const subscription = android.addListener('onBackgroundStop', stop);
    return () => subscription.remove();
  },
};

const iosScheduler: BackgroundScheduler = {
  available: () => ios !== null && ios.canScheduleExact(),
  schedule: () => undefined,
  planNext: (atS, bleId) => {
    ios?.scheduleSync(atS * 1000, bleId);
  },
  cancel: () => ios?.cancelSync(),
  notBefore: () => undefined,
  lastSkip: () => null,
  unrestrictedBattery: () => null,
  openBatterySettings: () => false,
  onStop: (stop) => {
    if (ios === null) return () => undefined;
    const subscription = ios.addListener('onSyncStop', stop);
    return () => subscription.remove();
  },
};

export const backgroundScheduler: BackgroundScheduler = isIos() ? iosScheduler : androidScheduler;

/** iOS woke the app for a sync, through the band connection or the safety net; the phone is given back afterwards. */
export function onIosSyncWake(task: (trigger: BackgroundTrigger) => Promise<void>): void {
  if (ios === null) return;
  const module = ios;
  module.addListener('onSyncWake', ({ reason }) => {
    void task(reason === 'refresh' ? 'refresh' : 'background')
      .catch(() => undefined)
      .finally(() => module.finishSync());
  });
}
