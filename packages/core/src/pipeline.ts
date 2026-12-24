import {
  BED_LEAD_IN_MAX_S,
  DEFAULT_CALIBRATION,
  PLAUSIBLE_HR_MAX_BPM,
  PLAUSIBLE_HR_MIN_BPM,
  STRESS_POST_WORKOUT_S,
  groupNights,
  spanProblem,
  sleepPeriods,
  withBedTime,
  withStillLeadIn,
  withoutAwakeTails,
} from '@openhoop/analytics';
import type { Calibration, Interval, Night, Profile, Sample, SleepPeriod } from '@openhoop/analytics';
import { FrameError, decodeFrame } from '@openhoop/protocol';
import type { Packet } from '@openhoop/protocol';
import { bindActivityStore } from './activities';
import { isBelievable, latestBelievableS } from './clockDrift';
import { placedPacket } from './clockRestart';
import { finishedSessionSpans } from './strength';
import { loadAlgoChoices } from './algoChoices';
import type { AlgoChoices } from './algoChoices';
import { SLOTS, activeVersions } from './candidates/index';
import type { ActiveVersions, CandidateMetric, Slots } from './candidates/index';
import { missing } from './day/derive';
import { effortValues } from './day/effort';
import type { DayInputs, ShadowSink } from './day/inputs';
import { activeAlgos, runSlot, shadowCollector } from './day/shadow';
import type { ShadowDay } from './day/shadow';
import { nightValues } from './day/night';
import { readinessValues } from './day/readiness';
import { recoveryValues } from './day/recovery';
import { skinValues } from './day/skin';
import { sleepScores } from './day/sleepScores';
import { daySummary } from './day/summary';
import { packEventFromPacket, sampleFromPacket } from './mapping';
import { observedMaxHr } from './observedMax';
import { plausibleDay } from './plausibility';
import { dayNumber } from './previewSummary';
import { emptySignals, insertSignals, mergeSignals, signalRangeOf, signalsFromPacket } from './signals';
import { applySleepEdits, editsTouching, measuredNight } from './sleepEdits';
import type { MergedSleepPeriod } from './sleepEdits';
import { emptyWornSeconds, loadWearChanges, phaseAt, readingGaps, wornSeconds } from './wear';
import type { WearChange } from './wear';
import { ChunkIntegrityError } from './store/chunkCodec';
import { bindStore, deleteDayInTx, parseRr, toSampleSource, toSampleState, writeDayInTx, writeSleepStagesInTx } from './store/store';
import { MAIN_NIGHT_LATEST_TOD_S, MAIN_NIGHT_SCAN_AFTER_S, SKIN_BASELINE_MIN_DAYS } from './thresholds';
import { loadTzTimeline, localDayStart, nightOffsetS, timeOfDay, tzOffsetAt, tzOffsetsBetween } from './tzTimeline';
import type { TzTimeline } from './tzTimeline';
import type {
  DayRecord,
  DeleteBeforeResult,
  Derived,
  PackEventRow,
  SampleRow,
  SampleSource,
  SleepEdit,
  SleepRole,
  SleepPeriodRecord,
  SleepStagesSummary,
  StageEpochRow,
  Store,
} from './store/types';

export { stepsPerHour } from './day/summary';

const DAY_S = 86_400;
const WEAR_ALGO = 'wear.time@1';
const HOUR_S = 3_600;
const BLOCK_S = HOUR_S;
const SCAN_BEFORE_S = 12 * HOUR_S;
const SCAN_AFTER_S = MAIN_NIGHT_SCAN_AFTER_S;
const CLOCK_OFFSET_LIMIT_S = 120;
const PARTIAL_DAY_SAMPLES = 20 * HOUR_S;
export { SKIN_BASELINE_MIN_DAYS };
const EARLIEST_DAY = '0000-01-01';
const LATEST_DAY = '9999-12-31';

export const SOURCE_RANK: Readonly<Record<SampleSource, number>> = { history: 0, live: 1, hrm: 2 };

export interface RecomputeOptions {
  /** The phone's time. Readings dated later are left out: a clock was wrong when they were made. */
  nowS?: number;
  deviceId: number;
  from: number;
  to: number;
  profile: Profile;
  /** Used only while the device has no stored history of time zones. */
  tzOffsetS: number;
  calibration?: Calibration;
  choices?: AlgoChoices;
  slots?: Slots;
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

interface Context {
  store: Store;
  deviceId: number;
  profile: Profile;
  zones: TzTimeline;
  calibration: Calibration;
  first: number;
  last: number;
  edits: SleepEdit[];
  mains: Map<number, Night<MergedSleepPeriod> | null>;
  blocks: Map<number, Block>;
  wear: WearChange[];
  activities: Interval[];
  skewedChunks: Set<number>;
  manualDays: Set<string>;
}

interface Block {
  samples: Sample[];
  chunks: (number | null)[];
}

interface Loaded {
  samples: Sample[];
  chunkIds: number[];
}

function civilFromDays(days: number): { y: number; m: number; d: number } {
  const z = days + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1_460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

function ageAt(profile: Profile, unixS: number): number | null {
  const birthYear = profile.birthYear;
  if (birthYear === null || !Number.isFinite(birthYear)) return null;
  const age = new Date(unixS * 1000).getUTCFullYear() - birthYear;
  return age >= 0 ? age : null;
}

function formatDayIndex(index: number): string {
  const { y, m, d } = civilFromDays(index);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function localDayIndex(unixS: number, tz: number): number {
  return Math.floor((unixS + tz) / DAY_S);
}

export function dayKey(unixS: number, tzOffsetS: number): string {
  return formatDayIndex(localDayIndex(unixS, tzOffsetS));
}

export function validHr(hr: number | null): number | null {
  return hr !== null && hr >= PLAUSIBLE_HR_MIN_BPM && hr <= PLAUSIBLE_HR_MAX_BPM ? hr : null;
}

export function samplesFromRows(rows: SampleRow[]): Sample[] {
  return toBlock(rows).samples;
}

function toBlock(rows: SampleRow[]): Block {
  const samples: Sample[] = [];
  const chunks: (number | null)[] = [];
  let best: SampleRow | null = null;
  const flush = (row: SampleRow): void => {
    samples.push({
      t: row.t,
      hr: validHr(row.hr),
      rr: row.rr,
      steps: row.steps,
      skinTempC: row.skinTempC,
      spo2Raw: row.spo2Raw,
      state: row.state,
      motionG: row.motionG,
      auxTempC: row.auxTempC ?? null,
    });
    chunks.push(row.chunkId);
  };
  for (const row of rows) {
    if (best !== null && best.t === row.t) {
      if (SOURCE_RANK[row.source] < SOURCE_RANK[best.source]) best = row;
      continue;
    }
    if (best !== null) flush(best);
    best = row;
  }
  if (best !== null) flush(best);
  return { samples, chunks };
}

async function fetchBlocks(ctx: Context, firstBlock: number, lastBlock: number): Promise<void> {
  let runStart = -1;
  const flushRun = async (runEnd: number): Promise<void> => {
    if (runStart < 0) return;
    const rows = await ctx.store.driver.all<RawBlockRow>(
      'SELECT t, source, hr, rr, steps, skin_temp_c, spo2_raw, state, motion_g, aux_temp_dc, chunk_id FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? ORDER BY t, source',
      [ctx.deviceId, runStart * BLOCK_S, (runEnd + 1) * BLOCK_S],
    );
    const numBlocks = runEnd - runStart + 1;
    const blockList = new Array<Block>(numBlocks);
    for (let k = 0; k < numBlocks; k++) {
      const b: Block = { samples: [], chunks: [] };
      blockList[k] = b;
      ctx.blocks.set(runStart + k, b);
    }
    const baseBlock = runStart;
    const rowCount = rows.length;
    if (rowCount > 0) {
      let best = rows[0] as RawBlockRow;
      let bestRank = SOURCE_RANK[toSampleSource(best.source)];
      let bestState = toSampleState(best.state);
      let bestT = best.t;
      for (let i = 1; i < rowCount; i++) {
        const row = rows[i] as RawBlockRow;
        const source = toSampleSource(row.source);
        const state = toSampleState(row.state);
        const rank = SOURCE_RANK[source];
        const t = row.t;
        if (t === bestT) {
          if (rank < bestRank) {
            best = row;
            bestRank = rank;
            bestState = state;
          }
          continue;
        }
        const bIdx = Math.floor(bestT / BLOCK_S) - baseBlock;
        const curBlock = blockList[bIdx];
        if (curBlock !== undefined) {
          const hr = best.hr;
          curBlock.samples.push({
            t: bestT,
            hr: hr !== null && hr >= PLAUSIBLE_HR_MIN_BPM && hr <= PLAUSIBLE_HR_MAX_BPM ? hr : null,
            rr: parseRr(best.rr),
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
      const bIdx = Math.floor(bestT / BLOCK_S) - baseBlock;
      const curBlock = blockList[bIdx];
      if (curBlock !== undefined) {
        const hr = best.hr;
        curBlock.samples.push({
          t: bestT,
          hr: hr !== null && hr >= PLAUSIBLE_HR_MIN_BPM && hr <= PLAUSIBLE_HR_MAX_BPM ? hr : null,
          rr: parseRr(best.rr),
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
    runStart = -1;
  };
  for (let index = firstBlock; index <= lastBlock; index++) {
    if (ctx.blocks.has(index)) {
      await flushRun(index - 1);
    } else if (runStart < 0) {
      runStart = index;
    }
  }
  await flushRun(lastBlock);
}

async function readWindow(ctx: Context, from: number, to: number, collectChunks = true): Promise<Loaded> {
  const start = Math.max(from, ctx.first);
  const end = Math.min(to, ctx.last + 1);
  const samples: Sample[] = [];
  if (start >= end) return { samples, chunkIds: [] };
  const firstBlock = Math.floor(start / BLOCK_S);
  const lastBlock = Math.floor((end - 1) / BLOCK_S);
  await fetchBlocks(ctx, firstBlock, lastBlock);
  const chunkIds = collectChunks ? new Set<number>() : null;
  let lastChunk: number | null = null;
  for (let index = firstBlock; index <= lastBlock; index++) {
    const block = ctx.blocks.get(index);
    if (block === undefined || block.samples.length === 0) continue;
    const bs = block.samples;
    const bc = block.chunks;
    const firstS = bs[0] as Sample;
    const lastS = bs[bs.length - 1] as Sample;
    if (firstS.t >= start && lastS.t < end) {
      for (let i = 0; i < bs.length; i++) {
        samples.push(bs[i] as Sample);
        if (chunkIds !== null) {
          const chunk = bc[i];
          if (chunk !== null && chunk !== undefined && chunk !== lastChunk) {
            lastChunk = chunk;
            chunkIds.add(chunk);
          }
        }
      }
    } else {
      for (let i = 0; i < bs.length; i++) {
        const sample = bs[i] as Sample;
        if (sample.t < start || sample.t >= end) continue;
        samples.push(sample);
        if (chunkIds !== null) {
          const chunk = bc[i];
          if (chunk !== null && chunk !== undefined && chunk !== lastChunk) {
            lastChunk = chunk;
            chunkIds.add(chunk);
          }
        }
      }
    }
  }
  return { samples, chunkIds: chunkIds === null ? [] : [...chunkIds] };
}

function evictBefore(ctx: Context, unixS: number): void {
  const limit = Math.floor(unixS / BLOCK_S);
  for (const index of ctx.blocks.keys()) if (index < limit) ctx.blocks.delete(index);
}

function noonOffsetS(zones: TzTimeline, index: number): number {
  const noon = index * DAY_S + 12 * HOUR_S;
  return tzOffsetAt(zones, noon - tzOffsetAt(zones, noon));
}

type NightRole = SleepRole | null;

function nightRole(night: Night<SleepPeriod & { role?: SleepRole }>): NightRole {
  if (night.periods.some((p) => p.role === 'main')) return 'main';
  return night.periods.some((p) => p.role === 'nap') ? 'nap' : null;
}

export function pickMainNight<P extends SleepPeriod & { role?: SleepRole }>(nights: Night<P>[], index: number, zones: TzTimeline): Night<P> | null {
  let best: Night<P> | null = null;
  let bestPromoted = false;
  for (const night of nights) {
    const tz = nightOffsetS(zones, night.offset);
    if (localDayIndex(night.offset, tz) !== index) continue;
    const role = nightRole(night);
    if (role === 'nap') continue;
    const promoted = role === 'main';
    if (!promoted && timeOfDay(night.offset, tz) >= MAIN_NIGHT_LATEST_TOD_S) continue;
    if (bestPromoted && !promoted) continue;
    if (best === null || (promoted && !bestPromoted) || night.asleepS > best.asleepS) {
      best = night;
      bestPromoted = promoted;
    }
  }
  return best;
}

function withoutOffWristSleep(ctx: Context, samples: Sample[]): Sample[] {
  if (ctx.wear.length === 0) return samples;
  const lookup = phaseAt(ctx.wear);
  return samples.map((s) => (s.state === 'SLEEP' && lookup(s.t) === 'off' ? { ...s, state: null } : s));
}

function mergedPeriods(ctx: Context, samples: Sample[], from: number, to: number, before: Sample[] = []): MergedSleepPeriod[] {
  const guarded = withoutOffWristSleep(ctx, samples);
  const sleep = withStillLeadIn(withoutAwakeTails(sleepPeriods(guarded), guarded), guarded);
  const detected = withBedTime(sleep, before.length === 0 ? guarded : [...before, ...guarded]);
  return applySleepEdits(detected, editsTouching(ctx.edits, from, to), guarded);
}

function wornDerived(ctx: Context, start: number, end: number, samples: readonly Sample[]): Derived {
  const worn = wornSeconds(ctx.wear, start, end, readingGaps(samples, start, end));
  if (worn === null || end <= start) return missing('no-data', WEAR_ALGO);
  return { value: Math.max(0, worn.wornS - emptyWornSeconds(ctx.wear, samples)), reason: null, coverage: worn.knownS / (end - start), algo: WEAR_ALGO };
}

function nightsOf(periods: MergedSleepPeriod[]): Night<MergedSleepPeriod>[] {
  return groupNights(periods.filter((p) => p.source !== 'manual' || p.role === 'main'));
}

async function mainNightOf(ctx: Context, index: number): Promise<Night<MergedSleepPeriod> | null> {
  const cached = ctx.mains.get(index);
  if (cached !== undefined) return cached;
  const offsets = tzOffsetsBetween(ctx.zones, (index - 2) * DAY_S, (index + 2) * DAY_S);
  const from = Math.max(index * DAY_S - Math.max(...offsets) - SCAN_BEFORE_S, ctx.first);
  const to = Math.min(index * DAY_S - Math.min(...offsets) + SCAN_AFTER_S, ctx.last + 1);
  let found: Night<MergedSleepPeriod> | null = null;
  if (from < to) {
    const { samples } = await readWindow(ctx, from, to, false);
    found = pickMainNight(nightsOf(mergedPeriods(ctx, samples, from, to)), index, ctx.zones);
  }
  ctx.mains.set(index, found);
  return found;
}

async function ownBoundary(ctx: Context, index: number): Promise<number> {
  const main = await mainNightOf(ctx, index);
  return main === null ? localDayStart(ctx.zones, index) : main.onset;
}

/** After a jump back over the date line a night can end on the date before the last one, so near a change no day may start before the two before it. */
async function boundary(ctx: Context, index: number): Promise<number> {
  const start = await ownBoundary(ctx, index);
  if (tzOffsetsBetween(ctx.zones, (index - 4) * DAY_S, (index + 3) * DAY_S).length === 1) return start;
  return Math.max(start, await ownBoundary(ctx, index - 1), await ownBoundary(ctx, index - 2));
}

async function dayWindow(ctx: Context, index: number): Promise<{ start: number; end: number }> {
  const start = await boundary(ctx, index);
  const end = Math.min(await boundary(ctx, index + 1), ctx.last + 1);
  return { start, end };
}

function clockOffsetFlagged(ctx: Context, chunkIds: number[]): boolean {
  if (ctx.skewedChunks.size === 0 || chunkIds.length === 0) return false;
  for (let i = 0; i < chunkIds.length; i++) {
    if (ctx.skewedChunks.has(chunkIds[i] as number)) return true;
  }
  return false;
}

interface ComputedDay {
  record: DayRecord;
  stages: StageEpochRow[];
}

function nightStages(
  samples: Sample[],
  main: Night<MergedSleepPeriod> | null,
  slots: Slots,
  versions: ActiveVersions,
  shadow: ShadowSink | null,
): { summary: SleepStagesSummary; epochs: StageEpochRow[] } {
  if (main === null) return { summary: { algo: versions.stages.algo, reason: 'no-sleep', coverage: null, totals: null }, epochs: [] };
  const outcome = runSlot(slots.stages, versions.stages, { samples, spans: main.periods }, 'stages', shadow);
  const { algo } = versions.stages;
  if (!outcome.ok) return { summary: { algo, reason: outcome.reason, coverage: null, totals: null }, epochs: [] };
  return {
    summary: { algo, reason: null, coverage: outcome.coverage, totals: outcome.value.totals },
    epochs: outcome.value.epochs,
  };
}

async function computeDay(
  ctx: Context,
  index: number,
  start: number,
  end: number,
  history: readonly DayRecord[],
  slots: Slots,
  versions: ActiveVersions,
  shadow: ShadowSink | null,
): Promise<ComputedDay | null> {
  const { zones } = ctx;
  const { samples, chunkIds } = await readWindow(ctx, start, end);
  if (samples.length === 0) return null;

  const key = formatDayIndex(index);
  const scanned = await mainNightOf(ctx, index);
  const { samples: before } = await readWindow(ctx, start - BED_LEAD_IN_MAX_S, start, false);
  const periods = mergedPeriods(ctx, samples, start, end, before).filter((p) => p.onset >= start && p.onset < end);
  const main = scanned === null ? null : pickMainNight(nightsOf(periods), index, zones);
  const tz = main === null ? noonOffsetS(zones, index) : nightOffsetS(zones, main.offset);
  const periodRecords: SleepPeriodRecord[] = periods.map((p) => ({
    onset: p.onset,
    offset: p.offset,
    asleepS: p.asleepS,
    inBedS: p.inBedS,
    nap: main === null || !main.periods.includes(p),
    source: p.source,
    editId: p.editId,
    ...(p.bedOnset === undefined || p.bedOffset === undefined ? {} : { bedOnset: p.bedOnset, bedOffset: p.bedOffset }),
    ...(p.sleepOnset === undefined ? {} : { sleepOnset: p.sleepOnset }),
  }));
  const stages = nightStages(samples, main, slots, versions, shadow);

  const d: DayInputs = {
    key,
    start,
    end,
    tz,
    zones,
    year: Number(key.slice(0, 4)),
    running: end > ctx.last,
    samples,
    main,
    measured: main === null ? null : measuredNight(main),
    periods: periodRecords,
    stageEpochs: stages.epochs,
    wear: ctx.wear,
    activities: ctx.activities.filter((a) => a.end + STRESS_POST_WORKOUT_S >= start && a.start < end),
    history,
    existing: ctx.manualDays.has(key) ? await ctx.store.getDay(ctx.deviceId, key) : null,
    profile: ctx.profile,
    calibration: ctx.calibration,
    slots,
    versions,
    shadow,
  };
  const night = nightValues(d);
  const skin = skinValues(d);
  const scores = sleepScores(d);
  const readinessPart = readinessValues(d, night.part, scores.score);
  const recovery = recoveryValues(d, night.part, skin);
  const { workouts, activeMinutes, stress, ...effort } = effortValues(d, night.restingHrTonight);
  const summary = daySummary(d);

  const flags: string[] = [];
  if (clockOffsetFlagged(ctx, chunkIds)) flags.push('clock-offset');
  if (samples.length < PARTIAL_DAY_SAMPLES) flags.push('partial-day');

  const record: DayRecord = {
    deviceId: ctx.deviceId,
    day: key,
    start,
    end,
    tzOffsetS: tz,
    flags,
    sleep: {
      periods: periodRecords,
      asleepS: main === null ? null : main.asleepS,
      inBedS: main === null ? null : main.inBedS,
      ...scores,
      stages: stages.summary,
    },
    ...night.part,
    ...skin,
    ...readinessPart,
    ...recovery,
    ...effort,
    ...summary,
    workouts,
    activeMinutes,
    stress,
    worn: wornDerived(ctx, start, end, samples),
  };
  return { record, stages: stages.epochs };
}

async function loggedActivities(store: Store, deviceId: number): Promise<Interval[]> {
  const activities = (await bindActivityStore(store.driver).list(deviceId)).filter((a) => a.deletedAt === null);
  const sessions = await finishedSessionSpans(store.driver);
  return [...activities, ...sessions].filter((a) => spanProblem(a.start, a.end) === null).map((a) => ({ start: a.start, end: a.end }));
}

async function firstAffectedDay(ctx: Context, from: number): Promise<number | null> {
  const lastIndex = localDayIndex(ctx.last, Math.max(...tzOffsetsBetween(ctx.zones, ctx.last - DAY_S, ctx.last + DAY_S))) + 1;
  const firstIndex = localDayIndex(from, Math.min(...tzOffsetsBetween(ctx.zones, from - DAY_S, from + DAY_S))) - 1;
  for (let index = firstIndex; index <= lastIndex; index++) {
    const { start, end } = await dayWindow(ctx, index);
    if (start > ctx.last) return null;
    if (end > start && end > from) return index;
  }
  return null;
}

/** A stored day whose readings all went to other days would count them twice. Days without readings, and what the wearer added by hand, are kept. */
async function removeReplacedDays(ctx: Context, computed: readonly ShadowDay[], fromDay: string, toDay: string): Promise<void> {
  const { store, deviceId } = ctx;
  const written = new Set(computed.map((d) => d.day));
  const placedEdits = new Set(computed.flatMap((d) => d.record.sleep.periods.map((p) => p.editId)));
  const unplaced = new Set(ctx.edits.filter((e) => !e.removed && !placedEdits.has(e.id)).map((e) => e.id));
  const replaced: string[] = [];
  const keys = await store.driver.all<{ day: string }>('SELECT day FROM daily_metrics WHERE device_id = ? AND day >= ? AND day <= ?', [deviceId, fromDay, toDay]);
  for (const { day: key } of keys) {
    const day = written.has(key) || ctx.manualDays.has(key) ? null : await store.getDay(deviceId, key);
    if (day === null || day.start > ctx.last) continue;
    if (day.sleep.periods.some((p) => p.editId !== null && unplaced.has(p.editId))) continue;
    const rows = await store.driver.all('SELECT 1 FROM samples_1hz WHERE device_id = ? AND t >= ? AND t < ? LIMIT 1', [deviceId, day.start, day.end]);
    if (rows.length > 0) replaced.push(day.day);
  }
  if (replaced.length === 0) return;
  await store.driver.transaction(async (tx) => {
    for (const day of replaced) await deleteDayInTx(tx, deviceId, day);
  });
}

type DayMode = 'store' | 'shadow';

async function runDays(
  store: Store,
  opts: ShadowOptions,
  mode: DayMode,
  onProgress?: (done: number, total: number) => void,
): Promise<ShadowDay[]> {
  const { deviceId } = opts;
  const range = await store.sampleBounds(deviceId);
  if (range === null) return [];
  const edits = await store.listSleepEdits(deviceId);
  const newest = edits.reduce((latest, e) => Math.max(latest, e.offset - 1), range.last);
  const last = Math.min(newest, (opts.nowS === undefined ? null : latestBelievableS(opts.nowS)) ?? newest);
  if (range.first > last) return [];
  const skewedRows = await store.driver.all<{ id: number }>(
    'SELECT id FROM raw_chunks WHERE device_id = ? AND ABS(clock_offset_s) > ?',
    [deviceId, CLOCK_OFFSET_LIMIT_S],
  );
  const manualRows = await store.driver.all<{ day: string }>(
    "SELECT DISTINCT day FROM workouts WHERE device_id = ? AND source = 'manual'",
    [deviceId],
  );
  const ctx: Context = {
    store,
    deviceId,
    profile: opts.profile,
    zones: (await loadTzTimeline(store, deviceId)) ?? [{ from: 0, offsetS: opts.tzOffsetS }],
    calibration: opts.calibration ?? DEFAULT_CALIBRATION,
    first: range.first,
    last,
    edits,
    mains: new Map(),
    blocks: new Map(),
    wear: await loadWearChanges(store, deviceId),
    activities: await loggedActivities(store, deviceId),
    skewedChunks: new Set(skewedRows.map((r) => r.id)),
    manualDays: new Set(manualRows.map((r) => r.day)),
  };
  const slots = opts.slots ?? SLOTS;
  const versions = activeVersions(slots, opts.choices ?? (await loadAlgoChoices(store, slots)));
  if (ctx.profile.observedMaxHr === undefined && (mode === 'shadow' || versions.maxHr.algo !== slots.maxHr.current.algo)) {
    ctx.profile = { ...ctx.profile, observedMaxHr: (await observedMaxHr(store, deviceId, ageAt(ctx.profile, last)))?.bpm ?? null };
  }
  const active = activeAlgos(versions);
  const to = Math.min(opts.to, last + 1);
  let from = Math.max(opts.from, range.first);
  if (from >= to) return [];

  for (;;) {
    const affected = await firstAffectedDay(ctx, from);
    if (affected === null) return [];
    const before = await store.listDays(deviceId, EARLIEST_DAY, formatDayIndex(affected - 1));
    const affectedStart = await boundary(ctx, affected);
    const reaching = before.filter((d) => d.end > affectedStart);
    const firstIndex = reaching.reduce((first, d) => Math.min(first, dayNumber(d.day)), affected);
    const history = before.filter((d) => dayNumber(d.day) < firstIndex).map(plausibleDay);
    if (history.length === 0 && from > range.first) {
      from = range.first;
      continue;
    }

    const total = Math.max(1, localDayIndex(to - 1, tzOffsetAt(ctx.zones, to - 1)) - firstIndex + 1);
    const out: ShadowDay[] = [];
    const pendingWrites: { record: DayRecord; start: number; end: number; stages: StageEpochRow[] }[] = [];
    const flushWrites = async (): Promise<void> => {
      if (pendingWrites.length === 0) return;
      const batch = pendingWrites.splice(0, pendingWrites.length);
      await store.driver.transaction(async (tx) => {
        for (let i = 0; i < batch.length; i++) {
          const item = batch[i] as { record: DayRecord; start: number; end: number; stages: StageEpochRow[] };
          await writeDayInTx(tx, item.record);
          await writeSleepStagesInTx(tx, deviceId, item.start, item.end, item.stages);
        }
      });
    };
    let index = firstIndex;
    for (; ; index++) {
      const { start, end } = await dayWindow(ctx, index);
      if (start >= to || start > last) break;
      onProgress?.(Math.min(index - firstIndex, total), total);
      if (end <= start) continue;
      const collector = mode === 'shadow' ? shadowCollector(opts.metric ?? null) : null;
      const computed = await computeDay(ctx, index, start, end, history, slots, versions, collector?.sink ?? null);
      if (computed === null) continue;
      const { record } = computed;
      if (mode === 'store') {
        pendingWrites.push({ record, start, end, stages: computed.stages });
        if (pendingWrites.length >= WRITE_BATCH_DAYS) await flushWrites();
      }
      history.push(plausibleDay(record));
      evictBefore(ctx, Math.min(end, localDayStart(ctx.zones, index + 2) - SCAN_BEFORE_S));
      out.push({ day: record.day, start, end, record, active, values: collector?.values() ?? {} });
    }
    await flushWrites();
    if (mode === 'store') await removeReplacedDays(ctx, out, formatDayIndex(firstIndex), to > last ? LATEST_DAY : formatDayIndex(index - 1));
    onProgress?.(total, total);
    return out;
  }
}

export async function recomputeDays(store: Store, opts: RecomputeOptions, onProgress?: (done: number, total: number) => void): Promise<DayRecord[]> {
  return (await runDays(store, opts, 'store', onProgress)).map((d) => d.record);
}

export async function shadowDays(
  store: Store,
  opts: ShadowOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<ShadowDay[]> {
  return runDays(store, opts, 'shadow', onProgress);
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
