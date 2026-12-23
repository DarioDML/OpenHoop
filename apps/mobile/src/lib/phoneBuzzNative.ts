import { requireOptionalNativeModule } from 'expo';

import type { PhoneBuzzTarget } from '@/data/phoneBuzzRules';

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
  apps(): Promise<InstalledApp[]>;
  test(): Promise<string>;
}

export interface PhoneBuzzNative extends PhoneBuzzTarget {
  available(): boolean;
  setHeld(held: boolean): void;
  apps(): Promise<InstalledApp[]>;
  test(): Promise<BuzzResult>;
}

const native = requireOptionalNativeModule<PhoneBuzzModule>('PhoneBuzz');

export const phoneBuzzNative: PhoneBuzzNative = {
  available: () => native !== null,
  configure: (json) => native?.configure(json) ?? false,
  clear: () => native?.clear(),
  setHeld: (held) => native?.setHeld(held),
  sendRules: (json) => native?.sendRules(json),
  apps: async () => (native === null ? [] : native.apps()),
  test: async () => {
    const result = native === null ? 'off' : await native.test();
    return BUZZ_RESULTS.find((known) => known === result) ?? 'no-band';
  },
};
