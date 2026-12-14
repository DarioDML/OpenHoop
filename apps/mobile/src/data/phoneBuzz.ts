import { isRecord, type Json } from '@/lib/json';

export interface PhoneBuzzPrefs {
  on: boolean;
  calls: boolean;
  callsInQuiet: boolean;
  alarms: boolean;
  apps: string[];
}

export const MAX_BUZZ_APPS = 100;
const PACKAGE_NAME = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;

export function defaultPhoneBuzzPrefs(): PhoneBuzzPrefs {
  return { on: false, calls: true, callsInQuiet: false, alarms: true, apps: [] };
}

function parseApps(value: Json | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const names = value.filter((item): item is string => typeof item === 'string' && PACKAGE_NAME.test(item));
  return [...new Set(names)].slice(0, MAX_BUZZ_APPS);
}

export function parsePhoneBuzz(value: Json | undefined): PhoneBuzzPrefs {
  if (!isRecord(value)) return defaultPhoneBuzzPrefs();
  return {
    on: value.on === true,
    calls: value.calls !== false,
    callsInQuiet: value.callsInQuiet === true,
    alarms: value.alarms !== false,
    apps: parseApps(value.apps),
  };
}
