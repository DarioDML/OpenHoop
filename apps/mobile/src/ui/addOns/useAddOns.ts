import Constants from 'expo-constants';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ADD_ONS, addOnState, afterChange, installAddOn, type AddOn, type AddOnState } from '@/data/addOns';
import type { InstallFailure } from '@/data/apkInstall';
import { nativeInstallDeps } from '@/data/apkInstallNative';
import { useAppData } from '@/data/context';
import { addOnsNative } from '@/lib/addOnsNative';
import { netFetch } from '@/net';

interface Installed {
  state: AddOnState;
  versionName: string;
}

export type InstallStep = { kind: 'idle' } | { kind: 'busy'; fraction: number } | { kind: 'failed'; reason: InstallFailure } | { kind: 'closed' };

export interface AddOnItem extends Installed {
  addOn: AddOn;
  /** 'closed' means Android's installer is gone again; with the state unchanged, nothing was installed. */
  step: InstallStep;
  install: () => Promise<void>;
  remove: () => void;
}

const IDLE: InstallStep = { kind: 'idle' };

function read(addOn: AddOn): Installed {
  const status = addOnsNative.status(addOn.packageName);
  return { state: addOnState(addOn, status), versionName: status.versionName };
}

/** Android finishes an uninstall after its dialog has closed, so a return to the app is not enough. */
function useAndroidChanges(refresh: () => void): void {
  useEffect(() => {
    const stop = addOnsNative.onChange(refresh);
    const subscription = AppState.addEventListener('change', (app) => {
      if (app === 'active') refresh();
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [refresh]);
}

/** Only reads, for places that show how the add-ons are doing. */
export function useAddOnStates(): readonly AddOnState[] {
  const [states, setStates] = useState(() => ADD_ONS.map((addOn) => read(addOn).state));
  const refresh = useCallback((): void => setStates(ADD_ONS.map((addOn) => read(addOn).state)), []);
  useAndroidChanges(refresh);
  return states;
}

export function useAddOn(addOn: AddOn): AddOnItem {
  const { userData, updateUserData } = useAppData();
  const [installed, setInstalled] = useState<Installed>(() => read(addOn));
  const [step, setStep] = useState<InstallStep>(IDLE);
  const seen = useRef<AddOnState | null>(null);
  const wanted = useRef(false);
  const save = useRef((_before: AddOnState | null, _after: AddOnState): void => undefined);
  useEffect(() => {
    save.current = (before, after) => {
      const patch = afterChange(addOn, before, after, userData, wanted.current);
      if (patch !== null) void updateUserData(patch);
    };
  });

  const refresh = useCallback((): void => {
    const next = read(addOn);
    const before = seen.current;
    setInstalled((current) => (current.state === next.state && current.versionName === next.versionName ? current : next));
    if (next.state === before) return;
    seen.current = next.state;
    save.current(before, next.state);
    wanted.current = false;
    if (before !== null) setStep(IDLE);
  }, [addOn]);

  useEffect(refresh, [refresh]);
  useAndroidChanges(refresh);

  const install = async (): Promise<void> => {
    wanted.current = true;
    setStep({ kind: 'busy', fraction: 0 });
    const result = await installAddOn(addOn, Constants.expoConfig?.version ?? '0', netFetch, nativeInstallDeps(), (fraction) => setStep({ kind: 'busy', fraction }));
    setStep(result.ok ? { kind: 'closed' } : { kind: 'failed', reason: result.reason });
    if (!result.ok) wanted.current = false;
    refresh();
  };

  return { addOn, ...installed, step, install, remove: () => void addOnsNative.remove(addOn.packageName) };
}
