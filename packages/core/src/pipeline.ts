import { PLAUSIBLE_HR_MAX_BPM, PLAUSIBLE_HR_MIN_BPM, spanProblem } from '@openhoop/analytics';
import type { Interval, Profile } from '@openhoop/analytics';
import { FrameError, decodeFrame } from '@openhoop/protocol';
import type { Packet } from '@openhoop/protocol';
import { bindActivityStore } from './activities';
import { isBelievable } from './clockDrift';
import { placedPacket } from './clockRestart';
import { finishedSessionSpans } from './strength';
import { loadAlgoChoices } from './algoChoices';
import { SLOTS } from './candidates/index';
import type { CandidateMetric } from './candidates/index';
import { activeAlgos, shadowCollector } from './day/shadow';
import type { ShadowDay, ShadowValues } from './day/shadow';
import {
  BLOCK_S,
  SOURCE_RANK,
  computeDay,
  datesAround,
  dayNumber,
  daySpan,
  dayStart,
  dayWindow,
  doneBefore,
  engineContext,
  firstToCompute,
  formatDayIndex,
  localDayIndex,
  newestTime,
  nightScan,
  nightScanEnd,
  startingNights,
  utcYear,
} from './engine/index';
import type { Block, BlockRun, ComputedDay, DayBreakdown, DayWindow, EngineContext, EngineSettings, Span } from './engine/index';
import { packEventFromPacket, sampleFromPacket } from './mapping';
import { observedMaxHr } from './observedMax';
import { plausibleDay } from './plausibility';
import { LOOK_BACK_MAX_S, inputsBefore, parseKnownInputs, recomputeInputsKey } from './recomputeInputs';
import { emptySignals, insertSignals, mergeSignals, signalRangeOf, signalsFromPacket } from './signals';
import { loadWearChanges } from './wear';
import { ChunkIntegrityError } from './store/chunkCodec';
import { loadTzTimeline, tzOffsetAt } from './tzTimeline';
import { bindStore, deleteDayInTx, parseRr, toSampleSource, toSampleState, writeDayInTx, writeSleepStagesInTx } from './store/store';
import type { DayRecord, DeleteBeforeResult, PackEventRow, SampleRow, Store } from './store/types';

export { stepsPerHour } from './day/summary';
export { SOURCE_RANK, dayKey, pickMainNight, samplesFromRows, validHr } from './engine/index';
export { SKIN_BASELINE_MIN_DAYS } from './thresholds';

const CLOCK_OFFSET_LIMIT_S = 120;
const EARLIEST_DAY = '0000-01-01';
const LATEST_DAY = '9999-12-31';

export interface RecomputeOptions extends Omit<EngineSettings, 'zones'> {
  /** The phone's time. Readings dated later are left out: a clock was wrong when they were made. */
  nowS?: number;
  from: number;
  /**
   * Readings before this moment are the ones the last run had. When that proves true of everything else the days are made of,
   * the run starts at the first day that changes from here on, and not at `from`.
   */
  newFrom?: number;
  to: number;
  /** Used only while the device has no stored history of time zones. */
  tzOffsetS: number;
}

export interface ShadowOptions extends RecomputeOptions {
  metric?: CandidateMetric;
}

const WRITE_BATCH_DAYS = 30;

type RawBlockRow = {
  t: number;
  source: string;
  hr: number | null;
  rr: string;
  steps: number | null;
  skin_temp_c: number | null;
  spo2_raw: number | null;
  state: string | null;
  motion_g: number | null;
  aux_temp_dc: number | null;
  chunk_id: number | null;
};

interface Run {
  store: Store;
  engine: EngineContext;
  manualDays: ReadonlySet<string>;
}

async function fetchBlocks({ store, engine }: Run, run: BlockRun): Promise<void> {
  // Held locally: the loop runs for every stored second, and a lookup in another module costs more than the comparison.
  const ranks = SOURCE_RANK;
  const blockS = BLOCK_S;
  const minHr = PLAUSIBLE_HR_MIN_BPM;
  const maxHr = PLAUSIBLE_HR_MAX_BPM;
  const sourceOf = toSampleSource;
  const stateOf = toSampleState;
  const beatsOf = parseRr;
  const rows = await store.driver.all<RawBlockRow>(
    'SELECT t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc, chunk_id FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? ORDER BY t, source',
    [engine.deviceId, run.first * blockS, (run.last + 1) * blockS],
  );
  const numBlocks = run.last - run.first + 1;
  const blockList = new Array<Block>(numBlocks);
  for (let k = 0; k < numBlocks; k++) {
    const b: Block = { samples: [], chunks: [] };
    blockList[k] = b;
    engine.blocks.set(run.first + k, b);
  }
  const baseBlock = run.first;
  const rowCount = rows.length;
  let best = rows[0];
  if (best !== undefined) {
    let bestRank = ranks[sourceOf(best.source)];
    let bestState = stateOf(best.state);
    let bestT = best.t;
    for (let i = 1; i < rowCount; i++) {
      const row = rows[i];
      if (row === undefined) continue;
      const source = sourceOf(row.source);
      const state = stateOf(row.state);
      const rank = ranks[source];
      const t = row.t;
      if (t === bestT) {
        if (rank < bestRank) {
          best = row;
          bestRank = rank;
          bestState = state;
        }
        continue;
      }
      const bIdx = Math.floor(bestT / blockS) - baseBlock;
      const curBlock = blockList[bIdx];
      if (curBlock !== undefined) {
        const hr = best.hr;
        curBlock.samples.push({
          t: bestT,
          hr: hr !== null && hr >= minHr && hr <= maxHr ? hr : null,
          rr: beatsOf(best.rr),
          steps: best.steps,
          skinTempC: best.skin_temp_c,
          spo2Raw: best.spo2_raw,
          state: bestState,
          motionG: best.motion_g,
          auxTempC: best.aux_temp_dc === null ? null : best.aux_temp_dc / 10,
        });
        curBlock.chunks.push(best.chunk_id);
      }
      best = row;
      bestRank = rank;
      bestState = state;
      bestT = t;
    }
    const bIdx = Math.floor(bestT / blockS) - baseBlock;
    const curBlock = blockList[bIdx];
    if (curBlock !== undefined) {
      const hr = best.hr;
      curBlock.samples.push({
        t: bestT,
        hr: hr !== null && hr >= minHr && hr <= maxHr ? hr : null,
        rr: beatsOf(best.rr),
        steps: best.steps,
        skinTempC: best.skin_temp_c,
        spo2Raw: best.spo2_raw,
        state: bestState,
        motionG: best.motion_g,
        auxTempC: best.aux_temp_dc === null ? null : best.aux_temp_dc / 10,
      });
      curBlock.chunks.push(best.chunk_id);
    }
  }
}

async function load(run: Run, span: Span | null): Promise<void> {
  if (span === null) return;
  for (const missing of run.engine.blocks.missing(span)) await fetchBlocks(run, missing);
}

async function windowOf(run: Run, index: number): Promise<DayWindow> {
  const nights = new Set([...startingNights(run.engine, index), ...startingNights(run.engine, index + 1)]);
  for (const night of nights) await load(run, nightScan(run.engine, night));
  return dayWindow(run.engine, index);
}

function ageAt(profile: Profile, unixS: number): number | null {
  const birthYear = profile.birthYear;
  if (birthYear === null || !Number.isFinite(birthYear)) return null;
  const age = utcYear(unixS) - birthYear;
  return age >= 0 ? age : null;
}

async function loggedActivities(store: Store, deviceId: number): Promise<Interval[]> {
  const activities = (await bindActivityStore(store.driver).list(deviceId)).filter((a) => a.deletedAt === null);
  const sessions = await finishedSessionSpans(store.driver);
  return [...activities, ...sessions].filter((a) => spanProblem(a.start, a.end) === null).map((a) => ({ start: a.start, end: a.end }));
}

async function firstAffectedDay(run: Run, from: number): Promise<DayWindow | null> {
  const { last } = run.engine;
  const lastIndex = datesAround(run.engine, last).last;
  for (let index = datesAround(run.engine, from).first; index <= lastIndex; index++) {
    const window = await windowOf(run, index);
    if (window.start > last) return null;
    if (window.end > window.start && window.end > from) return window;
  }
  return null;
}

async function hasReadings({ store, engine }: Run, { start, end }: DayWindow): Promise<boolean> {
  return end > start && (await store.driver.all('SELECT 1 FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? LIMIT 1', [engine.deviceId, start, end])).length > 0;
}

/**
 * The first day whose record can differ now that there are readings from this moment on, when everything before it is as the last run had it.
 * A day can end before the new readings and still change: they can make another sleep the main night of the next date, and that moves its end.
 */
async function firstDayBehind(run: Run, from: number): Promise<DayWindow | null> {
  const { store, engine } = run;
  const { last } = engine;
  const lastIndex = datesAround(engine, last).last;
  for (let index = datesAround(engine, from).first; index <= lastIndex; index++) {
    const stored = await store.getDay(engine.deviceId, formatDayIndex(index));
    if (stored !== null && nightScanEnd(engine, index) <= from) {
      // No new reading can move the night this day started with, so its start is as stored and only its end is looked at.
      for (const night of startingNights(engine, index + 1)) await load(run, nightScan(engine, night));
      const end = Math.min(dayStart(engine, index + 1), last + 1);
      if (end <= from && end === stored.end) continue;
    }
    const window = await windowOf(run, index);
    if (window.start > last) return null;
    if (window.end > from || stored !== null || (await hasReadings(run, window))) return window;
  }
  return null;
}

async function openRun(store: Store, opts: RecomputeOptions, first: number, lastSampleT: number, allVersions: boolean): Promise<Run | null> {
  const { deviceId } = opts;
  const edits = await store.listSleepEdits(deviceId);
  const last = newestTime(lastSampleT, edits, opts.nowS);
  if (first > last) return null;
  const skewedRows = await store.driver.all<{ id: number }>(
    'SELECT id FROM raw_chunks WHERE device_id = ? AND ABS(clock_offset_s) > ?',
    [deviceId, CLOCK_OFFSET_LIMIT_S],
  );
  const manualRows = await store.driver.all<{ day: string }>(
    "SELECT DISTINCT day FROM workouts WHERE device_id = ? AND source = 'manual'",
    [deviceId],
  );
  const wear = await loadWearChanges(store, deviceId);
  const activities = await loggedActivities(store, deviceId);
  const slots = opts.slots ?? SLOTS;
  const choices = opts.choices ?? (await loadAlgoChoices(store, slots));
  const zones = (await loadTzTimeline(store, deviceId)) ?? [{ from: 0, offsetS: opts.tzOffsetS }];
  const engine = engineContext({ ...opts, slots, choices, zones }, { first, last, edits, wear, activities, skewedChunks: new Set(skewedRows.map((r) => r.id)) });
  const usesObserved = allVersions || engine.versions.maxHr.algo !== slots.maxHr.current.algo;
  if (engine.profile.observedMaxHr === undefined && usesObserved) {
    engine.profile = { ...engine.profile, observedMaxHr: (await observedMaxHr(store, deviceId, ageAt(engine.profile, last)))?.bpm ?? null };
  }
  return { store, engine, manualDays: new Set(manualRows.map((r) => r.day)) };
}

interface Visitor {
  /** Before anything is calculated. Gives the moment from which readings are new when nothing else changed since the last run, null otherwise. */
  begin?(run: Run): Promise<number | null>;
  /** The metrics whose other versions run beside the one in use; undefined runs none. */
  shadow?: CandidateMetric | null;
  visit(day: ComputedDay, window: DayWindow, values: ShadowValues, engine: EngineContext): Promise<void> | void;
  /** After the last day, with the dates that were gone through. */
  finish?(run: Run, fromDay: string, toDay: string): Promise<void>;
}

/** Where a run starts and the days before it; null when no day is affected. */
async function startFrom(run: Run, from: number, onlyNew = false): Promise<{ firstIndex: number; history: DayRecord[] } | null> {
  const affected = await (onlyNew ? firstDayBehind(run, from) : firstAffectedDay(run, from));
  if (affected === null) return null;
  const before = await run.store.listDays(run.engine.deviceId, EARLIEST_DAY, formatDayIndex(affected.index - 1));
  const firstIndex = firstToCompute(affected, before);
  return { firstIndex, history: before.filter((d) => dayNumber(d.day) < firstIndex).map(plausibleDay) };
}

async function runDays(store: Store, opts: RecomputeOptions, visitor: Visitor, onProgress?: (done: number, total: number) => void): Promise<void> {
  const { deviceId } = opts;
  const range = await store.sampleBounds(deviceId);
  if (range === null) return;
  const run = await openRun(store, opts, range.first, range.last, visitor.shadow !== undefined);
  if (run === null) return;
  const { engine } = run;
  const { last } = engine;
  const to = Math.min(opts.to, last + 1);
  const newFrom = (await visitor.begin?.(run)) ?? null;
  const from = Math.max(newFrom ?? opts.from, range.first);
  if (from >= to) return;

  let start = await startFrom(run, from, newFrom !== null);
  if (start !== null && start.history.length === 0 && from > range.first) start = await startFrom(run, range.first);
  if (start === null) return;
  const { firstIndex, history } = start;

  const total = Math.max(1, localDayIndex(to - 1, tzOffsetAt(engine.zones, to - 1)) - firstIndex + 1);
  let index = firstIndex;
  for (; ; index++) {
    const window = await windowOf(run, index);
    if (window.start >= to || window.start > last) break;
    onProgress?.(Math.min(index - firstIndex, total), total);
    if (window.end <= window.start) continue;
    await load(run, daySpan(window));
    const existing = run.manualDays.has(window.key) ? await store.getDay(deviceId, window.key) : null;
    const collector = visitor.shadow === undefined ? null : shadowCollector(visitor.shadow);
    const day = computeDay(engine, window, history, { existing, shadow: collector?.sink ?? null });
    if (day === null) continue;
    history.push(plausibleDay(day.record));
    engine.blocks.evictBefore(doneBefore(engine, index, window.end));
    await visitor.visit(day, window, collector?.values() ?? {}, engine);
  }
  await visitor.finish?.(run, formatDayIndex(firstIndex), to > last ? LATEST_DAY : formatDayIndex(index - 1));
  onProgress?.(total, total);
}

/** A stored day whose readings all went to other days would count them twice. Days without readings, and what the wearer added by hand, are kept. */
async function removeReplacedDays({ store, engine, manualDays }: Run, computed: readonly DayRecord[], fromDay: string, toDay: string): Promise<void> {
  const { deviceId, last } = engine;
  const written = new Set(computed.map((d) => d.day));
  const placedEdits = new Set(computed.flatMap((d) => d.sleep.periods.map((p) => p.editId)));
  const unplaced = new Set(engine.edits.filter((e) => !e.removed && !placedEdits.has(e.id)).map((e) => e.id));
  const replaced: string[] = [];
  const keys = await store.driver.all<{ day: string }>('SELECT day FROM daily_metrics WHERE device_id = ? AND day >= ? AND day <= ?', [deviceId, fromDay, toDay]);
  for (const { day: key } of keys) {
    const day = written.has(key) || manualDays.has(key) ? null : await store.getDay(deviceId, key);
    if (day === null || day.start > last) continue;
    if (day.sleep.periods.some((p) => p.editId !== null && unplaced.has(p.editId))) continue;
    const rows = await store.driver.all('SELECT 1 FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? LIMIT 1', [deviceId, day.start, day.end]);
    if (rows.length > 0) replaced.push(day.day);
  }
  if (replaced.length === 0) return;
  await store.driver.transaction(async (tx) => {
    for (const day of replaced) await deleteDayInTx(tx, deviceId, day);
  });
}

type PendingWrite = Pick<ComputedDay, 'record' | 'stages'>;

export async function recomputeDays(store: Store, opts: RecomputeOptions, onProgress?: (done: number, total: number) => void): Promise<DayRecord[]> {
  const { deviceId, from, newFrom } = opts;
  const records: DayRecord[] = [];
  const pending: PendingWrite[] = [];
  let inputs: string | null = null;
  const flush = async (): Promise<void> => {
    if (pending.length === 0) return;
    const batch = pending.splice(0, pending.length);
    await store.driver.transaction(async (tx) => {
      for (const { record, stages } of batch) {
        await writeDayInTx(tx, record);
        await writeSleepStagesInTx(tx, opts.deviceId, record.start, record.end, stages);
      }
    });
  };
  await runDays(
    store,
    opts,
    {
      begin: async ({ engine }) => {
        const known = parseKnownInputs(await store.getSetting(recomputeInputsKey(deviceId)));
        const newest = (await store.getSyncState(deviceId))?.newestSampleT ?? null;
        inputs = newest === null || opts.to <= engine.last ? null : await inputsBefore(store, engine, newest);
        // Days that are half written match no inputs at all until the run is over.
        if (known !== null) await store.setSetting(recomputeInputsKey(deviceId), '');
        if (known === null || newFrom === undefined || known.covers > from || from > newFrom || newFrom - from > LOOK_BACK_MAX_S) return null;
        return known.inputs === (await inputsBefore(store, engine, newFrom)) ? newFrom : null;
      },
      visit: async ({ record, stages }) => {
        records.push(record);
        pending.push({ record, stages });
        if (pending.length >= WRITE_BATCH_DAYS) await flush();
      },
      finish: async (run, fromDay, toDay) => {
        await flush();
        await removeReplacedDays(run, records, fromDay, toDay);
        if (inputs !== null) await store.setSetting(recomputeInputsKey(deviceId), JSON.stringify({ covers: from, inputs }));
      },
    },
    onProgress,
  );
  return records;
}

export async function shadowDays(store: Store, opts: ShadowOptions, onProgress?: (done: number, total: number) => void): Promise<ShadowDay[]> {
  const out: ShadowDay[] = [];
  const visit: Visitor['visit'] = ({ record }, { key, start, end }, values, engine) => {
    out.push({ day: key, start, end, record, active: activeAlgos(engine.versions), values });
  };
  await runDays(store, opts, { shadow: opts.metric ?? null, visit }, onProgress);
  return out;
}

export interface ExplainedDay {
  record: DayRecord;
  breakdown: DayBreakdown;
}

/** The days of a range with everything behind their scores, worked out afresh. Nothing is stored. */
export async function explainDays(store: Store, opts: RecomputeOptions): Promise<ExplainedDay[]> {
  const out: ExplainedDay[] = [];
  await runDays(store, opts, { visit: ({ record, breakdown }) => void out.push({ record, breakdown }) });
  return out;
}

async function sortChunks(store: Store, deviceId: number): Promise<{ readable: number[]; damaged: number[] }> {
  const readable: number[] = [];
  const damaged: number[] = [];
  for (const id of await store.listChunkIds(deviceId)) {
    try {
      await store.readChunkFrames(id);
      readable.push(id);
    } catch (error) {
      if (!(error instanceof ChunkIntegrityError)) throw error;
      damaged.push(id);
    }
  }
  return { readable, damaged };
}

export async function rebuildFromRaw(
  store: Store,
  deviceId: number,
): Promise<{ chunks: number; samples: number; signalRange: { from: number; to: number } | null }> {
  return store.driver.transaction(async (tx) => {
    const inner = bindStore(tx);
    const device = await inner.getDevice(deviceId);
    const ownerSince = device?.ownerSince ?? null;
    const { readable: chunkIds, damaged } = await sortChunks(inner, deviceId);
    // History whose raw chunk was pruned has no chunk_id, and a damaged chunk has no frames any more: neither can be rebuilt, so their rows stay.
    const replaced = `device_id = ? AND chunk_id IS NOT NULL AND chunk_id NOT IN (${damaged.join(', ')})`;
    await tx.run(`DELETE FROM samples_1hz WHERE source = 'history' AND ${replaced}`, [deviceId]);
    await tx.run(`DELETE FROM imu_blocks WHERE ${replaced}`, [deviceId]);
    await tx.run(`DELETE FROM optical_bursts WHERE ${replaced}`, [deviceId]);
    await inner.clearDerived(deviceId);
    let samples = 0;
    let signalRange: { from: number; to: number } | null = null;
    for (const chunkId of chunkIds) {
      const rows: SampleRow[] = [];
      const packRows: PackEventRow[] = [];
      const signals = emptySignals();
      const meta = await inner.getChunkMeta(chunkId);
      const readAt = meta === null ? null : meta.receivedAt + Math.max(0, meta.clockOffsetS ?? 0);
      for (const frame of await inner.readChunkFrames(chunkId)) {
        const decoded = tryDecode(frame);
        if (decoded === null) continue;
        const packet = placedPacket(decoded, meta?.restartOffsetS ?? null);
        if (readAt !== null && 'unixS' in packet && !isBelievable(packet.unixS, readAt)) continue;
        const pack = packEventFromPacket(deviceId, packet);
        if (pack !== null && (ownerSince === null || pack.t >= ownerSince)) packRows.push(pack);
        if (packet.kind === 'record' && (ownerSince === null || packet.unixS >= ownerSince)) mergeSignals(signals, signalsFromPacket(deviceId, packet));
        const row = sampleFromPacket(deviceId, packet, chunkId);
        if (row === null || (ownerSince !== null && row.t < ownerSince)) continue;
        rows.push({ ...row, source: 'history' });
      }
      samples += await inner.insertSamples(rows);
      await inner.insertPackEvents(packRows, chunkId);
      await insertSignals(tx, signals, chunkId);
      const range = signalRangeOf(signals);
      if (range !== null) signalRange = signalRange === null ? range : { from: Math.min(signalRange.from, range.from), to: Math.max(signalRange.to, range.to) };
    }
    return { chunks: chunkIds.length, samples, signalRange };
  });
}

function tryDecode(frame: Uint8Array): Packet | null {
  try {
    return decodeFrame(frame);
  } catch (error) {
    if (error instanceof FrameError) return null;
    throw error;
  }
}

export function newestFrameTime(frames: Uint8Array[], restartOffsetS: number | null = null): number | null {
  let newest: number | null = null;
  for (const frame of frames) {
    const decoded = tryDecode(frame);
    const packet = decoded === null ? null : placedPacket(decoded, restartOffsetS);
    if (packet === null || !('unixS' in packet)) continue;
    if (newest === null || packet.unixS > newest) newest = packet.unixS;
  }
  return newest;
}

export function deleteDataBefore(store: Store, deviceId: number, t: number): Promise<DeleteBeforeResult> {
  return store.deleteBefore(deviceId, t, newestFrameTime);
}
