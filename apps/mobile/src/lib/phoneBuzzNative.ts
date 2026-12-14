import { requireOptionalNativeModule } from 'expo';

import type { PhoneBuzzTarget } from '@/data/phoneBuzzRules';

export interface AddOnStatus {
  installed: boolean;
  versionCode: number;
  sameKey: boolean;
  access: boolean;
}

export interface InstalledApp {
  packageName: string;
  label: string;
  icon: string;
}

export const BUZZ_RESULTS = ['played', 'silenced', 'stopped', 'off-wrist', 'busy', 'held', 'no-band', 'off'] as const;
export type BuzzResult = (typeof BUZZ_RESULTS)[number];

interface PhoneBuzzModule {
  configure(json: string): boolean;
  clear(): void;
  setHeld(held: boolean): void;
  sendRules(json: string): void;
  addOn(): AddOnStatus;
  apps(): Promise<InstalledApp[]>;
  test(): Promise<string>;
  openAccessSettings(): boolean;
  openAppInfo(): boolean;
  removeAddOn(): boolean;
}

export interface PhoneBuzzNative extends PhoneBuzzTarget {
  available(): boolean;
  setHeld(held: boolean): void;
  addOn(): AddOnStatus;
  apps(): Promise<InstalledApp[]>;
  test(): Promise<BuzzResult>;
  openAccessSettings(): boolean;
  openAppInfo(): boolean;
  removeAddOn(): boolean;
}

const native = requireOptionalNativeModule<PhoneBuzzModule>('PhoneBuzz');
const NO_ADD_ON: AddOnStatus = { installed: false, versionCode: 0, sameKey: false, access: false };

export const phoneBuzzNative: PhoneBuzzNative = {
  available: () => native !== null,
  configure: (json) => native?.configure(json) ?? false,
  clear: () => native?.clear(),
  setHeld: (held) => native?.setHeld(held),
  sendRules: (json) => native?.sendRules(json),
  addOn: () => native?.addOn() ?? NO_ADD_ON,
  apps: async () => (native === null ? [] : native.apps()),
  test: async () => {
    const result = native === null ? 'off' : await native.test();
    return BUZZ_RESULTS.find((known) => known === result) ?? 'no-band';
  },
  openAccessSettings: () => native?.openAccessSettings() ?? false,
  openAppInfo: () => native?.openAppInfo() ?? false,
  removeAddOn: () => native?.removeAddOn() ?? false,
};
