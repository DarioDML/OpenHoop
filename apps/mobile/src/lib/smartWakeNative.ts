import { NativeModule, requireOptionalNativeModule } from 'expo';

import { isIos } from './platform';

declare class AndroidSmartWake extends NativeModule {
  canScheduleExact(): boolean;
  schedule(atMs: number, title: string, text: string): boolean;
  cancel(): void;
  ignoresBatteryOptimisation(): boolean;
  openBatterySettings(): boolean;
}

type IosSmartWakeEvents = { onWake: () => void };

declare class IosSmartWake extends NativeModule<IosSmartWakeEvents> {
  canScheduleExact(): boolean;
  schedule(atMs: number, bandId: string): boolean;
  rearm(): void;
  cancel(): void;
  finish(): void;
}

export interface WakeRequest {
  atS: number;
  title: string;
  text: string;
  bandId: string | null;
}

export interface SmartWakeScheduler {
  available(): boolean;
  schedule(request: WakeRequest): boolean;
  /** The app has let go of the band, so the phone can wait for it again. */
  rearm(): void;
  cancel(): void;
  /** True when Android may hold back the night checks to save battery; null where the phone cannot tell. */
  batteryOptimised(): boolean | null;
  openBatterySettings(): boolean;
}

function failOpen<T>(task: () => T, fallback: T): T {
  try {
    return task();
  } catch {
    return fallback;
  }
}

const android = isIos() ? null : requireOptionalNativeModule<AndroidSmartWake>('SmartWake');
const ios = isIos() ? requireOptionalNativeModule<IosSmartWake>('SmartWake') : null;

const androidScheduler: SmartWakeScheduler = {
  available: () => android !== null && android.canScheduleExact(),
  schedule: ({ atS, title, text }) => android !== null && android.schedule(atS * 1000, title, text),
  rearm: () => undefined,
  cancel: () => android?.cancel(),
  batteryOptimised: () => (android === null ? null : failOpen<boolean | null>(() => !android.ignoresBatteryOptimisation(), null)),
  openBatterySettings: () => android !== null && failOpen(() => android.openBatterySettings(), false),
};

const iosScheduler: SmartWakeScheduler = {
  available: () => ios !== null && ios.canScheduleExact(),
  schedule: ({ atS, bandId }) => ios !== null && bandId !== null && ios.schedule(atS * 1000, bandId),
  rearm: () => ios?.rearm(),
  cancel: () => ios?.cancel(),
  batteryOptimised: () => null,
  openBatterySettings: () => false,
};

export const smartWakeScheduler: SmartWakeScheduler = isIos() ? iosScheduler : androidScheduler;

export const SMART_WAKE_TASK = 'OpenHoopSmartWake';

export function onIosWake(task: () => Promise<void>): void {
  if (ios === null) return;
  const module = ios;
  module.addListener('onWake', () => {
    void task().finally(() => module.finish());
  });
}
