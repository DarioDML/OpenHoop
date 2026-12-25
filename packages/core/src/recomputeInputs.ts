import { isRecord } from '@openhoop/protocol/guards';
import type { EngineContext } from './engine/index';
import type { Store } from './store/types';
import { DAY_RECORD_VERSION } from './versions';

const DAY_S = 86_400;
/** How far before the newest reading a sync may ask to calculate again. */
export const LOOK_BACK_MAX_S = 2 * DAY_S;
/** The readings behind the days in that time: a day of 58 hours, the longest an edited sleep was found to make, and some room. */
const READINGS_BACK_S = LOOK_BACK_MAX_S + 3 * DAY_S;
const OTHERS_BACK_S = 8 * DAY_S;

export function recomputeInputsKey(deviceId: number): string {
  return `recompute.inputs.${deviceId}`;
}

export interface KnownInputs {
  /** Every day that ended after this moment was calculated from these inputs. */
  covers: number;
  inputs: string;
}

export function parseKnownInputs(text: string | null): KnownInputs | null {
  if (text === null || text === '') return null;
  try {
    const value: unknown = JSON.parse(text);
    if (!isRecord(value) || typeof value.covers !== 'number' || typeof value.inputs !== 'string') return null;
    return { covers: value.covers, inputs: value.inputs };
  } catch {
    return null;
  }
}

/**
 * Everything the engine uses for the days a sync looks back to, up to `before`, as one text. The same text means that calculating
 * those days again gives the same records. Null when that cannot be said: a zone change close by reaches days on either side of it.
 */
export async function inputsBefore(store: Store, engine: EngineContext, before: number): Promise<string | null> {
  if (before > engine.last || engine.zones.some((zone, i) => i > 0 && zone.from > before - OTHERS_BACK_S)) return null;
  const { deviceId, profile, calibration, versions, zones } = engine;
  const since = before - OTHERS_BACK_S;
  const [readings] = await store.driver.all<{ n: number; aux: number; linked: number }>(
    'SELECT COUNT(*) AS n, COUNT(aux_temp_dc) AS aux, COUNT(chunk_id) AS linked FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ?',
    [deviceId, before - READINGS_BACK_S, before],
  );
  const typed = await store.driver.all(
    "SELECT day, start, end, zone_seconds, avg_hr, max_hr, label FROM workouts WHERE device_id = ? AND source = 'manual' AND end > ? ORDER BY id",
    [deviceId, since],
  );
  const worn = engine.wear.filter((change) => change.t < before);
  const firstWorn = worn.findLastIndex((change) => change.t <= since);
  return JSON.stringify({
    before,
    record: DAY_RECORD_VERSION,
    versions: Object.values(versions).map((version) => version.algo),
    profile,
    calibration,
    zones,
    first: engine.first,
    readings,
    skewed: [engine.skewedChunks.size, [...engine.skewedChunks].reduce((max, id) => Math.max(max, id), 0)],
    edits: engine.edits.filter((edit) => Math.max(edit.offset, edit.targetOffset ?? 0) > since),
    activities: engine.activities.filter((activity) => activity.start < before && activity.end > since),
    worn: worn.slice(Math.max(0, firstWorn)),
    typed,
  });
}
