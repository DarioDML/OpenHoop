import { isHighFreqSyncWindow } from './smartWake';

export const HIGH_FREQ_KEY = 'smartWake.highFreq';
export const HIGH_FREQ_GIVE_UP_S = 12 * 3600;

export type HighFreqStep = 'enter' | 'exit' | null;

export function parseHighFreqFor(raw: string | null): number | null {
  if (raw === null || !/^\d{1,12}$/.test(raw)) return null;
  const wakeAt = Number(raw);
  return wakeAt > 0 ? wakeAt : null;
}

export function highFreqStep(activeFor: number | null, wakeAt: number | null, nowS: number): HighFreqStep {
  if (wakeAt !== null && isHighFreqSyncWindow(wakeAt, nowS)) return activeFor === wakeAt ? null : 'enter';
  return activeFor === null ? null : 'exit';
}

export interface HighFreqHost {
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  enter(): Promise<void>;
  exit(): Promise<void>;
}

async function attempt(task: () => Promise<void>): Promise<boolean> {
  try {
    await task();
    return true;
  } catch {
    return false;
  }
}

async function readActive(host: HighFreqHost): Promise<number | null> {
  return parseHighFreqFor(await host.getSetting(HIGH_FREQ_KEY).catch(() => null));
}

/** Keeps the entry until the band confirms the exit, so a later check retries; gives up half a day after the alarm. */
async function exit(host: HighFreqHost, activeFor: number, nowS: number): Promise<boolean> {
  const left = await attempt(host.exit);
  if (left || nowS >= activeFor + HIGH_FREQ_GIVE_UP_S) await attempt(() => host.setSetting(HIGH_FREQ_KEY, ''));
  return left;
}

/** Never throws: a band without high-frequency sync, or one out of reach, leaves the check as it was. */
export async function applyHighFreq(host: HighFreqHost, wakeAt: number | null, nowS: number): Promise<HighFreqStep> {
  const activeFor = await readActive(host);
  const step = highFreqStep(activeFor, wakeAt, nowS);
  if (step === 'enter' && wakeAt !== null && (await attempt(host.enter))) await attempt(() => host.setSetting(HIGH_FREQ_KEY, String(wakeAt)));
  if (step === 'exit' && activeFor !== null) await exit(host, activeFor, nowS);
  return step;
}

export async function leaveHighFreq(host: HighFreqHost, nowS: number): Promise<boolean> {
  const activeFor = await readActive(host);
  return activeFor !== null && (await exit(host, activeFor, nowS));
}
