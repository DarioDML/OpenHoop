import { BED_LEAD_IN_MAX_S, STRESS_POST_WORKOUT_S } from '@openhoop/analytics';
import type { Interval, Sample } from '@openhoop/analytics';
import { missing } from '../day/derive';
import { explainEffort } from '../day/effort';
import type { DayInputs, ShadowSink } from '../day/inputs';
import { nightValues } from '../day/night';
import { explainReadiness } from '../day/readiness';
import { explainRecovery } from '../day/recovery';
import { runSlot } from '../day/shadow';
import { skinValues } from '../day/skin';
import { explainSleep } from '../day/sleepScores';
import { daySummary } from '../day/summary';
import { measuredNight } from '../sleepEdits';
import type { MergedSleepPeriod } from '../sleepEdits';
import type { DayRecord, Derived, SleepPeriodRecord, SleepStagesSummary, StageEpochRow } from '../store/types';
import { nightOffsetS, tzOffsetAt } from '../tzTimeline';
import type { TzTimeline } from '../tzTimeline';
import type { Span } from './blocks';
import type { DayBreakdown } from './breakdown';
import { DAY_S, formatDayIndex } from './calendar';
import type { EngineContext, MainNight } from './context';
import { dayStart, mainNightOf, mergedPeriods, nightsOf, pickMainNight } from './nights';
import { emptyWornSeconds, readingGaps, wornSeconds } from './wear';

const WEAR_ALGO = 'wear.time@1';
const PARTIAL_DAY_SAMPLES = 20 * 3_600;

export interface DayWindow {
  index: number;
  key: string;
  start: number;
  end: number;
}

export interface ComputedDay {
  record: DayRecord;
  stages: StageEpochRow[];
  breakdown: DayBreakdown;
}

function noonOffsetS(zones: TzTimeline, index: number): number {
  const noon = index * DAY_S + DAY_S / 2;
  return tzOffsetAt(zones, noon - tzOffsetAt(zones, noon));
}

/** A day runs from falling asleep to falling asleep the next night, or from midnight where a night is missing. */
export function dayWindow(ctx: EngineContext, index: number): DayWindow {
  return { index, key: formatDayIndex(index), start: dayStart(ctx, index), end: Math.min(dayStart(ctx, index + 1), ctx.last + 1) };
}

/** The readings `computeDay` uses for a day: its own window and the hour before it, for the time in bed. */
export function daySpan({ start, end }: DayWindow): Span {
  return { from: start - BED_LEAD_IN_MAX_S, to: end };
}

function wornDerived(ctx: EngineContext, start: number, end: number, samples: readonly Sample[], gaps: readonly Interval[]): Derived {
  const worn = wornSeconds(ctx.wear, start, end, gaps);
  if (worn === null || end <= start) return missing('no-data', WEAR_ALGO);
  return { value: Math.max(0, worn.wornS - emptyWornSeconds(ctx.wear, samples)), reason: null, coverage: worn.knownS / (end - start), algo: WEAR_ALGO };
}

function periodRecord(p: MergedSleepPeriod, main: MainNight | null): SleepPeriodRecord {
  return {
    onset: p.onset,
    offset: p.offset,
    asleepS: p.asleepS,
    inBedS: p.inBedS,
    nap: main === null || !main.periods.includes(p),
    source: p.source,
    editId: p.editId,
    ...(p.bedOnset === undefined || p.bedOffset === undefined ? {} : { bedOnset: p.bedOnset, bedOffset: p.bedOffset }),
    ...(p.sleepOnset === undefined ? {} : { sleepOnset: p.sleepOnset }),
  };
}

function nightStages(ctx: EngineContext, samples: Sample[], main: MainNight | null, shadow: ShadowSink | null): { summary: SleepStagesSummary; epochs: StageEpochRow[] } {
  const { algo } = ctx.versions.stages;
  if (main === null) return { summary: { algo, reason: 'no-sleep', coverage: null, totals: null }, epochs: [] };
  const outcome = runSlot(ctx.slots.stages, ctx.versions.stages, { samples, spans: main.periods }, 'stages', shadow);
  if (!outcome.ok) return { summary: { algo, reason: outcome.reason, coverage: null, totals: null }, epochs: [] };
  return {
    summary: { algo, reason: null, coverage: outcome.coverage, totals: outcome.value.totals },
    epochs: outcome.value.epochs,
  };
}

export interface DayExtras {
  /** The stored day, for the workouts typed into it. */
  existing: DayRecord | null;
  shadow: ShadowSink | null;
}

const NO_EXTRAS: DayExtras = { existing: null, shadow: null };

/**
 * One day from readings and the days before it. `history` holds the earlier days in date order and is not changed.
 * Null when the window has no readings.
 */
export function computeDay(ctx: EngineContext, window: DayWindow, history: readonly DayRecord[], { existing, shadow }: DayExtras = NO_EXTRAS): ComputedDay | null {
  const { zones } = ctx;
  const { index, key, start, end } = window;
  const { samples, chunkIds } = ctx.blocks.read({ from: start, to: end });
  if (samples.length === 0) return null;

  const scanned = mainNightOf(ctx, index);
  const { samples: before } = ctx.blocks.read({ from: start - BED_LEAD_IN_MAX_S, to: start }, false);
  const periods = mergedPeriods(ctx, samples, { from: start, to: end }, before).filter((p) => p.onset >= start && p.onset < end);
  const main = scanned === null ? null : pickMainNight(nightsOf(periods), index, zones);
  const tz = main === null ? noonOffsetS(zones, index) : nightOffsetS(zones, main.offset);
  const periodRecords = periods.map((p) => periodRecord(p, main));
  const stages = nightStages(ctx, samples, main, shadow);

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
    existing,
    profile: ctx.profile,
    calibration: ctx.calibration,
    slots: ctx.slots,
    versions: ctx.versions,
    shadow,
  };
  const night = nightValues(d);
  const skin = skinValues(d);
  const sleep = explainSleep(d);
  const readiness = explainReadiness(d, night.part, sleep.part.score);
  const recovery = explainRecovery(d, night.part, skin);
  const effort = explainEffort(d, night.restingHrTonight);
  const { workouts, activeMinutes, stress, ...effortPart } = effort.part;
  const summary = daySummary(d);

  const gaps = readingGaps(samples, start, end);

  const flags: string[] = [];
  if (chunkIds.some((id) => ctx.skewedChunks.has(id))) flags.push('clock-offset');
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
      ...sleep.part,
      stages: stages.summary,
    },
    ...night.part,
    ...skin,
    ...readiness.part,
    ...recovery.part,
    ...effortPart,
    ...summary,
    workouts,
    activeMinutes,
    stress,
    worn: wornDerived(ctx, start, end, samples, gaps),
  };
  const breakdown: DayBreakdown = {
    gaps,
    sleep: sleep.breakdown,
    hrv: { value: night.part.hrv, night: night.hrv, trend: recovery.trend },
    readiness: readiness.breakdown,
    load: effort.breakdown,
  };
  return { record, stages: stages.epochs, breakdown };
}
