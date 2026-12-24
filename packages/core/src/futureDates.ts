import { UNDATED_BEFORE_S, MAX_CLOCK_OFFSET_S, latestBelievableS } from './clockDrift';
import type { SqlDriver, Store } from './store/types';
import { bindStore } from './store/store';

const DATED_TABLES = ['samples_1hz', 'events', 'battery_pack_events', 'console_log', 'imu_blocks', 'optical_bursts'] as const;
const DAY_TABLES = ['daily_metrics', 'sleeps', 'workouts'] as const;
const EARLIEST_DAY = '0000-01-01';
const LATEST_DAY = '9999-12-31';

async function newestHistorySample(driver: SqlDriver, deviceId: number, upTo: number): Promise<number | null> {
  const rows = await driver.all<{ t: number }>(
    "SELECT t FROM samples_1hz WHERE device_id = ? AND t <= ? AND source = 'history' ORDER BY t DESC LIMIT 1",
    [deviceId, upTo],
  );
  return rows[0]?.t ?? null;
}

/** The newest second the band delivered, leaving out records that a wrong clock dated in the future. */
export async function newestDelivered(store: Store, deviceId: number, nowS: number): Promise<number | null> {
  const newest = (await store.getSyncState(deviceId))?.newestSampleT ?? null;
  const latest = latestBelievableS(nowS);
  return newest === null || latest === null || newest <= latest ? newest : newestHistorySample(store.driver, deviceId, latest);
}

/**
 * Puts right what a sync under a wrong phone date left behind: a newest second in the future, after which no new day was
 * calculated. Readings later than the moment they were received go; their raw records stay. The newest second is
 * corrected last, so an interrupted repair starts again.
 */
export async function repairFutureDates(store: Store, deviceId: number, nowS: number, recompute: () => Promise<void>): Promise<boolean> {
  const newest = (await store.getSyncState(deviceId))?.newestSampleT ?? null;
  const latest = latestBelievableS(nowS);
  if (newest === null || latest === null || newest <= latest) return false;
  await store.driver.transaction(async (tx) => {
    for (const table of DATED_TABLES) {
      await tx.run(
        `DELETE FROM ${table} WHERE device_id = ? AND t > ? AND EXISTS (
           SELECT 1 FROM raw_chunks c WHERE c.id = ${table}.chunk_id AND c.received_at >= ? AND ${table}.t > c.received_at + ?)`,
        [deviceId, latest, UNDATED_BEFORE_S, MAX_CLOCK_OFFSET_S],
      );
    }
    await tx.run('DELETE FROM sleep_stages WHERE device_id = ? AND t > ?', [deviceId, latest]);
    for (const day of await bindStore(tx).listDays(deviceId, EARLIEST_DAY, LATEST_DAY)) {
      if (day.start <= latest) continue;
      for (const table of DAY_TABLES) await tx.run(`DELETE FROM ${table} WHERE device_id = ? AND day = ?`, [deviceId, day.day]);
    }
  });
  await recompute();
  await store.driver.run('UPDATE sync_state SET newest_sample_t = ? WHERE device_id = ?', [await newestHistorySample(store.driver, deviceId, latest), deviceId]);
  return true;
}
