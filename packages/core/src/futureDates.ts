import { UNDATED_BEFORE_S, MAX_CLOCK_OFFSET_S, latestBelievableS } from './clockDrift';
import { formatDayIndex, localDayIndex } from './engine/calendar';
import type { SqlDriver, Store } from './store/types';
import { bindStore, deleteDayInTx } from './store/store';

const DATED_TABLES = ['samples_1hz', 'events', 'battery_pack_events', 'console_log', 'imu_blocks', 'optical_bursts'] as const;
/** UTC+14, where a date starts first. */
const FURTHEST_AHEAD_S = 14 * 3_600;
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

/** Days after the last one a reading at this time can belong to: a night that starts before midnight counts for the next date. */
async function storedDaysAfter(tx: SqlDriver, deviceId: number, latest: number): Promise<string[]> {
  const lastPossible = formatDayIndex(localDayIndex(latest, FURTHEST_AHEAD_S) + 1);
  const rows = await tx.all<{ day: string }>('SELECT day FROM daily_metrics WHERE device_id = ? AND day > ?', [deviceId, lastPossible]);
  return rows.map((row) => row.day);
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
    const readable = await bindStore(tx).listDays(deviceId, EARLIEST_DAY, LATEST_DAY);
    for (const { day, start } of readable) if (start > latest) await deleteDayInTx(tx, deviceId, day);
    // What cannot be read has no start to judge it by, only its date.
    const known = new Set(readable.map(({ day }) => day));
    for (const day of await storedDaysAfter(tx, deviceId, latest)) if (!known.has(day)) await deleteDayInTx(tx, deviceId, day);
  });
  await recompute();
  await store.driver.run('UPDATE sync_state SET newest_sample_t = ? WHERE device_id = ?', [await newestHistorySample(store.driver, deviceId, latest), deviceId]);
  return true;
}
