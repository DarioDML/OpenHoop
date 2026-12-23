import Constants from 'expo-constants';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { ADD_ONS, addOnState, afterChange, installAddOn, type AddOn, type AddOnId, type AddOnState } from '@/data/addOns';
import type { InstallResult } from '@/data/apkInstall';
import { nativeInstallDeps } from '@/data/apkInstallNative';
import { useAppData } from '@/data/context';
import { addOnsNative } from '@/lib/addOnsNative';
import { isIos } from '@/lib/platform';
import { netFetch } from '@/net';

import { IDLE, installSteps, isWanted, setStep, subscribeSteps, unwant, want, wantInstalled, type InstallStep } from './installSteps';

interface Installed {
  state: AddOnState;
  versionName: string;
}

export interface AddOnItem extends Installed {
  addOn: AddOn;
  on: boolean;
  /** 'closed' means Android's installer is gone again; with the state unchanged, nothing was installed. */
  step: InstallStep;
  /** The wearer removed it while this page was open. */
  removed: boolean;
  install: () => Promise<void>;
  remove: () => void;
}

function read(addOn: AddOn): Installed {
  const status = addOnsNative.status(addOn.packageName);
  return { state: addOnState(addOn, status), versionName: status.versionName };
}

const checks = new Set<() => void>();

function checkAgain(): void {
  checks.forEach((check) => check());
}

/** Android finishes an uninstall after its dialog has closed, so a return to the app is not enough. */
function useAndroidChanges(refresh: () => void): void {
  useEffect(() => {
    checks.add(refresh);
    const stop = addOnsNative.onChange(refresh);
    const subscription = AppState.addEventListener('change', (app) => {
      if (app === 'active') refresh();
    });
    return () => {
      checks.delete(refresh);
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

function readAll(): ReadonlyMap<AddOnId, Installed> {
  return new Map(ADD_ONS.map((addOn) => [addOn.id, read(addOn)]));
}

function without(ids: ReadonlySet<AddOnId>, id: AddOnId): ReadonlySet<AddOnId> {
  return new Set([...ids].filter((other) => other !== id));
}

/** Saves what a change in Android means for the features. Mounted once at the root, so it works whichever page is open. A save that failed is tried again at the next check. */
export function useAddOnWatch(): void {
  const { ready, reviseUserData } = useAppData();
  /** A new object per change, so a save can tell whether its change is still the newest. */
  const seen = useRef(new Map<AddOnId, { state: AddOnState }>());

  const check = useCallback((): void => {
    if (!ready || isIos()) return;
    for (const addOn of ADD_ONS) {
      const { state } = read(addOn);
      const before = seen.current.get(addOn.id)?.state;
      if (state === before) continue;
      const change = { state };
      seen.current.set(addOn.id, change);
      if (before === undefined) continue;
      setStep(addOn.id, IDLE);
      if (state === 'missing') unwant(addOn.id, 'installed');
      else wantInstalled(addOn.id);
      void reviseUserData((current) => afterChange(addOn, before, state, current, isWanted(addOn.id))).then((saved) => {
        if (seen.current.get(addOn.id) !== change) return;
        if (saved) unwant(addOn.id, 'installed');
        else seen.current.set(addOn.id, { state: before });
      });
    }
  }, [ready, reviseUserData]);

  useEffect(check, [check]);
  useAndroidChanges(check);
}

async function install(addOn: AddOn, state: AddOnState): Promise<void> {
  if (state === 'missing') want(addOn.id);
  setStep(addOn.id, { kind: 'busy', fraction: 0 });
  const result = await installAddOn(addOn, Constants.expoConfig?.version ?? '0', netFetch, nativeInstallDeps(), (fraction) => setStep(addOn.id, { kind: 'busy', fraction })).catch((): InstallResult => ({ ok: false, reason: 'download-failed' }));
  if (!result.ok) unwant(addOn.id, 'asked');
  setStep(addOn.id, result.ok ? { kind: 'closed' } : { kind: 'failed', reason: result.reason });
  checkAgain();
}

/** Every add-on as Android has it now, with what the wearer can do about it. */
export function useAddOns(): (addOn: AddOn) => AddOnItem {
  const { userData } = useAppData();
  const [installed, setInstalled] = useState(readAll);
  const [removed, setRemoved] = useState<ReadonlySet<AddOnId>>(() => new Set());
  const steps = useSyncExternalStore(subscribeSteps, installSteps);
  const shown = useRef(installed);

  const refresh = useCallback((): void => {
    const next = readAll();
    for (const addOn of ADD_ONS) {
      const before = shown.current.get(addOn.id)?.state;
      const state = next.get(addOn.id)?.state;
      if (state === before) continue;
      const gone = state === 'missing' && before !== 'other-key';
      setRemoved((current) => (gone ? new Set([...current, addOn.id]) : without(current, addOn.id)));
    }
    shown.current = next;
    setInstalled(next);
  }, []);
  useAndroidChanges(refresh);

  return (addOn) => {
    const { state, versionName } = installed.get(addOn.id) ?? read(addOn);
    return {
      addOn,
      state,
      versionName,
      on: addOn.isOn(userData),
      step: steps.get(addOn.id) ?? IDLE,
      removed: removed.has(addOn.id),
      install: () => {
        setRemoved((current) => without(current, addOn.id));
        return install(addOn, state);
      },
      remove: () => void addOnsNative.remove(addOn.packageName),
    };
  };
}
