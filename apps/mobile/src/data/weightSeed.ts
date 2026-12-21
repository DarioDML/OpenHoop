import { insertBodyMeasurement, listBodyMeasurements, type SqlDriver } from '@openhoop/core';

import { todayIsoDate } from '@/lib/dates';

import type { AppStore } from './appStore';
import { USER_DATA_KEY, parseUserData } from './userData';

export const WEIGHT_SEEDED_KEY = 'weightSeeded';

export async function seedBodyLogFromProfile(
  app: Pick<AppStore, 'store'> & { driver: SqlDriver },
  preloaded?: { seeded: string | null; rawUserData: string | null },
): Promise<boolean> {
  const { store, driver } = app;
  const seededFlag = preloaded !== undefined ? preloaded.seeded : await store.getSetting(WEIGHT_SEEDED_KEY);
  if (seededFlag === '1') return false;
  const rawUserData = preloaded !== undefined ? preloaded.rawUserData : await store.getSetting(USER_DATA_KEY);
  const { weightKg } = parseUserData(rawUserData);
  const empty = (await listBodyMeasurements(driver)).length === 0;
  const seeded = empty && weightKg !== null;
  if (seeded) await insertBodyMeasurement(driver, { day: todayIsoDate(), weightKg, bodyFatPct: null }, Math.floor(Date.now() / 1000));
  await store.setSetting(WEIGHT_SEEDED_KEY, '1');
  return seeded;
}
