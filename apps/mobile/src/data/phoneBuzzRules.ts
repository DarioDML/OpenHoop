import type { PhoneBuzzMessages } from '@openhoop/core';

import { clockMinutes } from '@/lib/notificationPlan';

import type { PhoneBuzzPrefs } from './phoneBuzz';
import type { DataSource } from './types';

/** What the add-on gets; quiet hours are minutes after midnight. */
export interface BuzzRules extends PhoneBuzzPrefs {
  quietStart: number;
  quietEnd: number;
}

export interface QuietHours {
  quietStart: string;
  quietEnd: string;
}

export interface PhoneBuzzTarget {
  configure(json: string): boolean;
  clear(): void;
  sendRules(json: string): void;
}

export interface BuzzBand {
  address: string;
  messages: PhoneBuzzMessages;
}

export function buzzRules(prefs: PhoneBuzzPrefs, quiet: QuietHours): BuzzRules {
  const start = clockMinutes(quiet.quietStart);
  const end = clockMinutes(quiet.quietEnd);
  const known = start !== null && end !== null;
  return { ...prefs, quietStart: known ? start : 0, quietEnd: known ? end : 0 };
}

/** An unpaired band keeps its row, so its address alone does not mean it may be buzzed. */
export function bandToBuzz(source: DataSource, bleId: string | null, pairAgain: boolean): string | null {
  return source === 'band' && !pairAgain ? bleId : null;
}

/** Android keeps its own copy, because it buzzes the band while the app is not running. */
export function pushPhoneBuzz(target: PhoneBuzzTarget, prefs: PhoneBuzzPrefs, quiet: QuietHours, band: BuzzBand | null): void {
  const ready = prefs.on && band !== null && target.configure(JSON.stringify(band));
  if (!ready) target.clear();
  target.sendRules(JSON.stringify(buzzRules(ready ? prefs : { ...prefs, on: false, apps: [] }, quiet)));
}
