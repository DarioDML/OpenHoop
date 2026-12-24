import type { ActiveMinutes, HrrEvent, HrvTrendStatus, LoadTrendState, OffNightCheck, OffNightLevel, OffNightSignal, SleepStage, SleepStateRun, StageTotals, StressDay, WorkoutKind, WorkoutTrigger } from '@openhoop/analytics';
import type { SignalRows } from '../signals';
import type { EncodedChunk } from './chunkCodec';

export type SqlValue = string | number | null | Uint8Array;

export interface SqlRunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface TransactionOptions {
  /** False skips the foreign key checks: only for work that has itself removed every link to the rows it deletes. */
  foreignKeys?: boolean;
}

export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<SqlRunResult>;
  all<T extends Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /**
   * Top-level calls are serialised: each waits for any open transaction and for earlier calls.
   * Inside `fn` every statement must go through `tx`; calling the top-level driver there deadlocks.
   * `tx.transaction(inner)` joins the open transaction, and `tx.close()` throws.
   */
  transaction<T>(fn: (tx: SqlDriver) => Promise<T>, options?: TransactionOptions): Promise<T>;
  close(): Promise<void>;
}

export type BandModel = '5.0' | 'MG';
export type SampleSource = 'history' | 'live' | 'hrm';

export interface DeviceRow {
  id: number;
  bleId: string;
  name: string | null;
  model: BandModel | null;
  firmware: string | null;
  serial: string | null;
  ownerSince: number | null;
  configSnapshot: string | null;
}

export interface SampleRow {
  deviceId: number;
  t: number;
  source: SampleSource;
  hr: number | null;
  rr: number[];
  steps: number | null;
  skinTempC: number | null;
  spo2Raw: number | null;
  state: 'WAKE' | 'STILL' | 'SLEEP' | 'UP' | null;
  motionG: number | null;
  /** The band's second temperature sensor, in steps of 0.1 °C. */
  auxTempC?: number | null;
  /** How clear the heart-rate signal was, 1 to 255. Inferred from one band, not documented, see docs/provenance.md. */
  hrQuality?: number | null;
  chunkId: number | null;
}

export interface MotionBucket {
  t: number;
  g: number;
}

export interface HrSignalBucket {
  t: number;
  /** Seconds with a heart rate and a signal number. */
  knownS: number;
  /** Those of them with a clear signal. */
  clearS: number;
}

export interface HeartRateBucket {
  t: number;
  hr: number;
}

export interface ChunkInput {
  deviceId: number;
  endToken: Uint8Array | null;
  frames: readonly Uint8Array[];
  encoded?: EncodedChunk;
  clockOffsetS: number | null;
  /** How far off the band clock was after it restarted, when frames in this chunk were stored under a corrected time. */
  restartOffsetS?: number | null;
  receivedAt: number;
}

export interface ChunkMeta {
  deviceId: number;
  clockOffsetS: number | null;
  restartOffsetS: number | null;
  receivedAt: number;
}

export interface EventRow {
  deviceId: number;
  t: number;
  event: number;
  name: string;
  payloadHex: string;
}

export type PackEventRow = EventRow;

export interface ConsoleRow {
  deviceId: number;
  t: number;
  sequence: number;
  text: string;
}

export interface SyncStateRow {
  deviceId: number;
  lastEndToken: Uint8Array | null;
  lastSyncAt: number | null;
  newestSampleT: number | null;
  readPage: number | null;
  writePage: number | null;
  trimPage: number | null;
  totalPages: number | null;
}

export interface Derived {
  value: number | null;
  reason: string | null;
  coverage: number | null;
  algo: string;
}

export type SleepSource = 'detected' | 'edited' | 'manual';
export type SleepRole = 'main' | 'nap';

export interface SleepPeriodRecord {
  onset: number;
  offset: number;
  asleepS: number;
  inBedS: number;
  nap: boolean;
  source: SleepSource;
  editId: number | null;
  bedOnset?: number;
  bedOffset?: number;
  sleepOnset?: number;
}

export interface SleepEdit {
  id: number;
  targetOnset: number | null;
  targetOffset: number | null;
  onset: number;
  offset: number;
  removed: boolean;
  role?: SleepRole;
}

export interface SleepEditRow extends SleepEdit {
  deviceId: number;
  createdAt: number;
}

export type SleepEditInput = Omit<SleepEditRow, 'id'> & { id: number | null };

export interface WorkoutRecord {
  start: number;
  end: number;
  zoneSeconds: number[];
  avgHr: number;
  maxHr: number;
  source: 'auto' | 'manual';
  label: string | null;
  trigger?: WorkoutTrigger;
  possible?: boolean;
  kind?: WorkoutKind;
}

export interface LoadTrendRecord {
  algo: string;
  reason: string | null;
  fatigue: number | null;
  fitness: number | null;
  state: LoadTrendState | null;
}

export interface HrRecoveryRecord {
  algo: string;
  events: HrrEvent[];
}

export interface CadenceRecord {
  algo: string;
  briskMin: number;
  vigorousMin: number;
  measuredMin: number;
}

export interface MovingRecord {
  algo: string;
  minutes: number;
  measuredMin: number;
}

export interface StageEpochRow {
  t: number;
  stage: SleepStage;
}

export interface SleepStagesSummary {
  algo: string;
  reason: string | null;
  coverage: number | null;
  totals: StageTotals | null;
}

export interface HourSteps {
  t: number;
  steps: number;
}

export interface OffNightRecord {
  algo: string;
  reason: string | null;
  flagged: boolean;
  level: OffNightLevel;
  run: number;
  signals: { signal: OffNightSignal; z: number }[];
  checks: OffNightCheck[];
}

export interface HrvTrendRecord {
  algo: string;
  reason: string | null;
  meanLn: number | null;
  low: number | null;
  high: number | null;
  status: HrvTrendStatus | null;
  nights: number;
  referenceNights: number;
}

export interface DayRecord {
  deviceId: number;
  day: string;
  start: number;
  end: number;
  tzOffsetS: number;
  flags: string[];
  sleep: {
    periods: SleepPeriodRecord[];
    asidePeriods?: SleepPeriodRecord[];
    asleepS: number | null;
    inBedS: number | null;
    need: Derived;
    debt: Derived;
    consistency: Derived;
    score: Derived;
    stages?: SleepStagesSummary;
    stateRuns?: SleepStateRun[];
    regularity?: Derived;
    bank?: Derived;
    hrDip?: Derived;
  };
  hrv: Derived;
  hrvBeatsRejected?: Derived;
  restingHr: Derived;
  respiratoryRate: Derived;
  /** Share of the night's minutes in which breathing stood out clearly, 0 to 1. */
  respiratoryClearShare?: Derived;
  spo2: Derived;
  skinTempC: Derived;
  skinTempDeviationC: Derived;
  /** Night mean of the band's second temperature sensor. Input for the corrected change, not a reading of its own. */
  skinTempAuxC?: number | null;
  readiness: Derived;
  readinessCalibrating: boolean;
  readinessContributions: { hrv: number; sleep: number; rhr: number } | null;
  offNight?: OffNightRecord;
  hrvTrend?: HrvTrendRecord;
  load: Derived;
  loadSoFar?: number | null;
  loadValidMinutes?: number;
  zoneSeconds: number[];
  steps: number | null;
  stepsByHour?: HourSteps[] | null;
  heartRate: { min: number | null; avg: number | null; max: number | null; awakeAvg?: number | null };
  workouts: WorkoutRecord[];
  asideWorkouts?: WorkoutRecord[];
  loadDose?: Derived;
  loadMaxHr?: Derived;
  loadTrend?: LoadTrendRecord;
  hrRecovery?: HrRecoveryRecord;
  cadence?: CadenceRecord | null;
  moving?: MovingRecord | null;
  activeMinutes?: ActiveMinutes | null;
  stress?: StressDay | null;
  worn?: Derived;
}

export type ExportTable =
  | 'devices'
  | 'samples_1hz'
  | 'daily_metrics'
  | 'sleeps'
  | 'sleep_edits'
  | 'sleep_stages'
  | 'workouts'
  | 'activities'
  | 'events'
  | 'battery_pack_events'
  | 'console_log'
  | 'raw_chunks'
  | 'body_measurements'
  | 'lab_results'
  | 'coach_conversations'
  | 'coach_messages'
  | 'coach_memory'
  | 'cycle_periods'
  | 'symptom_logs'
  | 'pregnancy'
  | 'strength_exercises'
  | 'strength_templates'
  | 'strength_template_items'
  | 'strength_sessions'
  | 'strength_session_exercises'
  | 'strength_sets'
  | 'journal_notes'
  | 'vendor_cycles'
  | 'vendor_sleeps'
  | 'vendor_workouts'
  | 'vendor_journal'
  | 'route_points'
  | 'ecg_recordings'
  | 'cuff_readings';

export interface HistoryExtras {
  events: EventRow[];
  packEvents?: PackEventRow[];
  console: ConsoleRow[];
  signals?: SignalRows;
  syncState: SyncStateRow;
}

export interface Store {
  driver: SqlDriver;
  upsertDevice(device: Omit<DeviceRow, 'id'>): Promise<DeviceRow>;
  getDevice(id: number): Promise<DeviceRow | null>;
  listDevices(): Promise<DeviceRow[]>;
  commitChunk(chunk: ChunkInput, samples: SampleRow[], extras: HistoryExtras & { unknownFrames: number }): Promise<number>;
  /** Stores history rows that have no raw chunk behind them, such as history the simulated band hands over directly. */
  commitHistory(samples: SampleRow[], extras: HistoryExtras): Promise<void>;
  insertPackEvents(rows: PackEventRow[], chunkId: number | null): Promise<number>;
  eventsOf(deviceId: number, events: readonly number[]): Promise<EventRow[]>;
  latestEventsOf(deviceId: number, events: readonly number[], limit: number): Promise<EventRow[]>;
  listPackEvents(deviceId: number, limit: number): Promise<PackEventRow[]>;
  readChunkFrames(chunkId: number): Promise<Uint8Array[]>;
  getChunkMeta(chunkId: number): Promise<ChunkMeta | null>;
  skewedChunkIds(deviceId: number, firstId: number, lastId: number, limitS: number): Promise<number[]>;
  listChunkIds(deviceId: number): Promise<number[]>;
  insertSamples(samples: SampleRow[]): Promise<number>;
  samplesBetween(deviceId: number, from: number, to: number): Promise<SampleRow[]>;
  heartRateBuckets(deviceId: number, from: number, to: number, bucketS: number): Promise<HeartRateBucket[]>;
  /** Mean movement of the history samples per bucket, counted from `from`. */
  motionBuckets(deviceId: number, from: number, to: number, bucketS: number): Promise<MotionBucket[]>;
  /** How many history seconds with a heart rate had a clear signal, per bucket counted from `from`. */
  hrSignalBuckets(deviceId: number, from: number, to: number, bucketS: number): Promise<HrSignalBucket[]>;
  sampleRange(deviceId: number): Promise<{ first: number; last: number; count: number } | null>;
  /** First and last sample time from the index, without counting every row as sampleRange does. */
  sampleBounds(deviceId: number): Promise<{ first: number; last: number } | null>;
  deleteSamples(deviceId: number, source?: SampleSource): Promise<void>;
  getSyncState(deviceId: number): Promise<SyncStateRow | null>;
  setSyncState(state: SyncStateRow): Promise<void>;
  replaceDay(day: DayRecord): Promise<void>;
  getDay(deviceId: number, day: string): Promise<DayRecord | null>;
  listDays(deviceId: number, fromDay: string, toDay: string): Promise<DayRecord[]>;
  getSetting(key: string): Promise<string | null>;
  getSettings(keys: readonly string[]): Promise<Record<string, string | null>>;
  setSetting(key: string, value: string): Promise<void>;
  clearDerived(deviceId: number): Promise<void>;
  replaceSleepStages(deviceId: number, from: number, to: number, epochs: readonly StageEpochRow[]): Promise<void>;
  sleepStagesBetween(deviceId: number, from: number, to: number): Promise<StageEpochRow[]>;
  listSleepEdits(deviceId: number): Promise<SleepEditRow[]>;
  saveSleepEdit(edit: SleepEditInput): Promise<number>;
  deleteSleepEdit(deviceId: number, id: number): Promise<boolean>;
  deleteBefore(
    deviceId: number,
    t: number,
    newestInChunk: (frames: Uint8Array[], restartOffsetS: number | null) => number | null,
  ): Promise<DeleteBeforeResult>;
  deleteRecordings(deviceId: number): Promise<number>;
}

export interface DeleteBeforeResult {
  samples: number;
  events: number;
  console: number;
  chunks: number;
}
