import { ACTIVITY_MAX_S, ACTIVITY_MIN_S, ACTIVITY_NOTE_MAX, DEFAULT_CALIBRATION, activityMetrics, loadModelFor, normalizeIntervals, parseActiveMinutes, sleepProblem } from '@openhoop/analytics';
import type { ActiveMinutes, Calibration, HrPoint, Interval, LoadReference } from '@openhoop/analytics';
import { SOURCE_RANK, validHr } from './pipeline';
import { mergeGaps, mergeRoutes } from './activityMerge';
import { listRoute, saveRoute } from './routes';
import type { DayRecord, SampleRow, SqlDriver, SqlValue, Store } from './store/types';

export { ACTIVITY_MAX_S, ACTIVITY_MIN_S, ACTIVITY_NOTE_MAX, loadReference } from '@openhoop/analytics';
export { mergeGaps, mergeRoutes } from './activityMerge';
export type { LoadReference } from '@openhoop/analytics';

export const ACTIVITY_SOURCES = ['manual', 'live', 'auto'] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

export const ACTIVITY_TYPE_MAX = 32;
export const ACTIVITY_MAX_PAUSES = 200;
const ZONE_COUNT = 6;

export interface ActivityMetricsRecord {
  activeS: number;
  load: number | null;
  loadReason: string | null;
  zoneSeconds: number[];
  avgHr: number | null;
  maxHr: number | null;
  hrSeconds: number;
  activeMinutes: ActiveMinutes | null;
}

export interface ActivityInput {
  deviceId: number;
  source: ActivitySource;
  detectedStart: number | null;
  type: string;
  start: number;
  end: number;
  paused: Interval[];
  note: string | null;
}

export interface ActivityRow extends ActivityInput {
  id: number;
  deletedAt: number | null;
  metrics: ActivityMetricsRecord;
  createdAt: number;
  updatedAt: number;
  mergedInto?: number;
}

export class ActivityInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ActivityInputError';
  }
}

type ActivityDb = {
  id: number;
  device_id: number;
  source: string;
  detected_start: number | null;
  type: string;
  start: number;
  end: number;
  paused: string;
  note: string | null;
  deleted_at: number | null;
  active_s: number;
  load: number | null;
  load_reason: string | null;
  zone_seconds: string;
  avg_hr: number | null;
  max_hr: number | null;
  hr_seconds: number;
  active_minutes: string | null;
  created_at: number;
  updated_at: number;
  merged_into?: number | null;
};

function isSource(value: string): value is ActivitySource {
  return (ACTIVITY_SOURCES as readonly string[]).includes(value);
}

function parseJson(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

function isInterval(value: unknown): value is Interval {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { start?: unknown; end?: unknown };
  return (
    typeof candidate.start === 'number' &&
    typeof candidate.end === 'number' &&
    Number.isFinite(candidate.start) &&
    Number.isFinite(candidate.end) &&
    candidate.end > candidate.start
  );
}

export function parsePaused(text: string): Interval[] {
  const parsed = parseJson(text);
  if (!Array.isArray(parsed)) return [];
  return normalizeIntervals(parsed.filter(isInterval).slice(0, ACTIVITY_MAX_PAUSES));
}

function parseZones(text: string): number[] {
  const parsed = parseJson(text);
  if (!Array.isArray(parsed) || parsed.length !== ZONE_COUNT) return new Array<number>(ZONE_COUNT).fill(0);
  return parsed.map((v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0));
}

function toActivity(row: ActivityDb): ActivityRow {
  if (!isSource(row.source)) throw new Error(`Unknown activity source in database: ${row.source}`);
  return {
    id: row.id,
    deviceId: row.device_id,
    source: row.source,
    detectedStart: row.detected_start,
    type: row.type,
    start: row.start,
    end: row.end,
    paused: parsePaused(row.paused),
    note: row.note,
    deletedAt: row.deleted_at,
    metrics: {
      activeS: row.active_s,
      load: row.load,
      loadReason: row.load_reason,
      zoneSeconds: parseZones(row.zone_seconds),
      avgHr: row.avg_hr,
      maxHr: row.max_hr,
      hrSeconds: row.hr_seconds,
      activeMinutes: row.active_minutes === null ? null : parseActiveMinutes(parseJson(row.active_minutes)),
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(typeof row.merged_into === 'number' ? { mergedInto: row.merged_into } : {}),
  };
}

function isWholeSecond(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function checkActivityInput(input: ActivityInput): ActivityInput {
  if (!isSource(input.source)) throw new ActivityInputError('unknown source');
  if ((input.source === 'auto') !== (input.detectedStart !== null)) throw new ActivityInputError('detected start mismatch');
  if (input.detectedStart !== null && !isWholeSecond(input.detectedStart)) throw new ActivityInputError('bad detected start');
  if (!isWholeSecond(input.start) || !isWholeSecond(input.end)) throw new ActivityInputError('bad time');
  if (input.end - input.start < ACTIVITY_MIN_S) throw new ActivityInputError('too short');
  if (input.end - input.start > ACTIVITY_MAX_S) throw new ActivityInputError('too long');
  const type = input.type.trim();
  if (type === '' || type.length > ACTIVITY_TYPE_MAX || !/^[a-z0-9-]+$/.test(type)) throw new ActivityInputError('bad type');
  const note = input.note === null ? null : input.note.trim().slice(0, ACTIVITY_NOTE_MAX);
  if (input.paused.length > ACTIVITY_MAX_PAUSES) throw new ActivityInputError('too many pauses');
  const paused = normalizeIntervals(input.paused.filter(isInterval))
    .map((p) => ({ start: Math.max(p.start, input.start), end: Math.min(p.end, input.end) }))
    .filter((p) => p.end > p.start);
  return { ...input, type, note: note === '' ? null : note, paused };
}

function metricParams(m: ActivityMetricsRecord): SqlValue[] {
  return [m.activeS, m.load, m.loadReason, JSON.stringify(m.zoneSeconds), m.avgHr, m.maxHr, m.hrSeconds, m.activeMinutes === null ? null : JSON.stringify(m.activeMinutes)];
}

export interface ActivityStore {
  list(deviceId: number): Promise<ActivityRow[]>;
  get(id: number): Promise<ActivityRow | null>;
  findDetected(deviceId: number, detectedStart: number): Promise<ActivityRow | null>;
  save(input: ActivityInput, metrics: ActivityMetricsRecord, now: number, id?: number): Promise<ActivityRow>;
  setMetrics(id: number, metrics: ActivityMetricsRecord): Promise<void>;
  setDeleted(id: number, deletedAt: number | null, now: number): Promise<void>;
  remove(id: number): Promise<void>;
  purgeDeleted(deviceId: number | null): Promise<number>;
}

export function bindActivityStore(driver: SqlDriver): ActivityStore {
  const get = async (id: number): Promise<ActivityRow | null> => {
    const rows = await driver.all<ActivityDb>('SELECT * FROM activities WHERE id = ?', [id]);
    const row = rows[0];
    return row === undefined ? null : toActivity(row);
  };

  return {
    get,

    async list(deviceId) {
      const rows = await driver.all<ActivityDb>('SELECT * FROM activities WHERE device_id = ? ORDER BY start, id', [deviceId]);
      return rows.map(toActivity);
    },

    async findDetected(deviceId, detectedStart) {
      const rows = await driver.all<ActivityDb>('SELECT * FROM activities WHERE device_id = ? AND detected_start = ?', [
        deviceId,
        detectedStart,
      ]);
      const row = rows[0];
      return row === undefined ? null : toActivity(row);
    },

    async save(raw, metrics, now, id) {
      const input = checkActivityInput(raw);
      const fields: SqlValue[] = [
        input.deviceId,
        input.source,
        input.detectedStart,
        input.type,
        input.start,
        input.end,
        JSON.stringify(input.paused),
        input.note,
      ];
      let savedId: number;
      if (id === undefined) {
        const result = await driver.run(
          `INSERT INTO activities (device_id, source, detected_start, type, start, end, paused, note,
             active_s, load, load_reason, zone_seconds, avg_hr, max_hr, hr_seconds, active_minutes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [...fields, ...metricParams(metrics), now, now],
        );
        savedId = result.lastInsertRowid;
      } else {
        const result = await driver.run(
          `UPDATE activities SET device_id = ?, source = ?, detected_start = ?, type = ?, start = ?, end = ?, paused = ?, note = ?,
             active_s = ?, load = ?, load_reason = ?, zone_seconds = ?, avg_hr = ?, max_hr = ?, hr_seconds = ?, active_minutes = ?, updated_at = ?
           WHERE id = ?`,
          [...fields, ...metricParams(metrics), now, id],
        );
        if (result.changes === 0) throw new ActivityInputError('activity does not exist');
        savedId = id;
      }
      const saved = await get(savedId);
      if (saved === null) throw new Error('Activity save did not persist');
      return saved;
    },

    async setMetrics(id, metrics) {
      await driver.run(
        `UPDATE activities SET active_s = ?, load = ?, load_reason = ?, zone_seconds = ?, avg_hr = ?, max_hr = ?, hr_seconds = ?, active_minutes = ? WHERE id = ?`,
        [...metricParams(metrics), id],
      );
    },

    async setDeleted(id, deletedAt, now) {
      await driver.run('UPDATE activities SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async remove(id) {
      await driver.run('DELETE FROM activities WHERE id = ?', [id]);
    },

    async purgeDeleted(deviceId) {
      const scope = deviceId === null ? '' : 'device_id = ? AND ';
      const params: SqlValue[] = deviceId === null ? [] : [deviceId];
      const purge = (): Promise<{ changes: number }> =>
        driver.run(`DELETE FROM activities WHERE ${scope}deleted_at IS NOT NULL AND source IN ('manual', 'live') AND merged_into IS NULL`, params);
      const release = (): Promise<{ changes: number }> =>
        driver.run(
          `UPDATE activities SET merged_into = NULL, merge_created = 0 WHERE ${scope}merged_into IS NOT NULL AND merged_into NOT IN (SELECT id FROM activities)`,
          params,
        );
      let purged = (await purge()).changes;
      while ((await release()).changes > 0) purged += (await purge()).changes;
      return purged;
    },
  };
}

export function heartRatePoints(rows: readonly SampleRow[]): HrPoint[] {
  const best = new Map<number, SampleRow>();
  for (const row of rows) {
    const current = best.get(row.t);
    if (current === undefined || SOURCE_RANK[row.source] < SOURCE_RANK[current.source]) best.set(row.t, row);
  }
  return [...best.values()].sort((a, b) => a.t - b.t).map((row) => ({ t: row.t, hr: validHr(row.hr), steps: row.steps, motionG: row.motionG }));
}

export function sleepSpans(days: readonly { sleep: Pick<DayRecord['sleep'], 'periods'> }[]): Interval[] {
  return days.flatMap((day) => day.sleep.periods.filter((p) => sleepProblem(p.onset, p.offset) === null).map((p) => ({ start: p.onset, end: p.offset })));
}

function withoutSleepMotion(points: HrPoint[], window: Interval, asleep: readonly Interval[]): HrPoint[] {
  const inside = asleep.filter((s) => s.end > window.start && s.start < window.end);
  if (inside.length === 0) return points;
  return points.map((p) => (inside.some((s) => p.t >= s.start && p.t < s.end) ? { ...p, motionG: null } : p));
}

export function metricsFromPoints(
  points: readonly HrPoint[],
  window: Interval,
  paused: readonly Interval[],
  ref: LoadReference,
  calibration: Calibration = DEFAULT_CALIBRATION,
): ActivityMetricsRecord {
  const m = activityMetrics(points, window, paused, ref.rest, ref.max, calibration, ref.zoneFloors ?? null, loadModelFor(ref.loadAlgo));
  return {
    activeS: m.activeS,
    load: m.load.ok ? m.load.value : null,
    loadReason: m.load.ok ? null : m.load.reason,
    zoneSeconds: [...m.zoneSeconds],
    avgHr: m.avgHr,
    maxHr: m.maxHr,
    hrSeconds: m.hrSeconds,
    activeMinutes: m.activeMinutes,
  };
}

export async function computeActivityMetrics(
  store: Store,
  deviceId: number,
  window: Interval,
  paused: readonly Interval[],
  ref: LoadReference,
  asleep: readonly Interval[],
  calibration: Calibration = DEFAULT_CALIBRATION,
): Promise<ActivityMetricsRecord> {
  const rows = await store.samplesBetween(deviceId, window.start, window.end);
  return metricsFromPoints(withoutSleepMotion(heartRatePoints(rows), window, asleep), window, paused, ref, calibration);
}

export type MergeProblem = 'too-few' | 'missing' | 'deleted' | 'other-device' | 'days-apart' | 'too-long' | 'too-many-pauses' | 'route-too-large';

export type MergeSource = Pick<ActivityRow, 'deviceId' | 'source' | 'type' | 'start' | 'end' | 'paused' | 'note' | 'deletedAt'>;

export type MergePlan = { ok: true; input: ActivityInput } | { ok: false; problem: MergeProblem };

const DAY_S = 86_400;

function localDay(unixS: number, tzOffsetS: number): number {
  return Math.floor((unixS + tzOffsetS) / DAY_S);
}

export function planMerge(sources: readonly MergeSource[], tzOffsetS: number, type?: string): MergePlan {
  const first = sources[0];
  if (first === undefined || sources.length < 2) return { ok: false, problem: 'too-few' };
  if (sources.some((s) => s.deletedAt !== null)) return { ok: false, problem: 'deleted' };
  if (sources.some((s) => s.deviceId !== first.deviceId)) return { ok: false, problem: 'other-device' };
  const days = sources.map((s) => localDay(s.start, tzOffsetS));
  if (Math.max(...days) - Math.min(...days) > 1) return { ok: false, problem: 'days-apart' };
  const start = Math.min(...sources.map((s) => s.start));
  const end = Math.max(...sources.map((s) => s.end));
  if (end - start > ACTIVITY_MAX_S) return { ok: false, problem: 'too-long' };
  const paused = normalizeIntervals([...sources.flatMap((s) => s.paused), ...mergeGaps(sources)]);
  if (paused.length > ACTIVITY_MAX_PAUSES) return { ok: false, problem: 'too-many-pauses' };
  const ordered = [...sources].sort((a, b) => a.start - b.start);
  const longest = ordered.reduce((best, s) => (s.end - s.start > best.end - best.start ? s : best));
  const notes = ordered.flatMap((s) => (s.note === null || s.note.trim() === '' ? [] : [s.note.trim()]));
  const note = notes.length === 0 ? null : notes.join('\n').slice(0, ACTIVITY_NOTE_MAX);
  return {
    ok: true,
    input: {
      deviceId: first.deviceId,
      source: sources.every((s) => s.source === 'live') ? 'live' : 'manual',
      detectedStart: null,
      type: type === undefined || type.trim() === '' ? longest.type : type,
      start,
      end,
      paused,
      note,
    },
  };
}

export const EMPTY_ACTIVITY_METRICS: ActivityMetricsRecord = {
  activeS: 0,
  load: null,
  loadReason: 'no-data',
  zoneSeconds: new Array<number>(ZONE_COUNT).fill(0),
  avgHr: null,
  maxHr: null,
  hrSeconds: 0,
  activeMinutes: null,
};

export interface MergeOptions {
  tzOffsetS: number;
  now: number;
  ref: LoadReference;
  asleep: readonly Interval[];
  calibration?: Calibration;
  detected?: readonly ActivityInput[];
  type?: string;
}

export type MergeResult = { ok: true; merged: ActivityRow; superseded: number[] } | { ok: false; problem: MergeProblem };

/**
 * Joins two or more activities into one over their whole span. The originals are kept, marked deleted and pointing at
 * the merged activity, so unmergeActivity can bring them back. Detected workouts that have no stored row yet are passed
 * as `detected` and stored only for the merge, so an unmerge removes them again.
 */
export async function mergeActivities(store: Store, ids: readonly number[], options: MergeOptions): Promise<MergeResult> {
  const activities = bindActivityStore(store.driver);
  const unique = [...new Set(ids)];
  const rows: ActivityRow[] = [];
  for (const id of unique) {
    const row = await activities.get(id);
    if (row === null) return { ok: false, problem: 'missing' };
    rows.push(row);
  }
  const detected = (options.detected ?? []).map((raw) => checkActivityInput(raw));
  const plan = planMerge([...rows, ...detected.map((d) => ({ ...d, deletedAt: null }))], options.tzOffsetS, options.type);
  if (!plan.ok) return plan;
  const ordered = [...rows].sort((a, b) => a.start - b.start || a.id - b.id);
  const route = mergeRoutes(await Promise.all(ordered.map((row) => listRoute(store.driver, row.id))));
  if (route === null) return { ok: false, problem: 'route-too-large' };
  const { input } = plan;
  const metrics = await computeActivityMetrics(store, input.deviceId, { start: input.start, end: input.end }, input.paused, options.ref, options.asleep, options.calibration);
  const { now } = options;
  return store.driver.transaction(async (tx) => {
    const txStore = bindActivityStore(tx);
    const created: number[] = [];
    for (const d of detected) created.push((await txStore.save(d, EMPTY_ACTIVITY_METRICS, now)).id);
    const merged = await txStore.save(input, metrics, now);
    if (route.length > 0) await saveRoute(tx, merged.id, route);
    const superseded = [...rows.map((r) => r.id), ...created];
    for (const id of superseded) {
      const result = await tx.run(
        'UPDATE activities SET deleted_at = ?, updated_at = ?, merged_into = ?, merge_created = ? WHERE id = ? AND deleted_at IS NULL',
        [now, now, merged.id, created.includes(id) ? 1 : 0, id],
      );
      if (result.changes !== 1) throw new ActivityInputError('activity changed during merge');
    }
    const saved = await txStore.get(merged.id);
    if (saved === null) throw new Error('Merged activity did not persist');
    return { ok: true as const, merged: saved, superseded };
  });
}

export async function mergedFrom(driver: SqlDriver, mergedId: number): Promise<ActivityRow[]> {
  const rows = await driver.all<ActivityDb>('SELECT * FROM activities WHERE merged_into = ? ORDER BY start, id', [mergedId]);
  return rows.map(toActivity);
}

/** Undoes mergeActivities: the originals come back and the merged activity with its route is removed. */
export async function unmergeActivity(store: Store, mergedId: number, now: number): Promise<number[] | null> {
  return store.driver.transaction(async (tx) => {
    const originals = await tx.all<{ id: number; merge_created: number }>('SELECT id, merge_created FROM activities WHERE merged_into = ? ORDER BY start, id', [mergedId]);
    if (originals.length === 0) return null;
    await tx.run('DELETE FROM activities WHERE merged_into = ? AND merge_created = 1', [mergedId]);
    await tx.run('UPDATE activities SET deleted_at = NULL, merged_into = NULL, updated_at = ? WHERE merged_into = ?', [now, mergedId]);
    await tx.run('DELETE FROM route_points WHERE activity_id = ?', [mergedId]);
    await tx.run('DELETE FROM activities WHERE id = ?', [mergedId]);
    return originals.filter((row) => row.merge_created === 0).map((row) => row.id);
  });
}
