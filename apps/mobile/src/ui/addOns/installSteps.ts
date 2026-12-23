import type { AddOnId } from '@/data/addOns';
import type { InstallFailure } from '@/data/apkInstall';

export type InstallStep = { kind: 'idle' } | { kind: 'busy'; fraction: number } | { kind: 'failed'; reason: InstallFailure } | { kind: 'closed' };

export const IDLE: InstallStep = { kind: 'idle' };

type Steps = ReadonlyMap<AddOnId, InstallStep>;

/** Shared by every page that shows an add-on, so a download goes on when the wearer moves between them. */
let steps: Steps = new Map();
const wanted = new Set<AddOnId>();
const listeners = new Set<() => void>();

export function installSteps(): Steps {
  return steps;
}

export function setStep(id: AddOnId, step: InstallStep): void {
  if ((steps.get(id) ?? IDLE) === step) return;
  steps = new Map([...steps, [id, step]]);
  listeners.forEach((listener) => listener());
}

/** The add-ons the wearer asked for here and that Android has not reported yet. */
export function want(id: AddOnId): void {
  wanted.add(id);
}

export function unwant(id: AddOnId): void {
  wanted.delete(id);
}

export function isWanted(id: AddOnId): boolean {
  return wanted.has(id);
}

/** Forgets a finished attempt once the last page that showed it is closed. One that ends while no page is open waits for the next page, so a failure is not missed. An idle step can still have a save waiting, which needs `wanted`. */
export function subscribeSteps(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    const running = [...steps].filter(([, step]) => step.kind === 'busy');
    for (const [id, { kind }] of steps) if (kind === 'failed' || kind === 'closed') wanted.delete(id);
    steps = new Map(running);
  };
}
