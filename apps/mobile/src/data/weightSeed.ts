import { insertBodyMeasurement, listBodyMeasurements, type SqlDriver } from '@openhoop/core';

import { todayIsoDate } from '@/lib/dates';

import type { AppStore } from './appStore';
import { USER_DATA_KEY, parseUserData } from './userData';

export const WEIGHT_SEEDED_KEY = 'weightSeeded';

export async function seedBodyLogFromProfile(app: Pick<AppStore, 'store'> & { driver: SqlDriver }): Promise<boolean> {
  const { store, driver } = app;
  if ((await store.getSetting(WEIGHT_SEEDED_KEY)) === '1') return false;
  const { weightKg } = parseUserData(await store.getSetting(USER_DATA_KEY));
  const empty = (await listBodyMeasurements(driver)).length === 0;
  const seeded = empty && weightKg !== null;
  if (seeded) await insertBodyMeasurement(driver, { day: todayIsoDate(), weightKg, bodyFatPct: null }, Math.floor(Date.now() / 1000));
  await store.setSetting(WEIGHT_SEEDED_KEY, '1');
  return seeded;
}
