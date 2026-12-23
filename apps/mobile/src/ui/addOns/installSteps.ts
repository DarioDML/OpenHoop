import type { AddOnId } from '@/data/addOns';
import type { InstallFailure } from '@/data/apkInstall';

export type InstallStep = { kind: 'idle' } | { kind: 'busy'; fraction: number } | { kind: 'failed'; reason: InstallFailure } | { kind: 'closed' };

export const IDLE: InstallStep = { kind: 'idle' };

type Steps = ReadonlyMap<AddOnId, InstallStep>;

/** Shared by every page that shows an add-on, so a download goes on when the wearer moves between them. */
let steps: Steps = new Map();
type Wanted = 'asked' | 'installed';
const wanted = new Map<AddOnId, Wanted>();
const listeners = new Set<() => void>();

export function installSteps(): Steps {
  return steps;
}

export function setStep(id: AddOnId, step: InstallStep): void {
  if ((steps.get(id) ?? IDLE) === step) return;
  steps = new Map([...steps, [id, step]]);
  listeners.forEach((listener) => listener());
}

/** Marks an add-on to switch on once it is installed. It stays 'asked' until Android reports the install, and 'installed' until that is saved. */
export function want(id: AddOnId): void {
  wanted.set(id, 'asked');
}

export function isWanted(id: AddOnId): boolean {
  return wanted.has(id);
}

export function wantInstalled(id: AddOnId): void {
  if (wanted.has(id)) wanted.set(id, 'installed');
}

/** Without `only`, for a wearer who switches the feature off. */
export function unwant(id: AddOnId, only?: Wanted): void {
  if (only === undefined || wanted.get(id) === only) wanted.delete(id);
}

/** Forgets a finished attempt once the last page that showed it is closed. One that ends while no page is open waits for the next page, so a failure is not missed. */
export function subscribeSteps(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    const running = [...steps].filter(([, step]) => step.kind === 'busy');
    for (const [id, { kind }] of steps) if (kind !== 'busy') unwant(id, 'asked');
    steps = new Map(running);
  };
}
