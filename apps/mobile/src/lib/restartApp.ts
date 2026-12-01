import { reloadAppAsync } from 'expo';

/** Starts the JavaScript again, so nothing in memory outlives a replaced database. */
export async function restartApp(): Promise<void> {
  await reloadAppAsync('The database was replaced');
}
