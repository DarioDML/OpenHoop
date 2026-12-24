import type { Store } from './store/types';

type SettingsStore = Pick<Store, 'getSetting' | 'setSetting'>;

/** Days from this moment on still have to be calculated. `marks` tells a mark made during a calculation from the one it started with. */
export interface OwedRecompute {
  from: number;
  marks: number;
}

export function recomputeOwedKey(deviceId: number): string {
  return `recompute.owed.${deviceId}`;
}

export function parseOwedRecompute(text: string | null): OwedRecompute | null {
  const match = /^(\d+),(\d+)$/.exec(text ?? '');
  if (match === null) return null;
  const from = Number(match[1]);
  const marks = Number(match[2]);
  return Number.isSafeInteger(from) && Number.isSafeInteger(marks) ? { from, marks } : null;
}

export async function loadOwedRecompute(store: SettingsStore, deviceId: number): Promise<OwedRecompute | null> {
  return parseOwedRecompute(await store.getSetting(recomputeOwedKey(deviceId)));
}

/** Written before data or settings change, so a run that stops halfway is finished later. The earliest moment wins. */
export async function markRecomputeOwed(store: SettingsStore, deviceId: number, from: number): Promise<OwedRecompute> {
  const earlier = await loadOwedRecompute(store, deviceId);
  const start = Math.max(0, Math.floor(from));
  const owed: OwedRecompute = { from: Math.min(earlier?.from ?? start, start), marks: (earlier?.marks ?? 0) + 1 };
  await store.setSetting(recomputeOwedKey(deviceId), `${owed.from},${owed.marks}`);
  return owed;
}

/** Keeps a mark that was made while the days were being calculated. */
export async function clearOwedRecompute(store: SettingsStore, deviceId: number, done: OwedRecompute): Promise<void> {
  if ((await loadOwedRecompute(store, deviceId))?.marks === done.marks) await store.setSetting(recomputeOwedKey(deviceId), '');
}
