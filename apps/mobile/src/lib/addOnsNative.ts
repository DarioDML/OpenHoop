import { NativeModule, requireOptionalNativeModule } from 'expo';

export interface AddOnStatus {
  installed: boolean;
  versionCode: number;
  versionName: string;
  sameKey: boolean;
  notificationAccess: boolean;
}

type AddOnsEvents = { onChange: () => void };

declare class AddOnsModule extends NativeModule<AddOnsEvents> {
  status(packageName: string): AddOnStatus;
  openNotificationAccess(packageName: string, listener: string): boolean;
  openAppInfo(packageName: string): boolean;
  remove(packageName: string): boolean;
}

const native = requireOptionalNativeModule<AddOnsModule>('AddOns');
const NOT_INSTALLED: AddOnStatus = { installed: false, versionCode: 0, versionName: '', sameKey: false, notificationAccess: false };

export const addOnsNative = {
  available: (): boolean => native !== null,
  status: (packageName: string): AddOnStatus => native?.status(packageName) ?? NOT_INSTALLED,
  openNotificationAccess: (packageName: string, listener: string): boolean => native?.openNotificationAccess(packageName, listener) ?? false,
  openAppInfo: (packageName: string): boolean => native?.openAppInfo(packageName) ?? false,
  /** Opens Android's own question; the answer arrives through onChange. */
  remove: (packageName: string): boolean => native?.remove(packageName) ?? false,
  onChange: (listener: () => void): (() => void) => {
    if (native === null) return () => undefined;
    const subscription = native.addListener('onChange', listener);
    return () => subscription.remove();
  },
};
