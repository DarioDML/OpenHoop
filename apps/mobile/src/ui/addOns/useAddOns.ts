import Constants from 'expo-constants';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { ADD_ONS, addOnState, afterChange, installAddOn, type AddOn, type AddOnId, type AddOnState } from '@/data/addOns';
import { nativeInstallDeps } from '@/data/apkInstallNative';
import { useAppData } from '@/data/context';
import { addOnsNative } from '@/lib/addOnsNative';
import { netFetch } from '@/net';

import { IDLE, installSteps, isWanted, setStep, subscribeSteps, unwant, want, type InstallStep } from './installSteps';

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

function readAll(): ReadonlyMap<AddOnId, Installed> {
  return new Map(ADD_ONS.map((addOn) => [addOn.id, read(addOn)]));
}

function without(ids: ReadonlySet<AddOnId>, id: AddOnId): ReadonlySet<AddOnId> {
  return new Set([...ids].filter((other) => other !== id));
}

/** Follows every add-on and keeps its feature in step with what Android reports. */
export function useAddOns(): (addOn: AddOn) => AddOnItem {
  const { userData, updateUserData } = useAppData();
  const [installed, setInstalled] = useState(readAll);
  const [removed, setRemoved] = useState<ReadonlySet<AddOnId>>(() => new Set());
  const steps = useSyncExternalStore(subscribeSteps, installSteps);
  const seen = useRef(new Map<AddOnId, AddOnState>());
  const save = useRef((_addOn: AddOn, _before: AddOnState | null, _after: AddOnState): void => undefined);
  useEffect(() => {
    save.current = (addOn, before, after) => {
      const patch = afterChange(addOn, before, after, userData, isWanted(addOn.id));
      if (patch !== null) void updateUserData(patch);
    };
  });

  const refresh = useCallback((): void => {
    const next = readAll();
    setInstalled(next);
    for (const addOn of ADD_ONS) {
      const { state } = next.get(addOn.id) ?? read(addOn);
      const before = seen.current.get(addOn.id) ?? null;
      if (state === before) continue;
      seen.current.set(addOn.id, state);
      save.current(addOn, before, state);
      if (state !== 'missing') unwant(addOn.id);
      if (before === null) continue;
      setStep(addOn.id, IDLE);
      const gone = state === 'missing' && before !== 'other-key';
      setRemoved((current) => (gone ? new Set([...current, addOn.id]) : without(current, addOn.id)));
    }
  }, []);

  useEffect(refresh, [refresh]);
  useAndroidChanges(refresh);

  const install = async (addOn: AddOn, state: AddOnState): Promise<void> => {
    if (state === 'missing') want(addOn.id);
    setRemoved((current) => without(current, addOn.id));
    setStep(addOn.id, { kind: 'busy', fraction: 0 });
    const result = await installAddOn(addOn, Constants.expoConfig?.version ?? '0', netFetch, nativeInstallDeps(), (fraction) => setStep(addOn.id, { kind: 'busy', fraction }));
    setStep(addOn.id, result.ok ? { kind: 'closed' } : { kind: 'failed', reason: result.reason });
    if (!result.ok) unwant(addOn.id);
    refresh();
  };

  return (addOn) => {
    const { state, versionName } = installed.get(addOn.id) ?? read(addOn);
    return {
      addOn,
      state,
      versionName,
      on: addOn.isOn(userData),
      step: steps.get(addOn.id) ?? IDLE,
      removed: removed.has(addOn.id),
      install: () => install(addOn, state),
      remove: () => void addOnsNative.remove(addOn.packageName),
    };
  };
}
