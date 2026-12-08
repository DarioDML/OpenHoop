import { NativeModule, requireOptionalNativeModule } from 'expo';

import { parseNativeStealth, type NativeStealth } from '@/data/stealth';

import type { Json } from './json';

type StealthEvents = { onChange: () => void };

declare class StealthToggleModule extends NativeModule<StealthEvents> {
  state(): Json;
  set(enabled: boolean, changedAt: number, hidden: string): void;
  setLabels(labels: Record<string, string>): void;
  canAddTile(): boolean;
  addTile(): Promise<string>;
}

export const TILE_RESULTS = ['added', 'alreadyAdded', 'notAdded', 'failed', 'unsupported'] as const;
export type TileResult = (typeof TILE_RESULTS)[number];

export interface StealthLabels {
  tile: string;
  on: string;
  off: string;
  toastOn: string;
  toastOff: string;
  shortcut: string;
  shortcutLong: string;
}

const native = requireOptionalNativeModule<StealthToggleModule>('StealthToggle');

function tileResult(value: string): TileResult {
  return TILE_RESULTS.find((result) => result === value) ?? 'failed';
}

export const stealthNative = {
  available: (): boolean => native !== null,
  read: (): NativeStealth | null => (native === null ? null : parseNativeStealth(native.state())),
  write: (state: NativeStealth): void => native?.set(state.enabled, state.changedAt, state.hidden),
  setLabels: (labels: StealthLabels): void => native?.setLabels({ ...labels }),
  canAddTile: (): boolean => native !== null && native.canAddTile(),
  addTile: async (): Promise<TileResult> => (native === null ? 'unsupported' : tileResult(await native.addTile())),
  onChange: (listener: () => void): (() => void) => {
    if (native === null) return () => undefined;
    const subscription = native.addListener('onChange', listener);
    return () => subscription.remove();
  },
};
