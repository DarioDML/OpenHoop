import { lookBackInput } from './lookBack/loader';
import { planAlertsWithYearStory } from './lookBack/notice';
import {
  ActivityInputError,
  RouteInputError,
  Session,
  bindActivityStore,
  bindStore,
  checkActivityInput,
  computeActivityMetrics,
  mergeActivities as mergeStoredActivities,
  sleepSpans,
  unmergeActivity,
  addStrengthSessionExercise,
  deleteCustomExercise,
  deleteStrengthSession,
  deleteStrengthTemplate,
  emptyStrengthData,
  finishStrengthSession,
  setSessionRpe,
  insertCustomExercise,
  listStrengthData,
  removeStrengthSessionExercise,
  saveStrengthTemplate,
  startStrengthSession,
  deleteDataBefore,
  exportJsonParts,
  chargeStartsSince,
  storageStats as readStorageStats,
  startRawPrune,
  wipeAllData,
  type StorageStats,
  deleteCuffReading,
  insertCuffReading,
  listCuffReadings,
  setEcgSymptoms,
  type CuffReading,
  type CuffReadingInput,
  type EcgSymptom,
  consoleLinesCsv,
  exportRowEstimate,
  latestConsoleLines,
  recentBandEvents,
  syncDiagnostics as readSyncDiagnostics,
  takeSkippedNews,
  type SyncDiagnostics,
  latestWearDetection,
  type WearDetection,
  exportCsvParts,
  importBodyMeasurements,
  emptyVendorData,
  insertBodyMeasurement,
  insertJournalNote,
  insertLabResult,
  listBodyMeasurements,
  listJournalNotes,
  listLabResults,
  listRoute,
  listRoutes,
  lastVendorImportS,
  listVendorData,
  clearPregnancy,
  deleteAllCycleData,
  emptyCycleData,
  insertPeriod,
  importSamples,
  loadCycleData,
  lockAfterSync,
  needsLockProbe,
  parseSampleCsv,
  phoneBuzzMessages,
  probeLock,
  readDeviceInformation,
  latestBandStatus,
  latestBatteryPack,
  readKeys,
  buzz,
  stopBuzz,
  setHeartRateProfile,
  writeConfigValue,
  syncBandClock,
  clockTrusted,
  ClockSyncError,
  readAdvertisingName,
  renameBand,
  RenameError,
  enterHighFreqSync,
  exitHighFreqSync,
  CommandFailedError,
  configWriteCommand,
  ConfigWriteError,
  TEST_BUZZ_LOOPS,
  FIND_BAND_LOOPS,
  WARN_BUZZ_LOOPS,
  type KeyKind,
  AlarmError,
  armAlarm,
  cancelAlarm,
  recentAlarmEvents,
  ringAlarm,
  ringAlarmUntilDone,
  EcgError,
  deleteEcgRecording,
  ecgSamples,
  insertEcgRecording,
  listEcgRecordings,
  recordEcg,
  readNightNow,
  type RecentWake,
  stopEcg,
  type EcgSummary,
  fillSampleColumns,
  sampleFillPending,
  earliestNewHistory,
  forgetHistoryProof,
  isBelievable,
  rebuildStaleSamples,
  rememberClockRestart,
  repairFutureDates,
  noteTzOffset,
  clearOwedRecompute,
  loadOwedRecompute,
  markRecomputeOwed,
  recomputeStaleDays,
  recomputeDays,
  recordHeartRate,
  setPregnancy,
  saveRoute,
  syncHistory,
  validateSleepEdit,
  EDITED_SLEEP_MAX_S,
  MANUAL_NAP_MAX_S,
  updateBodyMeasurement,
  updateLabResult,
  type ActivityInput,
  type ActivityMetricsRecord,
  type ActivityRow,
  type ActivityStore,
  upsertVendorData,
  clearVendorData,
  updatePeriod,
  upsertSymptom,
  updateJournalNote,
  type BandModel,
  type BandStatus,
  type SampleRow,
  type StageEpochRow,
  type BatteryPackState,
  type HeldChunk,
  type BodyImportResult,
  type BodyMeasurement,
  type BodyMeasurementInput,
  type JournalNote,
  type JournalNoteInput,
  type CycleData,
  type CustomExerciseInput,
  type PlannedExercise,
  type StrengthData,
  type StrengthSetInput,
  type StrengthTemplateInput,
  type DayRecord,
  type DeviceRow,
  type ImportedBodyMeasurement,
  type LabResult,
  type LabResultInput,
  type PeriodInput,
  type RoutePoint,
  type SleepEditRow,
  type VendorData,
  type SymptomInput,
  type SyncProgress,
  type SyncStop,
  type Transport,
  buildDonation as buildDonationParts,
  donationCode,
  listDonationDays as listStoredDonationDays,
  type DonationDay,
  type DonationProgress,
} from '@openhoop/core';
import { RawStreamError, afterSignals, computeEcgMovement, computeSessionMotion, insertSignals, listSetMotion, liveRepCount, reanalyseStaleMotion, selectWrist, setStrengthSetPhase, updateStrengthSet } from '@openhoop/core';
import type { SetPatch, UpNext } from '@openhoop/core';
import { removeRow, restoreRow, type RemovedRow, type UndoableTable } from '@openhoop/core';
import { AUTO_SETS_KEY, HIGH_RATE_MOTION_KEY, detectSetsFor, logSetFor, saveAutoSets, type AutoSetsContext } from './autoSetsFlow';
import { trackHeartRateBroadcast, type HeartRateBroadcast, type SetPhase } from '@openhoop/core';
import { ACTIVITY_MIN_S, activitySetAside, asideActivities, daySetAside, plausibleActivities, plausibleDay, unhandledSetAside } from '@openhoop/core';
import type { SetAsideItem, StrengthSession } from '@openhoop/core';
import { ALGO_CHOICES_KEY, OBSERVED_MAX_KEY, calculationPreview, observedMaxHr, observedMaxUpdate, parseAlgoChoices, parseObservedMaxHr, type AlgoChoices, type CandidateMetric, type ObservedMaxHr } from '@openhoop/core';
import { ALGO, CANDIDATE_ALGO, STAGE_EPOCH_S } from '@openhoop/analytics';
import type { HrSignalBucket, StreamKind } from '@openhoop/core';
import { spanProblem, spo2Windows } from '@openhoop/analytics';
import type { Profile as AnalyticsProfile, SensorOrientation } from '@openhoop/analytics';
import { Command, commandName, formatFirmware, type Wrist } from '@openhoop/protocol';
import { NOTHING_SEEDED, SimBand, seedHistory } from '@openhoop/sim';
import type { SeedResult } from '@openhoop/sim';
import Constants from 'expo-constants';
import { getRandomBytes } from 'expo-crypto';
import { Directory } from 'expo-file-system';
import { getLocales } from 'expo-localization';
import { AppState, Platform } from 'react-native';

import { dayEntries, detectedMergeInput, mergeTargetStart, type MergeTarget } from './activities';
import { BleManagerTransport } from '@/ble/bleManagerTransport';
import { describePacket, loggedTransport, packetLog } from '@/ble/packetLog';
import { BleError } from '@/ble/errors';
import { detectLanguage, translate, type TranslationKey } from '@/i18n';
import { deviceTzOffsetS, isoDaysAgo, ownerSinceToIsoDate, ownerSinceToUnix, todayIsoDate, unixToIsoDate } from '@/lib/dates';
import {
  isExportType,
  permissionFor,
  permissionKey,
  wantedPermissions,
  type HcDataType,
  type HcImportedExercise,
} from '@/lib/healthConnectMapping';
import { digestFacts, goalFacts, localDay, reconcile, shownGoalFacts, stepsGoalFacts, syncFailedAlert, trimInbox, updateAlert, windDownAlert, type Alert, type InboxEntry } from '@/lib/notificationPlan';
import { isIos } from '@/lib/platform';
import { setThemePreference } from '@/lib/themePreference';
import { alertActions, alertText } from '@/lib/notificationText';
import { type WidgetBridge } from '@/widgets/bridge';
import { phoneWidgetBridge } from '@/widgets/phoneBridge';
import { netFetch, setNetworkPrefs } from '@/net';
import { coachActive } from '@/coach/prefs';
import { strictestPrefs } from '@/net/features';

import { applyConfigWrite, buildSnapshot, carryOver, changeFor, parseBandConfig, recordOriginal, serializeSnapshot, type ConfigKind, type WritableValue } from './bandConfig';
import { nextLive } from './liveBeat';
import { bandHelloOf, lockDetailOf } from './bandHello';
import { hrBroadcastKey, liveBroadcastPlan, parseHrBroadcast, serializeHrBroadcast, type HrBroadcastState } from './hrBroadcast';
import { bandNameKey, clockSyncKey, parseBandName, parseClockSync, serializeBandName, serializeClockSync, type BandNameRecord, type ClockSyncRecord } from './bandClock';
import {
  ALARM_PLAN_KEY,
  DEFAULT_ALARM_PLAN,
  alarmTask,
  armedAlarmKey,
  parseAlarmPlan,
  confirmedAlarm,
  oneDayFor,
  followingWakeAt,
  parseArmedAlarm,
  planOverrides,
  rangForThisAlarm,
  serializeAlarmPlan,
  serializeArmedAlarm,
  type AlarmPlan,
  type ArmedAlarm,
  type WakeOverride,
} from './alarm';
import { CHECK_EVERY_S, HIGH_FREQ_SYNC_LEAD_S, LEAVE_TO_BAND_S, REARM_AFTER_S, phoneMayRing, rearmDue, smartWakeDecision, smartWakeNeedS, smartWakeReadiness, wakeJob, windowStart } from './smartWake';
import { applyHighFreq, leaveHighFreq, type HighFreqHost } from './smartWakeHighFreq';
import { SMART_WAKE_LOG_KEY, appendRing, fillMorning, parseSmartWakeLog, serializeSmartWakeLog, type SmartRingReason } from './smartWakeLog';
import { alarmWakeOverrides } from './jetLag';
import { typicalWake } from './dailyDerived';
import { followWakeChange, plannerWake } from './sleepDerived';
import { phoneBuzzNative, type PhoneBuzzNative } from '@/lib/phoneBuzzNative';
import { smartWakeScheduler, type SmartWakeScheduler } from '@/lib/smartWakeNative';
import { backgroundScheduler, type BackgroundScheduler } from '@/lib/backgroundSyncNative';
import { BACKGROUND_INTERVAL_MIN, BACKGROUND_SYNC_KEY, NO_BACKGROUND_SYNC, backgroundSyncOn, foregroundSyncDue, nextSyncAt, parseBackgroundSync, serializeBackgroundSync, unwatchedSyncAt, wantsBackgroundSync, type BackgroundSyncState, type ReachProblem, type RunResult, type SyncFacts } from './backgroundSync/policy';
import { SYNC_LOG_KEY, appendAttempt, attemptOf, parseSyncLog, serializeSyncLog, type BackgroundTrigger, type SyncAttempt, type SyncTrigger } from './backgroundSync/log';
import { QuietRun, resultOfFailure, resultOfStop } from './backgroundSync/quiet';
import { BackgroundSyncRunner } from './backgroundSync/runner';
import { NO_BACKGROUND_VIEW, backgroundView, type BackgroundSyncActions, type BackgroundSyncView } from './backgroundSync/view';
import { LAST_SEEN_VERSION_KEY, notesFor, whatsNewOnStart } from '@/lib/updates/whatsNew';
import { clearUpdateDownloads } from './updateFiles';
import { UPDATE_STATE_KEY, emptyUpdateState, parseUpdateState, runUpdateCheck, serializeUpdateState, updatesTurnedOn, type UpdateState } from './updateCheck';
import { adoptRestoredBand, ownerSinceAfter, PAIR_AGAIN_KEY } from './backup/bandIdentity';
import { BackupFlow } from './backup/flow';
import { phoneBackupHost } from './backup/host';
import { DONATION_FOLDER_KEY, LAST_COPY_KEY, REMINDER_KEY, RESTORED_KEY, parseCopySummary, parseReminder, parseRestoredNote } from './backup/settings';
import { keptOn, removeAllKept } from './backup/keptDatabases';
import { NO_BACKUP, type BackupActions, type BackupView } from './backup/state';
import { parseActivityType } from './activityDerived';
import { currentWeightKg, newestChanged } from './bodyComposition';
import { caloriesForDay } from './energyDerived';
import { installNativeInflater, nativeChunkCompressor } from './chunkCodec';
import { demoHistoryDays } from './demoHistory';
import { historyDays, pagesRead, RECORDS_PER_PAGE } from './onboarding';
import { keptFiles, keptShelf, openAppStore, type AppStore } from './appStore';
import { storageProblemOf, type StorageProblem } from './storageProblem';
import { widgetFileOf } from './widgetFile';
import { hiddenMetrics, isHidden } from './stealth';
import { planInputFor } from './planInput';
import { AppError, toAppError } from './errors';
import { IDLE_CALCULATION, finishInterruptedSwitch, runCalculationPreview, switchCalculation, type CalculationFailure, type CalculationHost, type CalculationState } from './calculationChoice';
import { DAYS_FILE_NAME, ExportCancelledError, exportAll, shareTextFile, type ExportContent, type ExportStepProgress } from './exportData';
import { buildDaysExport, serializeDaysExport } from '@openhoop/core/days-json';
import { RawPruneRun, applyRawRetention, retentionChanged } from './rawRetention';
import { deleteAllRawSessions, rawSessionExports } from './rawSessions';
import { OPENHOOP_PACKAGE, type HealthConnectApi } from './healthConnectApi';
import { phoneHealthStore } from './healthStore';
import {
  HEALTH_CONNECT_STATE_KEY,
  defaultHealthConnectState,
  keepImportResults,
  parseHealthConnectState,
  serializeHealthConnectState,
  withoutImports,
  withoutToken,
  type HealthConnectState,
} from './healthConnectState';
import { runHealthConnectSync } from './healthConnectSync';
import { switchHealthConnectTypes } from './healthConnectSwitch';
import { removeLeftoverShares } from './leftoverShares';
import { HISTORY_SAMPLES_FOLDER } from './shareFolders';
import { shareCsvFile } from './csvShare';
import { bandEventViews } from './bandEvents';
import { SignalMemory, signalKey } from './bandSignal';
import { historySamplesCsv, historySamplesFileName, historySamplesView, latestMainNight, type HistorySamplesView, type MainNight } from './historySamples';
import { beatIntervalsCsvOf, hrvSeriesOf, motionPointsOf, NIGHT_STEP_S, respiratorySeriesOf, skinTempSeriesOf, type HrvPoint, type MotionPoint, type RespiratoryPoint, type SkinTempPoint } from './nightSeries';
import { wipedState } from './wipe';
import {
  NOTIFICATION_STATE_KEY,
  emptyNotificationState,
  parseNotificationState,
  parseSyncBattery,
  refreshesNotifications,
  serializeNotificationState,
  serializeSyncBattery,
  syncBatteryKey,
  type NotificationState,
  type SyncBattery,
} from './notificationState';
import { expoNotifier, type Notifier, type PermissionState } from './notifier';
import { installNativeKernels } from './numericKernels';
import { otherSleepSpans, recomputeFrom, sleepRoleRequest, sleepRoleUndo, type EditableSleep, type SleepEditRequest, type SleepRoleAction, type SleepRoleUndo } from './sleepEditForm';
import type { SampleFile, SampleFilesResult } from './sampleFiles';
import { vendorFrom } from './vendorExport/preview';
import { parseVendorSources } from './vendorExport/sources';
import type { FileReport } from './vendorExport/parse';
import type { SourceFile } from './vendorExport/sources';
import { summariseImport, type VendorImportResult } from './vendorExport/summary';
import { keepUnreadableUserData, persistHomeLayoutVersion } from './homeLayout';
import { USER_DATA_KEY, defaultUserData, parseUserData, serializeUserData, type UserData } from './userData';
import { WEIGHT_SEEDED_KEY, seedBodyLogFromProfile } from './weightSeed';
import { buzzIfConnected } from './bandBuzz';
import { LoadBuzzRunner } from './loadBuzzRunner';
import { loadTargetsHidden } from './pregnancyPrefs';
import { changesAppData } from './liveData';
import { IDLE_RAW_LIVE } from './rawLive';
import { activeSession, selectsWrist, sensorOrientationFor } from './strength';
import type { RawLiveState } from './rawLive';
import { RawStreamManager, StreamBusyError } from './rawStreamManager';
import type { StreamOwner } from './rawStreamPolicy';
import { StreamRetry } from './streamRetry';
import { SETTING_KEYS, parseDataSource, parseLanguage, parseProfile, parseProfileDetails, parseUnits, storeProfile } from './settingsCodec';
import { START_FROM_FILE_KEY, applySettingsPlan, settingsNowOf } from './settingsFile/apply';
import { SETTINGS_FILE_NAME, bandFactsOf, buildSettingsFile, planSettings, type SettingsFile } from './settingsFile/file';
import { SETTINGS_ENTRY } from './settingsFile/read';
import { bandToBuzz, pushPhoneBuzz } from './phoneBuzzRules';
import { activeLoadReference, analyticsProfileOf, emptyProfile, mergeProfile } from './profile';
import { createDonationWorkspace, filePartSink, saveDonationParts, sharePartFile, type SaveOutcome } from './donation/files';
import type {
  ActivityDraft,
  AlarmActions,
  AlarmSaveOutcome,
  EcgActions,
  MotionActions,
  MotionState,
  RawStreamActions,
  SetMotionView,
  EcgLiveState,
  AlarmView,
  AppData,
  BandActions,
  BandBuzz,
  BandEventView,
  BandHello,
  BandLockDetail,
  ConsoleLineView,
  SignalSeen,
  BuiltDonation,
  ConnectionState,
  DataSource,
  DeleteTarget,
  DeviceStatus,
  DiscoveredBand,
  HealthConnectView,
  HeartRatePoint,
  Spo2Point,
  LiveState,
  LockState,
  Notice,
  PendingDelete,
  Profile,
  Settings,
  SleepEditOutcome,
  MergeOutcome,
  StrengthActions,
  SyncCounts,
  SyncProgressView,
  ExportProgressView,
  UndoOffer,
  UnpairResult,
} from './types';
import { UndoStack, undoWindowMs } from './undo';

export const DEMO_SEED = 20261125;
export const DEMO_BLE_ID = `sim:${DEMO_SEED}`;
export const DEMO_OWNER_SINCE_DAYS = 10;
export const DEMO_HISTORY_DAYS = demoHistoryDays(process.env.EXPO_PUBLIC_DEMO_HISTORY_DAYS);
const DAY_S = 86_400;
const SCAN_MS = 6_000;
const IOS_PAIRING_WAIT_MS = 45_000;
const PROGRESS_INTERVAL_MS = 250;
const EARLIEST_DAY = '0000-01-01';
const LATEST_DAY = '9999-12-31';
const INCREMENTAL_RECOMPUTE_BACK_S = 2 * DAY_S;
const MAX_DEMO_BACKLOG_DAYS = 20;
const DEMO_WIRED_RECORDS = 3_600;
const PIN_WAIT_ATTEMPTS = 60;
const PIN_WAIT_MS = 1_000;
const WIPE_WAIT_MS = 30_000;
const NO_METRICS: ActivityMetricsRecord = { activeS: 0, load: null, loadReason: 'no-data', zoneSeconds: [0, 0, 0, 0, 0, 0], avgHr: null, maxHr: null, hrSeconds: 0, activeMinutes: null };
const STOP_NOTICES: Readonly<Partial<Record<SyncStop, TranslationKey>>> = {
  clock: 'sync.stop.clock',
  corrupt: 'sync.stop.corrupt',
  pending: 'sync.stop.pending',
};

const SPO2_CACHE_NIGHTS = 14;

export interface Snapshot {
  ready: boolean;
  storageProblem: StorageProblem | null;
  days: DayRecord[];
  sleepEdits: SleepEditRow[];
  device: DeviceStatus;
  live: LiveState;
  profile: Profile;
  settings: Settings;
  userData: UserData;
  bodyMeasurements: BodyMeasurement[];
  journalNotes: JournalNote[];
  labResults: LabResult[];
  cuffReadings: CuffReading[];
  vendorData: VendorData;
  vendorImportedAt: number | null;
  algoChoices: AlgoChoices;
  observedMaxHr: ObservedMaxHr | null;
  calculation: CalculationState;
  calculationFailure: CalculationFailure | null;
  cycle: CycleData;
  strength: StrengthData;
  syncProgress: SyncProgressView | null;
  notice: Notice | null;
  inbox: InboxEntry[];
  update: UpdateState;
  whatsNew: string | null;
  notificationPermission: PermissionState;
  healthConnect: HealthConnectView;
  activities: ActivityRow[];
  asideActivities: ActivityRow[];
  setAside: SetAsideItem[];
  pendingDelete: PendingDelete | null;
  undoOffer: UndoOffer | null;
  alarm: AlarmView;
  ecgRecordings: EcgSummary[];
  ecgWrist: Wrist;
  ecgLive: EcgLiveState;
  rawLive: RawLiveState;
  exportProgress: ExportProgressView | null;
  motion: MotionState;
  backup: BackupView;
  backgroundSync: BackgroundSyncView;
}

interface Connection {
  transport: Transport;
  session: Session;
  deviceId: number;
  heldChunk: HeldChunk | null;
  released: boolean;
}

interface TransferPages {
  total: number | null;
  newestOnBandS: number | null;
  firstSampleS: number | null;
}

export interface SyncTimings {
  transferMs: number;
  computeMs: number;
  samples: number;
  chunks: number;
}

const SYNC_FAILURES_NOT_ALERTED = new Set<TranslationKey>(['error.noBandPaired', 'error.ownerSinceMissing', 'error.bandPairAgain']);

const IDLE_LIVE: LiveState = { active: false, heartRate: null, lastRrMs: null, updatedAt: null, dayLoad: null };
const WAITING_LIVE: LiveState = { ...IDLE_LIVE, waiting: true };
const LIVE_RETRY_MS = 5_000;
const LIVE_RETRY_MAX_MS = 60_000;
const LIVE_NEEDS_WEARER = new Set<TranslationKey>([
  'error.noBandPaired',
  'error.ownerSinceMissing',
  'error.bandPairAgain',
  'error.bluetoothPermission',
  'error.bluetoothUnavailable',
  'error.bondRefused',
]);

interface LiveWish {
  retryMs: number;
  timer: ReturnType<typeof setTimeout> | null;
}

const BUZZ_LOOPS: Readonly<Record<BandBuzz, number>> = { test: TEST_BUZZ_LOOPS, target: TEST_BUZZ_LOOPS, top: WARN_BUZZ_LOOPS, find: FIND_BAND_LOOPS };
const IDLE_ECG: EcgLiveState = { active: false, elapsedMs: 0, samples: 0, tail: [], quality: null };
const ECG_PROGRESS_MS = 200;
const RING_WAIT_MS = 40_000;

const ECG_WRIST_KEY = 'ecg.wrist';

const STREAM_CAP_CHECK_MS = 1_000;
const ECG_MOVEMENT_BACKFILL_KEY = 'ecg.movementBackfill';
const WORKOUT_STREAM_MAX_S = 4 * 3600;
const SET_MOTION_DELAY_MS = 1_500;

function streamProblem(error: unknown): unknown {
  if (error instanceof StreamBusyError) return new AppError('error.streamsBusy');
  if (error instanceof RawStreamError) return new AppError('error.streamRefused');
  return error;
}

function ecgCleanupKey(deviceId: number): string {
  return `ecg.cleanup.${deviceId}`;
}

function emptyDevice(): DeviceStatus {
  return {
    name: null,
    model: null,
    firmware: null,
    batteryPercent: null,
    lastSyncAt: null,
    backlogPages: null,
    lastSyncCounts: null,
    lockState: 'unknown',
    lockDetail: null,
    connection: 'disconnected',
    configSnapshot: null,
    batteryPack: null,
    band: null,
    hrBroadcast: null,
    clockSync: null,
  };
}

const CORE_KIND: Readonly<Record<ConfigKind, KeyKind>> = { flag: 'featureFlags', config: 'deviceConfig' };

function alarmProblem(error: unknown): Notice {
  if (error instanceof AlarmError) {
    if (error.reason === 'rejected') return { key: 'alarm.problem.rejected', params: { status: error.status ?? '?' } };
    return { key: error.reason === 'clock-unknown' ? 'alarm.problem.clock' : error.reason === 'too-soon' ? 'alarm.problem.tooSoon' : 'alarm.problem.notArmed' };
  }
  const appError = toAppError(error);
  return { key: appError.key, params: appError.params };
}

function toModel(text: string | null): BandModel | null {
  if (text === null) return null;
  if (/MG/i.test(text)) return 'MG';
  if (/5\.0/.test(text)) return '5.0';
  return null;
}

function removeWorkspace(uri: string): void {
  try {
    const workspace = new Directory(uri);
    if (workspace.exists) workspace.delete();
  } catch {
    // removeLeftoverDonations deletes it on the next start
  }
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/** Days and the highest heart rate read only these fields of an activity. */
function sameTimes(a: ActivityInput, b: ActivityInput): boolean {
  return a.start === b.start && a.end === b.end && JSON.stringify(a.paused) === JSON.stringify(b.paused);
}

export class AppController {
  private snapshot: Snapshot;
  private readonly listeners = new Set<() => void>();
  private app: AppStore | null = null;
  private deviceRow: DeviceRow | null = null;
  private spo2Cache: { days: DayRecord[]; nights: Map<string, Spo2Point[]> } | null = null;
  private conn: Connection | null = null;
  private demoBand: SimBand | null = null;
  private bleTransport: BleManagerTransport | null = null;
  private lockState: LockState = 'unknown';
  private lockDetail: BandLockDetail | null = null;
  private bandHello: BandHello | null = null;
  private connection: ConnectionState = 'disconnected';
  private battery: number | null = null;
  private syncBattery: SyncBattery | null = null;
  private batteryPack: BatteryPackState | null = null;
  private bandStatus: BandStatus | null = null;
  private hrBroadcast: HrBroadcastState | null = null;
  private clockSync: ClockSyncRecord | null = null;
  private bandName: BandNameRecord | null = null;
  private backlogPages: number | null = null;
  private lastSyncAt: number | null = null;
  private lastSyncCounts: SyncCounts | null = null;
  private readonly signals = new SignalMemory(nowSeconds);
  private chain: Promise<unknown> = Promise.resolve();
  private tzNotes: Promise<void> = Promise.resolve();
  private userDataChain: Promise<void> = Promise.resolve();
  private syncRun: Promise<void> | null = null;
  private quietRun: QuietRun | null = null;
  private foregroundTryAt: number | null = null;
  private lastSyncUnwatched = false;
  private syncLog: SyncAttempt[] = [];
  private backgroundState: BackgroundSyncState = NO_BACKGROUND_SYNC;
  private backgroundTrigger: BackgroundTrigger = 'background';
  private liveAbort: AbortController | null = null;
  private liveWish: LiveWish | null = null;
  private exportAbort: AbortController | null = null;
  private wakeRuns = 0;
  private liveRun: Promise<void> | null = null;
  private readonly loadBuzz = new LoadBuzzRunner({
    connected: () => this.conn !== null && this.conn.session.isConnected,
    syncing: () => this.syncRun !== null,
    days: () => this.snapshot.days,
    logs: () => this.snapshot.userData,
    prefs: () => (loadTargetsHidden(this.snapshot.userData.pregnancyPrefs, this.snapshot.cycle) || isHidden(this.snapshot.userData.stealthMode, 'load') ? { ...this.snapshot.userData.loadBuzz, atTarget: false, overTop: false } : this.snapshot.userData.loadBuzz),
    buzz: (kind) => this.bandActionSet.buzz(kind),
    save: (last) => this.updateUserData({ loadBuzz: { ...this.snapshot.userData.loadBuzz, ...last } }),
    nowMs: () => Date.now(),
    tzOffsetS: (atS) => deviceTzOffsetS(new Date(atS * 1000)),
  });
  private lastProgressAt = 0;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingCreated = false;
  private readonly undos = new UndoStack((undoOffer) => this.patch({ undoOffer }));
  private dayAside: SetAsideItem[] = [];
  private started = false;
  private notificationState: NotificationState = emptyNotificationState();
  private notificationChain: Promise<void> = Promise.resolve();
  private widgetChain: Promise<void> = Promise.resolve();
  private updateChain: Promise<boolean> = Promise.resolve(false);
  private healthConnectChain: Promise<void> = Promise.resolve();
  private healthConnectRun: Promise<void> | null = null;
  private wipe: { deleting: boolean } | null = null;
  private readonly rawPruneRun = new RawPruneRun((task) => this.exclusive(task));
  lastTimings: SyncTimings | null = null;
  private appDataCache: AppData | null = null;

  constructor(
    private readonly notifier: Notifier = expoNotifier,
    private readonly healthConnect: HealthConnectApi = phoneHealthStore(),
    private readonly widgets: WidgetBridge = phoneWidgetBridge,
    private readonly smartWake: SmartWakeScheduler = smartWakeScheduler,
    private readonly backgroundJobs: BackgroundScheduler = backgroundScheduler,
    private readonly phoneBuzz: PhoneBuzzNative = phoneBuzzNative,
  ) {
    const language = detectLanguage(getLocales()[0]?.languageCode);
    this.snapshot = {
      ready: false,
      storageProblem: null,
      days: [],
      sleepEdits: [],
      device: emptyDevice(),
      live: IDLE_LIVE,
      profile: emptyProfile(),
      settings: { language, dataSource: 'demo', ownerSince: null, units: 'metric' },
      userData: defaultUserData(),
      bodyMeasurements: [],
      journalNotes: [],
      labResults: [],
      cuffReadings: [],
      vendorData: emptyVendorData(),
      vendorImportedAt: null,
      algoChoices: {},
      observedMaxHr: null,
      calculation: IDLE_CALCULATION,
      calculationFailure: null,
      cycle: emptyCycleData(),
      strength: emptyStrengthData(),
      syncProgress: null,
      notice: null,
      inbox: [],
      update: emptyUpdateState(),
      whatsNew: null,
      notificationPermission: 'undetermined',
      healthConnect: { availability: 'checking', granted: [], state: defaultHealthConnectState(), syncing: false },
      activities: [],
      asideActivities: [],
      setAside: [],
      pendingDelete: null,
      undoOffer: null,
      alarm: { plan: DEFAULT_ALARM_PLAN, armed: null, events: [], problem: null, smartAvailable: false, smartLog: [], batteryOptimised: null },
      ecgRecordings: [],
      ecgWrist: 'left',
      ecgLive: IDLE_ECG,
      rawLive: IDLE_RAW_LIVE,
      exportProgress: null,
      motion: { highRate: false, autoSets: false, bandRecording: false, sets: {} },
      backup: NO_BACKUP,
      backgroundSync: NO_BACKGROUND_VIEW,
    };
  }

  private listenerSnapshot: readonly (() => void)[] = [];

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.listenerSnapshot = [...this.listeners];
    return () => {
      if (this.listeners.delete(listener)) this.listenerSnapshot = [...this.listeners];
    };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  getAppData = (): AppData => {
    this.appDataCache ??= this.appData();
    return this.appDataCache;
  };

  private patch(wanted: Partial<Snapshot>): void {
    const change = this.quietRun?.hidesProgress === true && wanted.syncProgress !== undefined ? { ...wanted, syncProgress: null } : wanted;
    this.snapshot = { ...this.snapshot, ...change };
    if (changesAppData(change)) this.appDataCache = null;
    for (const listener of this.listenerSnapshot) listener();
  }

  private patchDevice(): void {
    const row = this.deviceRow;
    const source = this.snapshot.settings.dataSource;
    const language = this.snapshot.settings.language;
    this.patch({
      device: {
        name: source === 'demo' ? translate(language, 'band.demoName') : (row?.name ?? null),
        model: row?.model ?? null,
        firmware: row?.firmware ?? null,
        serial: row?.serial ?? null,
        batteryPercent: this.battery,
        syncBatteryPercent: this.syncBattery !== null && this.syncBattery.syncAt === this.lastSyncAt ? this.syncBattery.percent : null,
        lastSyncAt: this.lastSyncAt,
        backlogPages: this.backlogPages,
        lastSyncCounts: this.lastSyncCounts,
        lockState: this.lockState,
        lockDetail: this.lockDetail,
        hello: this.bandHello,
        connection: this.connection,
        configSnapshot: row?.configSnapshot ?? null,
        batteryPack: this.batteryPack,
        band: this.bandStatus,
        hrBroadcast: this.hrBroadcast,
        clockSync: this.clockSync,
        bandName: this.bandName,
      },
    });
  }

  private setConnection(state: ConnectionState): void {
    this.connection = state;
    this.patchDevice();
  }

  private fail(error: unknown): AppError {
    const appError = toAppError(error);
    this.patch({ notice: { key: appError.key, params: appError.params } });
    return appError;
  }

  clearNotice = (): void => {
    this.patch({ notice: null });
  };

  private requireApp(): AppStore {
    if (this.app === null) throw new AppError('error.storage');
    return this.app;
  }

  private requireAppForChange(): AppStore {
    if (this.wipe?.deleting === true) throw new AppError('error.wiping');
    return this.requireApp();
  }

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => undefined);
    return run;
  }

  start(): Promise<void> {
    this.startRun ??= this.startOnce();
    return this.startRun;
  }

  private async startOnce(): Promise<void> {
    if (this.started) return;
    this.started = true;
    installNativeInflater();
    installNativeKernels();
    AppState.addEventListener('change', (state) => {
      if (state !== 'active') void this.streams.background();
      if (state === 'background') {
        void this.releaseIdleLink();
        this.planNextBackground();
      }
      if (state !== 'active') return;
      void this.noteTimeZone().catch(() => undefined);
      this.refreshSmartAvailable();
      this.refreshBackgroundView();
      void this.tellSkippedHistory();
      void this.foregroundSync();
      void this.motionActionSet.detectSets();
    });
    setInterval(() => {
      if (this.streams.active().length > 0) void this.streams.checkCaps();
      if ((this.streams.hasOwner('workout') || this.streams.bandRequested()) && this.workoutSession() === null) void this.syncWorkoutStream();
    }, STREAM_CAP_CHECK_MS);
    removeLeftoverShares();
    try {
      this.app = await openAppStore();
    } catch (error) {
      this.publishKept();
      this.patch({ ready: true, storageProblem: storageProblemOf(error) });
      this.fail(error instanceof AppError ? error : new AppError('error.storage', undefined, { cause: error }));
      return;
    }
    const { store, restoreUndone } = this.app;
    await this.noteTimeZone().catch((error: unknown) => this.fail(error));
    this.patchBackup({ restoreUndone });
    this.publishKept();
    await this.activityStore().purgeDeleted(null);
    const startupSettings = await store.getSettings([
      SETTING_KEYS.language,
      SETTING_KEYS.dataSource,
      SETTING_KEYS.units,
      SETTING_KEYS.birthYear,
      SETTING_KEYS.maxHeartRate,
      SETTING_KEYS.birthDate,
      SETTING_KEYS.restingHeartRate,
      SETTING_KEYS.zoneMode,
      SETTING_KEYS.zoneFloors,
      SETTING_KEYS.bandBleId,
      USER_DATA_KEY,
      NOTIFICATION_STATE_KEY,
      UPDATE_STATE_KEY,
      LAST_SEEN_VERSION_KEY,
      WEIGHT_SEEDED_KEY,
      HEALTH_CONNECT_STATE_KEY,
      ALGO_CHOICES_KEY,
      OBSERVED_MAX_KEY,
      ALARM_PLAN_KEY,
      SMART_WAKE_LOG_KEY,
      ECG_WRIST_KEY,
      HIGH_RATE_MOTION_KEY,
      AUTO_SETS_KEY,
    ]);
    const language = parseLanguage(startupSettings[SETTING_KEYS.language] ?? null) ?? this.snapshot.settings.language;
    const dataSource = parseDataSource(startupSettings[SETTING_KEYS.dataSource] ?? null);
    const units = parseUnits(startupSettings[SETTING_KEYS.units] ?? null);
    const baseProfile = parseProfile(
      startupSettings[SETTING_KEYS.birthYear] ?? null,
      startupSettings[SETTING_KEYS.maxHeartRate] ?? null,
      new Date().getFullYear(),
    );
    const profileDetails = parseProfileDetails(
      {
        birthDate: startupSettings[SETTING_KEYS.birthDate] ?? null,
        restingHeartRate: startupSettings[SETTING_KEYS.restingHeartRate] ?? null,
        zoneMode: startupSettings[SETTING_KEYS.zoneMode] ?? null,
        zoneFloors: startupSettings[SETTING_KEYS.zoneFloors] ?? null,
      },
      todayIsoDate(),
    );
    const profile = mergeProfile(baseProfile, profileDetails);
    const rawUserData = startupSettings[USER_DATA_KEY] ?? null;
    let unreadable = false;
    try {
      unreadable = await keepUnreadableUserData(store, rawUserData);
      await persistHomeLayoutVersion(store, rawUserData);
    } catch (error) {
      this.fail(error);
    }
    const devices = await store.listDevices();
    const userData = parseUserData(rawUserData);
    if ((rawUserData === null || unreadable) && devices.length > 0) userData.onboardingDone = true;
    this.notificationState = parseNotificationState(startupSettings[NOTIFICATION_STATE_KEY] ?? null);
    const update = parseUpdateState(startupSettings[UPDATE_STATE_KEY] ?? null);
    const currentVersion = Constants.expoConfig?.version ?? '0';
    const lastSeenVersion = startupSettings[LAST_SEEN_VERSION_KEY] ?? null;
    const { show: whatsNew, saveNow } = whatsNewOnStart(lastSeenVersion, currentVersion, userData.onboardingDone, notesFor(currentVersion) !== null);
    if (saveNow) await store.setSetting(LAST_SEEN_VERSION_KEY, currentVersion);
    setNetworkPrefs(userData.network);
    setThemePreference(userData.theme);
    try {
      await seedBodyLogFromProfile(this.app, { seeded: startupSettings[WEIGHT_SEEDED_KEY] ?? null, rawUserData });
    } catch (error) {
      this.fail(error);
    }
    const bodyMeasurements = await listBodyMeasurements(this.app.driver);
    const healthConnectState = parseHealthConnectState(startupSettings[HEALTH_CONNECT_STATE_KEY] ?? null);
    const labResults = await listLabResults(this.app.driver);
    const cuffReadings = await listCuffReadings(this.app.driver);
    const vendorData = await listVendorData(this.app.driver);
    const vendorImportedAt = await lastVendorImportS(this.app.driver);
    const algoChoices = parseAlgoChoices(startupSettings[ALGO_CHOICES_KEY] ?? null);
    const storedObservedMax = startupSettings[OBSERVED_MAX_KEY] ?? null;
    const cycle = await loadCycleData(this.app.driver);
    const strength = await listStrengthData(this.app.driver);
    const journalNotes = await listJournalNotes(this.app.driver);
    const smartLog = parseSmartWakeLog(startupSettings[SMART_WAKE_LOG_KEY] ?? null);
    this.patch({
      settings: { ...this.snapshot.settings, language, dataSource, units },
      profile,
      userData,
      bodyMeasurements,
      journalNotes,
      labResults,
      cuffReadings,
      vendorData,
      vendorImportedAt,
      algoChoices,
      observedMaxHr: parseObservedMaxHr(storedObservedMax),
      cycle,
      inbox: this.notificationState.inbox,
      update,
      whatsNew,
      healthConnect: { ...this.snapshot.healthConnect, state: healthConnectState },
      strength,
      alarm: {
        ...this.snapshot.alarm,
        plan: parseAlarmPlan(startupSettings[ALARM_PLAN_KEY] ?? null),
        smartAvailable: this.smartWake.available(),
        batteryOptimised: this.smartWake.batteryOptimised(),
        smartLog,
      },
      ecgWrist: startupSettings[ECG_WRIST_KEY] === 'right' ? 'right' : 'left',
      motion: {
        ...this.snapshot.motion,
        highRate: startupSettings[HIGH_RATE_MOTION_KEY] === '1',
        autoSets: startupSettings[AUTO_SETS_KEY] === '1',
      },
    });
    if (dataSource === 'band') {
      const demo = devices.find((row) => row.bleId === DEMO_BLE_ID);
      if (demo !== undefined) await store.deleteRecordings(demo.id);
    }
    const initialBleId = dataSource === 'demo' ? DEMO_BLE_ID : (startupSettings[SETTING_KEYS.bandBleId] ?? null);
    await this.loadActiveDevice({ devices, bleId: initialBleId, smartLog });
    this.patch({ ready: true });
    void this.refreshSetMotion();
    void this.syncWorkoutStream();
    void this.tellSkippedHistory();
    void this.bringStoredSamplesUpToDate();
    if (storedObservedMax === null) void this.exclusive(() => this.afterActivityChange(null)).catch((error: unknown) => this.fail(error));
    void finishInterruptedSwitch(this.calculationHost());
    void this.refreshNotifications();
    void this.refreshHealthConnect();
    clearUpdateDownloads();
    void this.checkForUpdate();
    if (dataSource === 'demo' && userData.onboardingDone) void this.sync();
    if (AppState.currentState === 'active') void this.foregroundSync();
  }

  /** Days are placed with these offsets, and the stored days are the only source for past trips, so this runs before any day is calculated again. */
  private noteTimeZone(): Promise<void> {
    const app = this.app;
    if (app === null) return Promise.resolve();
    const run = this.tzNotes.then(async () => {
      for (const device of await app.store.listDevices()) await noteTzOffset(app.store, device.id, nowSeconds(), (atS) => deviceTzOffsetS(new Date(atS * 1000)));
    });
    this.tzNotes = run.catch(() => undefined);
    return run;
  }

  private async loadBandReports(deviceId: number): Promise<void> {
    const { store } = this.requireApp();
    this.batteryPack = await latestBatteryPack(store, deviceId);
    this.bandStatus = await latestBandStatus(store, deviceId);
  }

  // Filling goes in steps with the queue free in between, so a long history does not hold up a sync.
  private async bringStoredSamplesUpToDate(): Promise<void> {
    try {
      let done = false;
      while (!done) {
        done = await this.exclusive(async () => {
          if (!(await fillSampleColumns(this.requireApp().store))) return false;
          await this.redecodeStoredSamples();
          await this.pruneRaw();
          return true;
        });
      }
    } catch (error) {
      this.fail(error);
    }
  }

  private async redecodeStoredSamples(): Promise<void> {
    try {
      const { store } = this.requireApp();
      await this.noteTimeZone();
      const rebuilt = await rebuildStaleSamples(store, async (deviceId) => {
        await this.recompute(deviceId, null);
        await this.rewriteExportedHeartRate();
      });
      const recomputed = await recomputeStaleDays(store, (deviceId) => (rebuilt.includes(deviceId) ? Promise.resolve() : this.recompute(deviceId, null)));
      const active = this.deviceRow?.id;
      const repaired = active !== undefined && (await repairFutureDates(store, active, nowSeconds(), () => this.recompute(active, null)));
      for (const deviceId of rebuilt) {
        await this.afterSignalsFor(deviceId, { from: 0, to: nowSeconds() + DAY_S }, 0).catch((error: unknown) => {
          this.fail(error);
        });
      }
      const finished = await this.finishOwedDays();
      if (rebuilt.length === 0 && recomputed.length === 0 && !repaired && !finished) return;
      if (this.deviceRow !== null) await this.loadBandReports(this.deviceRow.id);
      this.patch({ syncProgress: null });
      this.patchDevice();
    } catch (error) {
      this.patch({ syncProgress: null });
      this.fail(error);
    }
  }

  /** A sync, a profile change or a calculation that was cut off leaves days behind that no later sync looks back to. */
  private async finishOwedDays(): Promise<boolean> {
    const { store } = this.requireApp();
    let finished = false;
    for (const device of await store.listDevices()) {
      const owed = await loadOwedRecompute(store, device.id);
      if (owed === null) continue;
      await this.recompute(device.id, owed.from);
      finished = true;
    }
    return finished;
  }

  private async rewriteExportedHeartRate(): Promise<void> {
    const noted = await this.healthConnectTask(async () => {
      const { state } = this.snapshot.healthConnect;
      if (state.heartRateCursorS !== null) await this.saveHealthConnectState({ ...state, heartRateRewrite: true });
      return true;
    }, false);
    if (!noted) throw new AppError('error.healthConnectSync');
  }

  private async bandDevices(): Promise<DeviceRow[]> {
    return (await this.requireApp().store.listDevices()).filter((row) => row.bleId !== DEMO_BLE_ID);
  }

  private async exportedHeartRate(fromS: number, toS: number): Promise<HeartRatePoint[]> {
    const { store } = this.requireApp();
    const active = this.deviceRow?.id ?? null;
    const minutes = new Map<number, HeartRatePoint>();
    for (const row of await this.bandDevices()) {
      for (const point of await store.heartRateBuckets(row.id, fromS, toS, 60)) {
        if (row.id === active || !minutes.has(point.t)) minutes.set(point.t, point);
      }
    }
    return [...minutes.values()].sort((a, b) => a.t - b.t);
  }

  private async firstBandSample(): Promise<number | null> {
    const { store } = this.requireApp();
    let first: number | null = null;
    for (const row of await this.bandDevices()) {
      const range = await store.sampleBounds(row.id);
      if (range !== null && (first === null || range.first < first)) first = range.first;
    }
    return first;
  }

  private async purgeDemoRecordings(): Promise<void> {
    const { store } = this.requireApp();
    const demo = (await store.listDevices()).find((row) => row.bleId === DEMO_BLE_ID);
    if (demo !== undefined) await store.deleteRecordings(demo.id);
  }

  private async activeBleId(): Promise<string | null> {
    if (this.snapshot.settings.dataSource === 'demo') return DEMO_BLE_ID;
    return this.requireApp().store.getSetting(SETTING_KEYS.bandBleId);
  }

  private async loadActiveDevice(preloaded?: { devices?: DeviceRow[]; bleId?: string | null; smartLog?: AlarmView['smartLog'] }): Promise<void> {
    const { store } = this.requireApp();
    const bleId = preloaded?.bleId !== undefined ? preloaded.bleId : await this.activeBleId();
    const rows = preloaded?.devices ?? (await store.listDevices());
    this.deviceRow = rows.find((row) => row.bleId === bleId) ?? null;
    this.lockState = 'unknown';
    this.lockDetail = null;
    this.bandHello = null;
    this.battery = null;
    this.syncBattery = null;
    this.backlogPages = null;
    this.lastSyncAt = null;
    this.lastSyncCounts = null;
    this.batteryPack = null;
    this.bandStatus = null;
    this.hrBroadcast = null;
    this.clockSync = null;
    this.bandName = null;
    const keysToRead: string[] = [
      LAST_COPY_KEY,
      PAIR_AGAIN_KEY,
      RESTORED_KEY,
      REMINDER_KEY,
      BACKGROUND_SYNC_KEY,
      SYNC_LOG_KEY,
    ];
    if (bleId !== null) keysToRead.push(signalKey(bleId));
    if (this.deviceRow === null && this.snapshot.settings.dataSource === 'band') keysToRead.push(START_FROM_FILE_KEY);
    if (this.deviceRow !== null) {
      keysToRead.push(
        hrBroadcastKey(this.deviceRow.id),
        clockSyncKey(this.deviceRow.id),
        bandNameKey(this.deviceRow.id),
        armedAlarmKey(this.deviceRow.id),
        syncBatteryKey(this.deviceRow.id),
        this.lockKey(this.deviceRow.id),
      );
    }
    const devSettings = await store.getSettings(keysToRead);
    this.patchBackup({
      lastCopy: parseCopySummary(devSettings[LAST_COPY_KEY] ?? null),
      pairAgain: devSettings[PAIR_AGAIN_KEY] === '1',
      restored: parseRestoredNote(devSettings[RESTORED_KEY] ?? null),
      reminder: parseReminder(devSettings[REMINDER_KEY] ?? null),
    });
    this.signals.loadRaw(bleId === null ? null : (devSettings[signalKey(bleId)] ?? null));
    let armed: ArmedAlarm | null = null;
    let alarmEvents: AlarmView['events'] = [];
    let ecgRecordings: EcgSummary[] = [];
    let ownerSince: string | null = null;
    const suggestedStart =
      this.deviceRow === null && this.snapshot.settings.dataSource === 'band' ? (devSettings[START_FROM_FILE_KEY] ?? null) || null : null;
    if (this.deviceRow !== null) {
      await this.loadBandReports(this.deviceRow.id);
      this.hrBroadcast = parseHrBroadcast(devSettings[hrBroadcastKey(this.deviceRow.id)] ?? null);
      this.clockSync = parseClockSync(devSettings[clockSyncKey(this.deviceRow.id)] ?? null);
      this.bandName = parseBandName(devSettings[bandNameKey(this.deviceRow.id)] ?? null);
      armed = parseArmedAlarm(devSettings[armedAlarmKey(this.deviceRow.id)] ?? null);
      alarmEvents = await recentAlarmEvents(store, this.deviceRow.id);
      ecgRecordings = await listEcgRecordings(store.driver, this.deviceRow.id);
      const state = await store.getSyncState(this.deviceRow.id);
      this.lastSyncAt = state?.lastSyncAt ?? null;
      this.syncBattery = parseSyncBattery(devSettings[syncBatteryKey(this.deviceRow.id)] ?? null);
      const savedLock = devSettings[this.lockKey(this.deviceRow.id)] ?? null;
      if (savedLock === 'open' || savedLock === 'locked' || savedLock === 'no-data') this.lockState = savedLock;
      if (this.deviceRow.ownerSince !== null) {
        ownerSince = ownerSinceToIsoDate(this.deviceRow.ownerSince, deviceTzOffsetS(new Date()));
      }
    }
    this.patch({ settings: { ...this.snapshot.settings, ownerSince, suggestedStart }, alarm: { ...this.snapshot.alarm, armed, events: alarmEvents, problem: null }, ecgRecordings });
    this.patchDevice();
    this.backgroundState = parseBackgroundSync(devSettings[BACKGROUND_SYNC_KEY] ?? null);
    this.syncLog = parseSyncLog(devSettings[SYNC_LOG_KEY] ?? null);
    this.applyBackgroundSchedule();
    this.applyPhoneBuzz();
    await this.refreshDays(preloaded?.smartLog);
  }

  private lockKey(deviceId: number): string {
    return `lock.${deviceId}`;
  }

  private async refreshDays(preloadedSmartLog?: AlarmView['smartLog']): Promise<void> {
    const { store } = this.requireApp();
    const row = this.deviceRow;
    const nowS = nowSeconds();
    const stored = row === null ? [] : (await store.listDays(row.id, EARLIEST_DAY, LATEST_DAY)).filter((day) => isBelievable(day.start, nowS));
    const sleepEdits = row === null ? [] : await store.listSleepEdits(row.id);
    const activities = row === null ? [] : await this.activityStore().list(row.id);
    this.dayAside = stored.flatMap(daySetAside);
    const days = stored.map(plausibleDay);
    this.patch({ days, sleepEdits, ...this.activityViews(activities, days) });
    if (row !== null) await this.judgeSmartRings(row.id, preloadedSmartLog);
    void this.refreshWidgets();
  }

  private async judgeSmartRings(deviceId: number, preloadedLog?: AlarmView['smartLog']): Promise<void> {
    const { store } = this.requireApp();
    const log = preloadedLog ?? parseSmartWakeLog(await store.getSetting(SMART_WAKE_LOG_KEY));
    if (!log.some((ring) => ring.morning === null)) return;
    const range = await store.sampleBounds(deviceId);
    const open = log.filter((ring) => ring.morning === null && range !== null && range.last > ring.rangAt);
    if (open.length === 0) return;
    const epochs = (await Promise.all(open.map((ring) => store.sleepStagesBetween(deviceId, ring.epochT - STAGE_EPOCH_S, ring.epochT + STAGE_EPOCH_S)))).flat();
    const judged = fillMorning(log, epochs);
    if (judged.every((ring, i) => ring.morning === log[i]?.morning)) return;
    await store.setSetting(SMART_WAKE_LOG_KEY, serializeSmartWakeLog(judged));
    this.patchAlarm({ smartLog: judged });
  }

  private async logSmartRing(rangAt: number, reason: SmartRingReason, epoch: RecentWake | null): Promise<void> {
    if (epoch === null) return;
    const { store } = this.requireApp();
    const log = appendRing(parseSmartWakeLog(await store.getSetting(SMART_WAKE_LOG_KEY)), { rangAt, epochT: epoch.t, reason, live: epoch.stage, morning: null });
    await store.setSetting(SMART_WAKE_LOG_KEY, serializeSmartWakeLog(log));
    this.patchAlarm({ smartLog: log });
  }

  private activityStore(): ActivityStore {
    return bindActivityStore(this.requireApp().store.driver);
  }

  private async loadActivities(): Promise<void> {
    const activities = this.deviceRow === null ? [] : await this.activityStore().list(this.deviceRow.id);
    this.patch(this.activityViews(activities, this.snapshot.days));
  }

  private activityViews(rows: readonly ActivityRow[], days: readonly DayRecord[]): Pick<Snapshot, 'activities' | 'asideActivities' | 'setAside'> {
    return {
      activities: plausibleActivities(rows),
      asideActivities: asideActivities(rows),
      setAside: [...unhandledSetAside(this.dayAside, rows), ...activitySetAside(rows, days)],
    };
  }

  private async metricsFor(deviceId: number, input: ActivityInput, days: readonly DayRecord[], choices: AlgoChoices = this.snapshot.algoChoices): Promise<ActivityMetricsRecord> {
    const year = new Date(input.start * 1000).getFullYear();
    const ref = activeLoadReference(days, this.snapshot.profile, this.snapshot.observedMaxHr, choices, input.start, year);
    return computeActivityMetrics(this.requireApp().store, deviceId, { start: input.start, end: input.end }, input.paused, ref, sleepSpans(days));
  }

  private async refreshObservedMax(deviceId: number, since: number | null): Promise<boolean> {
    const { store } = this.requireApp();
    const birthYear = this.snapshot.profile.birthYear;
    const age = birthYear === null ? null : new Date().getFullYear() - birthYear;
    const found = await observedMaxHr(store, deviceId, age, since ?? undefined);
    const update = observedMaxUpdate(this.snapshot.observedMaxHr, found, since === null);
    if (update.write) {
      await store.setSetting(OBSERVED_MAX_KEY, update.next === null ? '' : JSON.stringify(update.next));
      this.patch({ observedMaxHr: update.next });
    }
    return update.changed;
  }

  // Stress leaves out logged activities, so the days from a changed activity on are recomputed.
  private async afterActivityChange(since: number | null): Promise<void> {
    const deviceId = this.deviceRow?.id;
    if (deviceId === undefined) return;
    const changed = await this.refreshObservedMax(deviceId, null);
    const maxMoved = changed && this.snapshot.algoChoices.maxHr === CANDIDATE_ALGO.maxHr;
    if (since === null && !maxMoved) return;
    const from = maxMoved ? null : since;
    this.patch({ syncProgress: this.progressView('compute', 0, null, 0, 0) });
    try {
      await this.recompute(deviceId, from);
    } finally {
      this.patch({ syncProgress: null });
    }
  }

  private async refreshActivityMetrics(deviceId: number, from: number | null, choices?: AlgoChoices): Promise<void> {
    const activities = this.activityStore();
    const stale = (await activities.list(deviceId)).filter((row) => row.deletedAt === null && spanProblem(row.start, row.end) === null && (from === null || row.end >= from));
    if (stale.length === 0) return;
    const days = (await this.requireApp().store.listDays(deviceId, EARLIEST_DAY, LATEST_DAY)).map(plausibleDay);
    for (const row of stale) await activities.setMetrics(row.id, await this.metricsFor(deviceId, row, days, choices));
  }

  private analyticsProfile(): AnalyticsProfile {
    return { ...analyticsProfileOf(this.snapshot.profile), observedMaxHr: this.snapshot.observedMaxHr?.bpm ?? null };
  }

  private createDemoBand(newestSampleT: number | null): SimBand {
    const nowS = nowSeconds();
    const earliest = nowS - MAX_DEMO_BACKLOG_DAYS * DAY_S;
    const wanted =
      newestSampleT === null ? nowS - DEMO_HISTORY_DAYS * DAY_S + 1 : Math.max(newestSampleT + 1, earliest);
    const historyDays = (nowS - wanted + 1.5) / DAY_S;
    return new SimBand({ seed: DEMO_SEED, now: () => Date.now() / 1000, historyDays, wireLogCap: 0 });
  }

  private async transportFor(source: DataSource): Promise<Transport> {
    if (source === 'demo') {
      if (this.demoBand === null) {
        const { store } = this.requireApp();
        const state = this.deviceRow === null ? null : await store.getSyncState(this.deviceRow.id);
        this.demoBand = this.createDemoBand(state?.newestSampleT ?? null);
      }
      return this.demoBand;
    }
    if (this.bleTransport === null) this.bleTransport = new BleManagerTransport();
    return this.bleTransport;
  }

  private async dropConnection(): Promise<void> {
    const conn = this.conn;
    this.conn = null;
    this.streams.detach();
    if (conn === null) return;
    try {
      await conn.session.close();
      await conn.transport.disconnect();
    } catch {
      // the link is already gone
    }
  }

  /** iOS would wake the app for every packet of an idle link, and a held link hides the band from the smart wake connection. */
  private async releaseIdleLink(): Promise<void> {
    if (!isIos() || this.snapshot.settings.dataSource !== 'band' || this.linkInUse()) return;
    await this.exclusive(async () => {
      if (this.linkInUse() || this.conn === null || AppState.currentState !== 'background') return;
      await this.dropConnection();
      this.setConnection('disconnected');
      this.smartWake.rearm();
    });
  }

  /** Call it inside the exclusive queue, so a slow link is never set after a transfer asked for a fast one. */
  private async matchLinkSpeed(): Promise<void> {
    const conn = this.conn;
    if (conn === null || !conn.session.isConnected) return;
    await conn.transport.setTransferSpeed?.(this.linkInUse());
  }

  private settleLinkSpeed(): void {
    void this.exclusive(() => this.matchLinkSpeed()).catch(() => undefined);
  }

  private linkInUse(): boolean {
    return this.syncRun !== null || this.wakeRuns > 0 || this.bandTaken();
  }

  private bandTaken(): boolean {
    return this.liveAbort !== null || this.ecgAbort !== null || this.streams.active().length > 0 || this.streams.bandRequested();
  }

  private syncFacts(): SyncFacts {
    return {
      source: this.snapshot.settings.dataSource,
      bleId: this.deviceRow?.bleId ?? null,
      pairAgain: this.snapshot.backup.pairAgain,
      hasStartDate: (this.deviceRow?.ownerSince ?? null) !== null,
      lastSyncAt: this.lastSyncAt,
      busy: this.linkInUse() || this.workoutSession() !== null,
      nowS: nowSeconds(),
    };
  }

  private async reachProblem(bleId: string): Promise<ReachProblem | null> {
    const transport = await this.transportFor('band');
    return transport instanceof BleManagerTransport ? transport.reach(bleId) : null;
  }

  private async foregroundSync(): Promise<void> {
    if (this.app === null || !foregroundSyncDue(this.syncFacts(), this.foregroundTryAt)) return;
    this.foregroundTryAt = nowSeconds();
    const bleId = this.deviceRow?.bleId;
    if (bleId === undefined || (await this.reachProblem(bleId).catch((): ReachProblem => 'bluetooth-off')) !== null || this.linkInUse()) return;
    await this.startSync(new QuietRun('opened'));
  }

  private async noteAttempt(attempt: SyncAttempt | null): Promise<void> {
    if (attempt === null || this.app === null || this.snapshot.settings.dataSource !== 'band') return;
    this.syncLog = appendAttempt(this.syncLog, attempt, nowSeconds());
    this.refreshBackgroundView();
    await this.app.store.setSetting(SYNC_LOG_KEY, serializeSyncLog(this.syncLog)).catch(() => undefined);
  }

  /** What the wearer asks for goes before a sync nobody asked for. */
  private async yieldQuietSync(): Promise<void> {
    if (this.quietRun?.isSilent !== true) return;
    this.quietRun.abort();
    await this.syncRun;
  }

  private readonly background = new BackgroundSyncRunner({
    enabled: () => this.backgroundJobs.available() && backgroundSyncOn(this.snapshot.userData.backgroundSync),
    facts: () => (this.app === null ? null : this.syncFacts()),
    reach: (bleId) => this.reachProblem(bleId),
    sync: async (signal) => {
      if (this.linkInUse()) return { result: 'busy', samples: 0 };
      const quiet = new QuietRun(this.backgroundTrigger, signal);
      await this.startSync(quiet);
      return { result: quiet.result, samples: quiet.samples };
    },
    settle: async () => {
      await this.healthConnectRun;
      await this.notificationChain;
      await this.widgetChain;
      await this.checkForUpdate();
    },
    state: () => this.backgroundState,
    save: async (state) => {
      this.backgroundState = state;
      this.refreshBackgroundView();
      this.planNextBackground();
      await this.requireApp().store.setSetting(BACKGROUND_SYNC_KEY, serializeBackgroundSync(state));
    },
    notBefore: (atS) => this.backgroundJobs.notBefore(atS),
    onStop: (stop) => this.backgroundJobs.onStop(stop),
    overran: async () => {
      if (AppState.currentState === 'active') return;
      await this.dropConnection();
      this.setConnection('disconnected');
    },
    nowS: nowSeconds,
  });

  backgroundSync = async (trigger: BackgroundTrigger = 'background'): Promise<void> => {
    const held = this.conn?.session.isConnected === true;
    await this.noteTimeZone().catch(() => undefined);
    this.backgroundTrigger = trigger;
    const outcome = await this.background.run();
    if (outcome.kind === 'skipped') await this.noteAttempt(attemptOf(outcome, nowSeconds(), 0, trigger));
    if (isIos()) {
      await this.releaseIdleLink();
      return;
    }
    if (held || this.conn === null) return;
    await this.exclusive(async () => {
      if (this.conn === null || this.linkInUse() || AppState.currentState === 'active') return;
      await this.dropConnection();
      this.setConnection('disconnected');
    });
  };

  private refreshBackgroundView(): void {
    this.patch({
      backgroundSync: backgroundView({
        available: this.backgroundJobs.available(),
        on: backgroundSyncOn(this.snapshot.userData.backgroundSync),
        state: this.backgroundState,
        nativeSkip: this.backgroundJobs.lastSkip(),
        unrestrictedBattery: this.backgroundJobs.unrestrictedBattery(),
        log: this.syncLog,
      }),
    });
  }

  private applyPhoneBuzz(): void {
    if (!this.phoneBuzz.available()) return;
    const { userData, settings, backup } = this.snapshot;
    const address = bandToBuzz(settings.dataSource, this.deviceRow?.bleId ?? null, backup.pairAgain);
    pushPhoneBuzz(this.phoneBuzz, userData.phoneBuzz, userData.notifications, address === null ? null : { address, messages: phoneBuzzMessages() });
  }

  private applyBackgroundSchedule(): void {
    if (this.backgroundJobs.available()) {
      if (this.wantsBackground()) {
        this.backgroundJobs.schedule(BACKGROUND_INTERVAL_MIN);
        this.planNextBackground();
      } else this.backgroundJobs.cancel();
    }
    this.refreshBackgroundView();
  }

  private wantsBackground(): boolean {
    const { userData, settings, backup } = this.snapshot;
    return wantsBackgroundSync(backgroundSyncOn(userData.backgroundSync), settings.dataSource, this.deviceRow?.bleId ?? null, backup.pairAgain);
  }

  /** An iPhone is asked per run when to wake the app next; Android plans its own runs. */
  private planNextBackground(): void {
    const bleId = this.deviceRow?.bleId ?? null;
    if (bleId === null || !this.backgroundJobs.available() || !this.wantsBackground()) return;
    this.backgroundJobs.planNext(nextSyncAt(this.backgroundState, this.lastSyncAt, nowSeconds()), bleId);
  }

  /** A band that can be reached again, or a wearer who turns this on, ends the wait after failures. */
  private async forgetBackgroundFailures(): Promise<void> {
    if (this.backgroundState.failures === 0) return;
    this.backgroundState = { ...this.backgroundState, failures: 0 };
    this.backgroundJobs.notBefore(null);
    this.refreshBackgroundView();
    await this.requireApp().store.setSetting(BACKGROUND_SYNC_KEY, serializeBackgroundSync(this.backgroundState));
  }

  private readonly backgroundActionSet: BackgroundSyncActions = {
    set: async (on: boolean) => {
      if (on) await this.forgetBackgroundFailures().catch(() => undefined);
      return this.updateUserData({ backgroundSync: on });
    },
    openBatterySettings: () => this.backgroundJobs.openBatterySettings(),
    checkBand: async () => {
      const transport = await this.transportFor('band');
      const checks = transport instanceof BleManagerTransport ? await transport.checks(this.deviceRow?.bleId ?? null) : { permission: true, bluetoothOn: null, paired: null };
      const problem = !checks.permission ? 'no-permission' : checks.bluetoothOn === false ? 'bluetooth-off' : checks.paired === false ? 'not-bonded' : null;
      return { ...checks, unrestrictedBattery: this.backgroundJobs.unrestrictedBattery(), problem };
    },
  };

  private async openConnection(bleId: string, ownerSinceUnix: number | null): Promise<Connection> {
    const { store } = this.requireApp();
    const source = this.snapshot.settings.dataSource;
    const existing = (await store.listDevices()).find((row) => row.bleId === bleId) ?? null;
    const ownerSince = ownerSinceUnix ?? existing?.ownerSince ?? null;
    if (source === 'band' && ownerSince === null) throw new AppError('error.ownerSinceMissing');
    this.setConnection('connecting');
    const transport = await this.transportFor(source);
    let opened: Session | null = null;
    try {
      await transport.connect(bleId);
      if ((await transport.bond()) === 'refused') throw new BleError('bond-refused');
      const info = await readDeviceInformation(transport);
      const afterRestore = this.snapshot.backup.pairAgain && source === 'band';
      const known = existing ?? (afterRestore ? await adoptRestoredBand(store, { bleId, serial: info.serial, model: toModel(info.model) }) : null);
      const logged = loggedTransport(transport);
      const session = new Session(logged, { now: () => Date.now(), ...(isIos() && source === 'band' ? { helloTimeoutMs: IOS_PAIRING_WAIT_MS } : {}) });
      opened = session;
      session.onPacket((packet, raw) => {
        packetLog.record('rx', describePacket(packet), raw);
        this.streams.onPacket(session, packet);
      });
      const hello = await session.open();
      const row = await store.upsertDevice({
        bleId,
        name: source === 'demo' ? 'WHOOP SIM' : (info.model ?? known?.name ?? null),
        model: toModel(info.model) ?? known?.model ?? null,
        firmware: formatFirmware(hello.firmware),
        serial: info.serial ?? known?.serial ?? null,
        ownerSince: afterRestore ? ownerSinceAfter(ownerSince, known?.ownerSince ?? null) : ownerSince,
        configSnapshot: known?.configSnapshot ?? null,
      });
      this.deviceRow = row;
      if (row.ownerSince !== null) {
        const ownerSinceIso = ownerSinceToIsoDate(row.ownerSince, deviceTzOffsetS(new Date()));
        this.patch({ settings: { ...this.snapshot.settings, ownerSince: ownerSinceIso } });
      }
      session.onDisconnect(() => {
        if (this.conn?.session === session) this.conn = null;
        this.connection = 'disconnected';
        this.patchDevice();
      });
      const conn: Connection = { transport: logged, session, deviceId: row.id, heldChunk: null, released: false };
      this.conn = conn;
      if ((await store.getSetting(ecgCleanupKey(row.id))) === '1' && (await stopEcg(session))) {
        await store.setSetting(ecgCleanupKey(row.id), '');
      }
      await this.streams.attach(conn);
      this.battery = await session.battery().catch(() => hello.batteryPercent);
      await this.signals.atConnection(store, bleId, transport);
      this.setConnection('connected');
      return conn;
    } catch (error) {
      this.conn = null;
      await opened?.close();
      try {
        await transport.disconnect();
      } catch {
        // nothing to clean up
      }
      this.setConnection('disconnected');
      throw error;
    }
  }

  private async ensureConnection(): Promise<Connection> {
    if (this.conn !== null && this.conn.session.isConnected) return this.conn;
    await this.dropConnection();
    const bleId = await this.activeBleId();
    if (bleId === null) throw new AppError('error.noBandPaired');
    if (this.snapshot.backup.pairAgain && this.snapshot.settings.dataSource === 'band') throw new AppError('error.bandPairAgain');
    const ownerSince =
      this.deviceRow === null && this.snapshot.settings.dataSource === 'demo'
        ? (ownerSinceToUnix(isoDaysAgo(nowSeconds(), DEMO_OWNER_SINCE_DAYS, deviceTzOffsetS(new Date())), deviceTzOffsetS(new Date())))
        : null;
    const firmwareBefore = this.deviceRow?.bleId === bleId ? this.deviceRow.firmware : null;
    const conn = await this.openConnection(bleId, ownerSince);
    if (needsLockProbe(this.lockState, firmwareBefore, this.deviceRow?.firmware ?? null)) await this.probe(conn);
    else await this.readLockDetail(conn);
    await this.takeHello(conn);
    return conn;
  }

  private async takeHello(conn: Connection): Promise<void> {
    const hello = conn.session.hello;
    if (hello === null) return;
    const at = nowSeconds();
    this.bandHello = bandHelloOf(hello, at);
    const tracked = trackHeartRateBroadcast(this.hrBroadcast, hello, at);
    if (tracked === null || tracked === this.hrBroadcast) this.patchDevice();
    else await this.storeHrBroadcast(conn.deviceId, tracked);
  }

  private async readLockDetail(conn: Connection): Promise<void> {
    try {
      const status = await conn.session.helloStatus();
      if (status.kind === 'noReply') return;
      this.lockDetail =
        status.kind === 'reply'
          ? lockDetailOf(status.hello)
          : { helloSupported: false, helloLocked: null, certRemainingS: null };
      this.patchDevice();
    } catch {
      // the next connection tries again
    }
  }

  private async probe(conn: Connection): Promise<void> {
    this.patch({ syncProgress: this.progressView('probing', 0, null, 0, 0) });
    try {
      const result = await probeLock(conn.session);
      conn.heldChunk = result.heldChunk;
      conn.released = result.sawHistory;
      this.lockState = result.state;
      this.lockDetail = { helloSupported: result.helloSupported, helloLocked: result.helloLocked, lockUninitialized: result.lockUninitialized, certRemainingS: result.certRemainingS };
      await this.requireApp().store.setSetting(this.lockKey(conn.deviceId), result.state);
      this.backlogPages = result.pagesBehind;
    } finally {
      this.patch({ syncProgress: null });
      this.patchDevice();
    }
  }

  private progressView(
    phase: SyncProgressView['phase'],
    chunks: number,
    percent: number | null,
    daysDone: number,
    daysTotal: number,
  ): SyncProgressView {
    return { phase, chunks, percent, daysDone, daysTotal };
  }

  sync = (): Promise<void> => {
    if (this.syncRun !== null) {
      this.quietRun?.show();
      return this.syncRun;
    }
    if (this.streams.hasOwner('developer')) {
      this.fail(new AppError('error.syncStreamsOn'));
      return Promise.resolve();
    }
    return this.startSync(null);
  };

  private startSync(quiet: QuietRun | null): Promise<void> {
    this.quietRun = quiet;
    const run = this.exclusive(() => this.runSync(quiet)).then(
      () => {
        if (quiet?.result === 'busy') return;
        if (this.snapshot.healthConnect.state.afterBandSync && this.snapshot.settings.dataSource === 'band') void this.syncHealthConnect();
      },
      () => undefined,
    ).finally(() => {
      this.syncRun = null;
      this.quietRun = null;
      void this.beginLive(true);
      this.settleLinkSpeed();
      void this.releaseIdleLink();
      void this.loadBuzz.check(this.loadBuzz.todayLoad());
    });
    this.syncRun = run;
    return run;
  }

  private async runSync(quiet: QuietRun | null): Promise<void> {
    if (quiet?.isSilent === true && (quiet.signal.aborted || this.bandTaken())) {
      quiet.result = 'busy';
      return;
    }
    quiet?.begin();
    await this.stopLiveInternal();
    const { store } = this.requireApp();
    let failed = false;
    let saved = 0;
    let runResult: RunResult = 'failed';
    try {
      if (quiet?.isSilent !== true) {
        this.lastSyncCounts = null;
        this.patch({ notice: null });
      }
      this.patch({ syncProgress: this.progressView('connecting', 0, null, 0, 0) });
      await this.requireOwnerSince();
      const conn = await this.ensureConnection();
      await this.matchLinkSpeed();
      const deviceId = conn.deviceId;
      await this.setClockBeforeSync(conn);
      await repairFutureDates(store, deviceId, nowSeconds(), () => this.recompute(deviceId, null));
      const earliest = await earliestNewHistory(store, deviceId);
      const since = earliest === null ? null : earliest - INCREMENTAL_RECOMPUTE_BACK_S;
      let backlogRecords: number | null = null;
      const pages: TransferPages = { total: null, newestOnBandS: null, firstSampleS: null };
      try {
        const range = await conn.session.dataRange();
        this.backlogPages = range.pagesBehind;
        pages.total = range.pagesBehind;
        pages.newestOnBandS = range.newestUnix;
        backlogRecords = range.pagesBehind === null ? null : range.pagesBehind * RECORDS_PER_PAGE;
      } catch {
        backlogRecords = null;
      }
      this.setConnection('syncing');
      const startedAt = Date.now();
      this.patch({ syncProgress: this.progressView('transfer', 0, 0, 0, 0) });
      await markRecomputeOwed(store, deviceId, since ?? 0);
      const seeded = await this.seedDemoBacklog(deviceId, conn, backlogRecords, pages, quiet?.signal);
      const result = await syncHistory(conn.session, store, {
        deviceId,
        heldChunk: conn.heldChunk,
        onHeldStored: () => {
          conn.heldChunk = null;
        },
        signal: quiet?.signal,
        released: conn.released,
        compressChunk: nativeChunkCompressor,
        onProgress: (progress) => this.onTransferProgress(progress, backlogRecords, pages, seeded.records),
      });
      const transferMs = Date.now() - startedAt;
      saved = result.samples + seeded.samples;
      this.lastSyncCounts = { saved, discarded: result.discardedBeforeOwner + seeded.discardedBeforeOwner };
      conn.released = conn.released || result.chunks > 0;
      this.lockDetail = (conn.session.hello === null ? null : lockDetailOf(conn.session.hello)) ?? this.lockDetail;
      const lockState = lockAfterSync(this.lockState, result);
      if (lockState !== this.lockState) {
        this.lockState = lockState;
        await store.setSetting(this.lockKey(deviceId), lockState);
      }
      if (result.stoppedBy === 'complete') this.backlogPages = 0;
      const computeStarted = Date.now();
      await this.recompute(deviceId, since, { newFrom: earliest });
      await this.syncAlarm(conn);
      await this.pruneRaw();
      await this.loadBandReports(deviceId);
      if (result.signalRange !== null) {
        await this.afterSignalsFor(deviceId, result.signalRange, conn.session.clockOffsetS() ?? 0).catch((error: unknown) => {
          this.fail(error);
        });
      }
      await this.backfillEcgMovement(deviceId, conn.session.clockOffsetS() ?? 0);
      await this.reanalyseMotion(deviceId, conn.session.clockOffsetS() ?? 0);
      const computeMs = Date.now() - computeStarted;
      const after = await store.getSyncState(deviceId);
      this.lastSyncAt = after?.lastSyncAt ?? this.lastSyncAt;
      this.lastSyncUnwatched = quiet !== null && AppState.currentState !== 'active';
      this.lastTimings = { transferMs, computeMs, samples: saved, chunks: result.chunks };
      if (__DEV__) console.log(`openhoop sync timings: ${JSON.stringify(this.lastTimings)}`);
      const syncBattery = conn.session.isConnected ? await conn.session.battery().catch(() => null) : null;
      if (syncBattery !== null) this.battery = syncBattery;
      await this.rememberSyncBattery(store, deviceId, syncBattery);
      if (result.storeError !== undefined) throw result.storeError;
      if (result.stoppedBy === 'disconnect') throw new AppError('error.disconnected');
      if (result.stoppedBy === 'idle' && result.chunks === 0) throw new AppError(result.lockUninitialized ? 'sync.stop.lockNotReady' : 'sync.stop.idle');
      const stopNotice = STOP_NOTICES[result.stoppedBy];
      if (stopNotice !== undefined) throw new AppError(stopNotice);
      runResult = resultOfStop(result.stoppedBy);
      await this.forgetBackgroundFailures();
      await this.tellSkippedHistory();
    } catch (error) {
      const silent = quiet?.isSilent === true;
      const appError = silent ? toAppError(error) : this.fail(error);
      runResult = resultOfFailure(appError.key, saved);
      failed = !silent && !this.quietSync && this.snapshot.settings.dataSource === 'band' && !SYNC_FAILURES_NOT_ALERTED.has(appError.key);
      throw appError;
    } finally {
      if (quiet !== null) {
        quiet.result = runResult;
        quiet.samples = saved;
      }
      const trigger: SyncTrigger = quiet?.trigger ?? (this.quietSync ? 'smart-wake' : 'manual');
      void this.noteAttempt({ at: nowSeconds(), trigger, result: runResult, reason: null, samples: saved });
      this.planNextBackground();
      void this.refreshNotifications({ syncFailed: failed });
      void this.refreshWidgets();
      if (this.connection === 'syncing') this.connection = this.conn?.session.isConnected === true ? 'connected' : 'disconnected';
      this.patch({ syncProgress: null });
      this.patchDevice();
    }
  }

  private async tellSkippedHistory(): Promise<void> {
    const deviceId = this.deviceRow?.id;
    if (this.app === null || deviceId === undefined || AppState.currentState === 'background') return;
    const news = await takeSkippedNews(this.app.store, deviceId).catch(() => false);
    if (news) this.patch({ notice: { key: 'sync.skippedDamaged' } });
  }

  /** The demo band hands its backlog over directly; only its newest hour goes through a normal sync. */
  private async seedDemoBacklog(
    deviceId: number,
    conn: Connection,
    backlogRecords: number | null,
    pages: TransferPages,
    signal: AbortSignal | undefined,
  ): Promise<SeedResult> {
    const band = this.demoBand;
    if (band === null || this.snapshot.settings.dataSource !== 'demo' || !clockTrusted(conn.session.clockOffsetS())) return NOTHING_SEEDED;
    const seeded = await seedHistory(band, this.requireApp().store, {
      deviceId,
      keepRecords: DEMO_WIRED_RECORDS,
      nowS: nowSeconds(),
      signal,
      onProgress: ({ records, firstSampleT }) => {
        pages.firstSampleS ??= firstSampleT;
        const progress: SyncProgress = { chunks: 0, frames: records, samples: records, discardedBeforeOwner: 0, unknownFrames: 0, newestSampleT: null };
        this.onTransferProgress(progress, backlogRecords, pages, 0);
      },
    });
    pages.firstSampleS ??= seeded.firstSampleT;
    return seeded;
  }

  private async requireOwnerSince(): Promise<void> {
    if (this.snapshot.settings.dataSource !== 'band') return;
    const bleId = await this.activeBleId();
    if (bleId === null) return;
    const row = (await this.requireApp().store.listDevices()).find((device) => device.bleId === bleId) ?? null;
    if (row !== null && row.ownerSince === null) throw new AppError('error.ownerSinceMissing');
  }

  private onTransferProgress(progress: SyncProgress, backlogRecords: number | null, pages: TransferPages, seeded: number): void {
    if (pages.firstSampleS === null && progress.newestSampleT !== null) pages.firstSampleS = progress.newestSampleT;
    const now = Date.now();
    if (now - this.lastProgressAt < PROGRESS_INTERVAL_MS) return;
    this.lastProgressAt = now;
    const processed = seeded + progress.frames + progress.discardedBeforeOwner;
    const percent =
      backlogRecords === null || backlogRecords === 0 ? null : Math.min(99, Math.floor((processed / backlogRecords) * 100));
    this.patch({
      syncProgress: {
        ...this.progressView('transfer', progress.chunks, percent, 0, 0),
        pagesRead: pagesRead(processed, pages.total),
        pagesTotal: pages.total,
        historyDays: historyDays(pages.firstSampleS, pages.newestOnBandS ?? nowSeconds()),
      },
    });
  }

  /** `newFrom` is the first moment that can have new readings. The days before it are only calculated again if something else about them changed. */
  private async recompute(deviceId: number, asked: number | null, options: { newFrom?: number | null; onProgress?: (done: number, total: number) => void; choices?: AlgoChoices } = {}): Promise<void> {
    const { newFrom = null, onProgress, choices } = options;
    const { store } = this.requireApp();
    await this.noteTimeZone();
    let owed = await markRecomputeOwed(store, deviceId, asked ?? 0);
    const since = owed.from === 0 ? null : owed.from;
    this.patch({ syncProgress: this.progressView('compute', this.snapshot.syncProgress?.chunks ?? 0, null, 0, 0) });
    const raised = await this.refreshObservedMax(deviceId, since);
    const from = raised && (choices ?? this.snapshot.algoChoices).maxHr === CANDIDATE_ALGO.maxHr ? null : since;
    if (from === null && since !== null) owed = await markRecomputeOwed(store, deviceId, 0);
    await recomputeDays(
      store,
      {
        deviceId,
        from: from ?? 0,
        // Older work that is still owed starts further back, and then nothing is known about the days in between.
        ...(newFrom !== null && from === asked ? { newFrom } : {}),
        to: Number.MAX_SAFE_INTEGER,
        nowS: nowSeconds(),
        profile: this.analyticsProfile(),
        tzOffsetS: deviceTzOffsetS(new Date()),
        choices,
      },
      onProgress,
    );
    await this.refreshActivityMetrics(deviceId, from, choices);
    await clearOwedRecompute(store, deviceId, owed);
    await this.refreshDays();
  }

  scan = async (): Promise<DiscoveredBand[]> => {
    try {
      const source = this.snapshot.settings.dataSource;
      const transport = await this.transportFor(source);
      const found = await transport.scan(SCAN_MS);
      this.signals.noteScan(found);
      return found.map((device) => ({ id: device.id, name: device.name ?? device.id, rssi: device.rssi ?? 0 }));
    } catch (error) {
      throw toAppError(error);
    }
  };

  pair = (bandId: string, ownerSince: string): Promise<void> =>
    this.exclusive(async () => {
      const tz = deviceTzOffsetS(new Date());
      const ownerSinceUnix = ownerSinceToUnix(ownerSince, tz);
      if (ownerSinceUnix === null) throw new AppError('pairing.sinceInvalid');
      const { store } = this.requireApp();
      await this.endLive();
      await this.dropConnection();
      await this.signals.atPairing(store, bandId);
      try {
        const conn = await this.openConnection(bandId, ownerSinceUnix);
        await forgetHistoryProof(store.driver, conn.deviceId);
        if (this.snapshot.settings.dataSource === 'band') {
          await store.setSetting(SETTING_KEYS.bandBleId, bandId);
          await store.setSetting(PAIR_AGAIN_KEY, '');
          await store.setSetting(START_FROM_FILE_KEY, '');
        }
        await this.loadActiveDevice();
        await this.probe(conn);
        await this.takeHello(conn);
        await this.matchLinkSpeed();
      } catch (error) {
        throw toAppError(error);
      }
    });

  /** Keeps the band's row and history, so pairing it again shows every day it already counted. */
  unpairBand = async (): Promise<UnpairResult | null> => {
    try {
      const { store } = this.requireApp();
      const bleId = this.snapshot.settings.dataSource === 'band' ? await this.activeBleId() : null;
      if (bleId === null || this.snapshot.backup.pairAgain) throw new AppError('error.noBandPaired');
      await this.endLive();
      await this.streams.releaseAll();
      const { outcome, alarmCleared } = await this.exclusive(async () => {
        let cleared = this.snapshot.alarm.armed === null;
        if (!cleared) {
          const live = await this.ensureConnection().catch(() => null);
          cleared = live !== null && (await cancelAlarm(live.session).then(() => true, () => false));
        }
        await this.dropConnection();
        this.setConnection('disconnected');
        if (cleared && this.deviceRow !== null) await store.setSetting(armedAlarmKey(this.deviceRow.id), '');
        await store.setSetting(PAIR_AGAIN_KEY, '1');
        const transport = await this.transportFor('band');
        const forgot = transport instanceof BleManagerTransport ? await transport.forgetBond(bleId) : 'settings';
        return { outcome: forgot, alarmCleared: cleared };
      });
      this.smartWake.cancel();
      if (alarmCleared) this.patchAlarm({ armed: null, problem: null });
      this.patchBackup({ pairAgain: true });
      this.applyBackgroundSchedule();
      this.applyPhoneBuzz();
      void this.refreshNotifications();
      return { bond: outcome, alarmStillSet: !alarmCleared };
    } catch (error) {
      this.fail(error);
      return null;
    }
  };

  private patchBackup(change: Partial<BackupView>): void {
    this.patch({ backup: { ...this.snapshot.backup, ...change } });
  }

  private publishKept(): void {
    try {
      this.patchBackup({ kept: keptOn(keptShelf()) });
    } catch {
      this.patchBackup({ kept: [] });
    }
  }

  private readonly backupFlow: BackupActions = new BackupFlow(
    phoneBackupHost({
      app: () => this.app,
      exclusive: (task) => this.exclusive(task),
      settle: async () => {
        await this.endLive();
        await this.streams.releaseAll();
      },
      quiesce: () => this.dropConnection(),
      closed: () => {
        this.undos.clear();
        this.app = null;
      },
      reopened: (app) => {
        this.app = app;
      },
      publish: (change) => {
        this.patchBackup(change);
        if (change.lastCopy !== undefined || change.reminder !== undefined) void this.refreshNotifications();
      },
    }),
  );

  private async stopLiveInternal(): Promise<void> {
    const abort = this.liveAbort;
    if (abort === null) return;
    abort.abort();
    try {
      await this.liveRun;
    } catch {
      // the recorder already reported its failure through the live state
    }
  }

  private forgetLiveWish(): void {
    if (this.liveWish !== null && this.liveWish.timer !== null) clearTimeout(this.liveWish.timer);
    this.liveWish = null;
  }

  private async endLive(): Promise<void> {
    this.forgetLiveWish();
    await this.stopLiveInternal();
    this.patch({ live: IDLE_LIVE });
  }

  startLive = async (): Promise<void> => {
    this.forgetLiveWish();
    const wish: LiveWish = { retryMs: LIVE_RETRY_MS, timer: null };
    this.liveWish = wish;
    await this.yieldQuietSync();
    if (this.liveWish !== wish) return;
    if (this.syncRun !== null) this.patch({ live: WAITING_LIVE });
    else await this.beginLive(false);
  };

  /** Live goes on until the wearer ends it: after a sync, or once a lost band is back, it starts again without a notice. */
  private async beginLive(silent: boolean): Promise<void> {
    const wish = this.liveWish;
    if (wish === null || this.liveAbort !== null || this.syncRun !== null) return;
    if (wish.timer !== null) clearTimeout(wish.timer);
    wish.timer = null;
    if (silent && this.ecgAbort !== null) {
      this.planLive(wish);
      return;
    }
    const abort = new AbortController();
    this.liveAbort = abort;
    try {
      if (silent && !(await this.liveReachable())) {
        this.liveEnded(abort);
        return;
      }
      const conn = await this.exclusive(async () => {
        if (abort.signal.aborted) return null;
        const opened = await this.ensureConnection();
        await this.matchLinkSpeed();
        return opened;
      });
      if (conn === null || abort.signal.aborted) {
        this.liveEnded(abort);
        return;
      }
      const { store } = this.requireApp();
      this.patch({ live: { ...IDLE_LIVE, active: true } });
      this.liveRun = recordHeartRate(conn.transport, store, {
        deviceId: conn.deviceId,
        signal: abort.signal,
        broadcast: this.liveBroadcast(conn),
        bandStream: this.lockState === 'locked' ? undefined : conn.session,
        onWriteError: (error) => this.fail(error),
        onBeat: (heartRate, rrMs) => {
          if (this.liveWish !== null) this.liveWish.retryMs = LIVE_RETRY_MS;
          this.patch({ live: nextLive(this.snapshot.live, heartRate, rrMs, Date.now()) });
        },
      }).then(
        () => undefined,
        (error: unknown) => {
          if (!silent) this.fail(error);
        },
      );
      void this.liveRun.then(() => this.liveEnded(abort));
    } catch (error) {
      const { key } = silent || abort.signal.aborted ? toAppError(error) : this.fail(error);
      if (!abort.signal.aborted && LIVE_NEEDS_WEARER.has(key)) this.forgetLiveWish();
      this.liveEnded(abort);
    }
  }

  private async liveReachable(): Promise<boolean> {
    const bleId = this.deviceRow?.bleId;
    // The demo band does not use the phone's Bluetooth, so that says nothing about it.
    if (bleId === undefined || this.snapshot.settings.dataSource !== 'band') return true;
    const problem = await this.reachProblem(bleId).catch((): ReachProblem => 'bluetooth-off');
    if (problem !== null && problem !== 'bluetooth-off') this.forgetLiveWish();
    return problem === null;
  }

  private liveEnded(abort: AbortController): void {
    this.liveAbort = null;
    const wish = this.liveWish;
    this.patch({ live: wish === null ? IDLE_LIVE : WAITING_LIVE });
    this.settleLinkSpeed();
    if (wish === null || this.syncRun !== null) return;
    if (abort.signal.aborted) void this.beginLive(true);
    else this.planLive(wish);
  }

  private planLive(wish: LiveWish): void {
    wish.timer = setTimeout(() => {
      wish.timer = null;
      void this.beginLive(true);
    }, wish.retryMs);
    wish.retryMs = Math.min(wish.retryMs * 2, LIVE_RETRY_MAX_MS);
  }

  private liveBroadcast(conn: Connection): HeartRateBroadcast | undefined {
    const plan = liveBroadcastPlan(this.hrBroadcast);
    if (plan === 'leave') return undefined;
    return {
      switchOn: () => setHeartRateProfile(conn.session, true),
      switchOff: async () => {
        if (plan === 'keep-on') return;
        try {
          await setHeartRateProfile(conn.session, false);
        } catch (error) {
          await this.saveHrBroadcast(conn.deviceId, true);
          throw error;
        }
      },
    };
  }

  private async saveHrBroadcast(deviceId: number, on: boolean): Promise<void> {
    await this.storeHrBroadcast(deviceId, { on, at: nowSeconds() });
  }

  private async storeHrBroadcast(deviceId: number, state: HrBroadcastState): Promise<void> {
    await this.requireApp().store.setSetting(hrBroadcastKey(deviceId), serializeHrBroadcast(state));
    this.hrBroadcast = state;
    this.patchDevice();
  }

  reportLiveLoad = (dayLoad: number | null): void => {
    if (this.liveAbort === null) return;
    const value = this.loadBuzz.live(dayLoad);
    if ((this.snapshot.live.dayLoad ?? null) !== value) this.patch({ live: { ...this.snapshot.live, dayLoad: value } });
  };

  readBandConfig = async (): Promise<void> => {
    await this.yieldQuietSync();
    if (this.syncRun !== null || this.liveAbort !== null) {
      this.fail(new AppError('error.bandConfigBusy'));
      return;
    }
    try {
      await this.exclusive(async () => {
        const conn = await this.ensureConnection();
        const flags = await readKeys(conn.session, 'featureFlags');
        const config = await readKeys(conn.session, 'deviceConfig');
        if (flags.length + config.length === 0) throw new AppError('error.bandConfigEmpty');
        const fresh = buildSnapshot(nowSeconds(), this.snapshot.settings.dataSource, flags, config);
        const previous = parseBandConfig(this.deviceRow?.configSnapshot ?? null);
        await this.storeConfigSnapshot(serializeSnapshot(carryOver(previous.status === 'ok' ? previous.snapshot : null, fresh)));
      });
    } catch (error) {
      this.fail(error);
    }
  };

  private async storeConfigSnapshot(json: string): Promise<void> {
    const row = this.deviceRow;
    if (row === null) throw new AppError('error.noBandPaired');
    this.deviceRow = await this.requireApp().store.upsertDevice({
      bleId: row.bleId,
      name: row.name,
      model: row.model,
      firmware: row.firmware,
      serial: row.serial,
      ownerSince: row.ownerSince,
      configSnapshot: json,
    });
    this.patchDevice();
  }

  private async onBand(task: (conn: Connection) => Promise<void>, blockDuringLive: boolean): Promise<boolean> {
    await this.yieldQuietSync();
    if (this.syncRun !== null || (blockDuringLive && this.liveAbort !== null)) {
      this.fail(new AppError('error.bandBusy'));
      return false;
    }
    try {
      await this.exclusive(async () => {
        try {
          await task(await this.ensureConnection());
        } finally {
          await this.matchLinkSpeed();
        }
      });
      return true;
    } catch (error) {
      if (error instanceof AlarmError) this.patch({ notice: alarmProblem(error) });
      else this.fail(error instanceof ConfigWriteError ? new AppError(error.reason === 'not-writable' ? 'error.configNotWritable' : 'error.configNotApplied') : error);
      return false;
    }
  }

  private async syncAlarm(conn: Connection): Promise<void> {
    const { store } = this.requireApp();
    if (conn.session.isConnected) {
      try {
        await this.applyAlarm(conn);
      } catch (error) {
        this.patchAlarm({ problem: alarmProblem(error) });
      }
    }
    this.patchAlarm({ events: await recentAlarmEvents(store, conn.deviceId) });
  }

  private async applyAlarm(conn: Connection): Promise<void> {
    const { store } = this.requireApp();
    const { plan, armed } = this.snapshot.alarm;
    const task = alarmTask(plan, armed, new Date(), this.alarmOverrides());
    if (task.kind === 'arm') {
      const attempt: ArmedAlarm = { wakeAt: task.wakeAt, armedAt: nowSeconds(), confirmed: false, rangEarlyAt: null };
      await store.setSetting(armedAlarmKey(conn.deviceId), serializeArmedAlarm(attempt));
      this.patchAlarm({ armed: attempt });
      const reading = await armAlarm(conn.session, task.wakeAt, nowSeconds());
      const next: ArmedAlarm = { wakeAt: reading.wakeAt, armedAt: nowSeconds(), confirmed: true, rangEarlyAt: null };
      await store.setSetting(armedAlarmKey(conn.deviceId), serializeArmedAlarm(next));
      this.patchAlarm({ armed: next, problem: null });
    } else if (task.kind === 'cancel') {
      await cancelAlarm(conn.session);
      await store.setSetting(armedAlarmKey(conn.deviceId), '');
      this.patchAlarm({ armed: null, problem: null });
    } else {
      this.patchAlarm({ problem: null });
    }
    this.scheduleSmartWake();
  }

  private alarmOverrides(): readonly WakeOverride[] {
    return planOverrides(this.snapshot.alarm.plan, alarmWakeOverrides(this.snapshot.userData));
  }

  private plannerWakeMinutes(plan: AlarmPlan, now: Date): number | null {
    const { days } = this.snapshot;
    return plannerWake(typicalWake(days, days.length - 1)?.minutes ?? null, plan, now, this.alarmOverrides())?.minutes ?? null;
  }

  private async followAlarmWindDown(before: number | null, after: number | null, now: Date): Promise<void> {
    const current = this.snapshot.userData.windDown;
    const moved = followWakeChange(current, before, after, now);
    if (moved !== current) await this.updateUserData({ windDown: moved });
  }

  private reapplyAlarm = async (): Promise<void> => {
    const { plan, armed } = this.snapshot.alarm;
    if ((!plan.enabled && armed === null) || this.syncRun !== null || this.app === null) return;
    try {
      await this.exclusive(async () => this.applyAlarm(await this.ensureConnection()));
    } catch (error) {
      this.patchAlarm({ problem: alarmProblem(error) });
    }
  };

  private smartAlarm(): { plan: AlarmPlan & { mode: 'goal' | 'window' }; live: ArmedAlarm } | null {
    const { plan, armed } = this.snapshot.alarm;
    const live = confirmedAlarm(armed, nowSeconds());
    if (!plan.enabled || plan.mode === 'exact' || live === null || !this.snapshot.alarm.smartAvailable) return null;
    return { plan: { ...plan, mode: plan.mode }, live };
  }

  /** On iOS this changes while the app runs: the first pairing asks for Bluetooth. */
  private refreshSmartAvailable(): void {
    const smartAvailable = this.smartWake.available();
    const batteryOptimised = this.smartWake.batteryOptimised();
    if (smartAvailable !== this.snapshot.alarm.smartAvailable || batteryOptimised !== (this.snapshot.alarm.batteryOptimised ?? null)) {
      this.patchAlarm({ smartAvailable, batteryOptimised });
    }
  }

  private highFreqHost(conn: Connection | null = null): HighFreqHost {
    const { store } = this.requireApp();
    const onBand = async (task: (session: Connection['session']) => Promise<void>): Promise<void> => {
      if (conn !== null) await task(conn.session);
      else await this.exclusive(async () => task((await this.ensureConnection()).session));
    };
    return {
      getSetting: (key) => store.getSetting(key),
      setSetting: (key, value) => store.setSetting(key, value),
      enter: () => onBand((session) => enterHighFreqSync(session, CHECK_EVERY_S, HIGH_FREQ_SYNC_LEAD_S)),
      exit: () => onBand(exitHighFreqSync),
    };
  }

  private scheduleSmartWake(): void {
    this.refreshSmartAvailable();
    const { plan, armed, smartAvailable } = this.snapshot.alarm;
    const job = wakeJob(plan, armed, nowSeconds(), smartAvailable);
    if (job === null) this.smartWake.cancel();
    else if (job.kind === 'smart') this.queueSmartCheck(job.at);
    else this.queueRearm(job.at);
  }

  private queueSmartCheck(atS: number): void {
    const language = this.snapshot.settings.language;
    this.smartWake.schedule({ atS, title: translate(language, 'alarm.smart.notifyTitle'), text: translate(language, 'alarm.smart.notifyBody'), bandId: this.deviceRow?.bleId ?? null });
  }

  private queueRearm(atS: number): void {
    const language = this.snapshot.settings.language;
    this.smartWake.schedule({ atS, title: translate(language, 'alarmx.rearmTitle'), text: translate(language, 'alarmx.rearmBody'), bandId: this.deviceRow?.bleId ?? null });
  }

  smartWakeCheck = async (): Promise<void> => {
    void this.noteTimeZone().catch(() => undefined);
    this.wakeRuns += 1;
    try {
      await this.runSmartWakeCheck();
    } finally {
      this.wakeRuns -= 1;
      this.settleLinkSpeed();
      await this.releaseIdleLink();
    }
  };

  private async runSmartWakeCheck(): Promise<void> {
    if (rearmDue(this.snapshot.alarm.plan, this.snapshot.alarm.armed, nowSeconds())) {
      this.quietSync = true;
      try {
        await applyHighFreq(this.highFreqHost(), null, nowSeconds());
        await this.sync();
      } catch (error) {
        this.patchAlarm({ problem: alarmProblem(error) });
      } finally {
        this.quietSync = false;
      }
      return;
    }
    const before = this.smartAlarm();
    if (before === null || rangForThisAlarm(before.live)) {
      this.smartWake.cancel();
      await leaveHighFreq(this.highFreqHost(), nowSeconds());
      return;
    }
    const lastChance = before.live.wakeAt - LEAVE_TO_BAND_S;
    const safetyNet = Math.max(nowSeconds() + CHECK_EVERY_S, windowStart(before.live.wakeAt, before.plan.windowMin));
    if (safetyNet < lastChance) this.queueSmartCheck(safetyNet);
    try {
      this.quietSync = true;
      try {
        await applyHighFreq(this.highFreqHost(), before.live.wakeAt, nowSeconds());
        await this.sync();
      } finally {
        this.quietSync = false;
      }
      const smart = this.smartAlarm();
      if (smart === null || rangForThisAlarm(smart.live)) {
        this.smartWake.cancel();
        await leaveHighFreq(this.highFreqHost(), nowSeconds());
        return;
      }
      const deviceId = this.deviceRow?.id;
      if (deviceId === undefined) return;
      const nowS = nowSeconds();
      const night = await readNightNow(this.requireApp().store, deviceId, nowS);
      const decision = smartWakeDecision({
        mode: smart.plan.mode,
        wakeAt: smart.live.wakeAt,
        windowMin: smart.plan.windowMin,
        nowS,
        recent: night.recent,
        awake: night.awake,
        asleepS: night.asleepS,
        needS: smartWakeNeedS(this.snapshot.days, night.onset),
        sleepGoal: this.snapshot.userData.sleepGoal,
        readiness: smartWakeReadiness(this.snapshot.days, night.onset),
      });
      if (decision.kind === 'check') this.queueSmartCheck(decision.at);
      else if (decision.kind === 'band') this.queueRearm(smart.live.wakeAt + REARM_AFTER_S);
      else await this.ringSmartWake(smart.plan, smart.live, decision.reason, night.recent?.at(-1) ?? null);
    } catch (error) {
      this.patchAlarm({ problem: alarmProblem(error) });
    }
  }

  private async ringSmartWake(plan: AlarmPlan, live: ArmedAlarm, reason: SmartRingReason, epoch: RecentWake | null): Promise<void> {
    await this.exclusive(async () => {
      const conn = await this.ensureConnection();
      const { store } = this.requireApp();
      if (!phoneMayRing(live.wakeAt, nowSeconds())) {
        this.queueRearm(live.wakeAt + REARM_AFTER_S);
        return;
      }
      const result = await ringAlarmUntilDone(conn.session, RING_WAIT_MS);
      if (!result.played) throw new AppError('alarm.problem.notRung');
      await leaveHighFreq(this.highFreqHost(conn), nowSeconds());
      const rangAt = nowSeconds();
      const rang: ArmedAlarm = { ...live, rangEarlyAt: rangAt };
      await store.setSetting(armedAlarmKey(conn.deviceId), serializeArmedAlarm(rang));
      this.patchAlarm({ armed: rang, problem: null });
      await this.logSmartRing(rangAt, reason, epoch);
      this.smartWake.cancel();
      const following = followingWakeAt(plan.minutes, live.wakeAt, plan.days, this.alarmOverrides());
      try {
        const reading = await armAlarm(conn.session, following, nowSeconds());
        const next: ArmedAlarm = { wakeAt: reading.wakeAt, armedAt: nowSeconds(), confirmed: true, rangEarlyAt: rangAt };
        await store.setSetting(armedAlarmKey(conn.deviceId), serializeArmedAlarm(next));
        this.patchAlarm({ armed: next });
        this.scheduleSmartWake();
      } catch (error) {
        this.patchAlarm({ problem: alarmProblem(error) });
      }
    });
  }

  private patchAlarm(patch: Partial<AlarmView>): void {
    this.patch({ alarm: { ...this.snapshot.alarm, ...patch } });
  }

  private async storeAlarmPlan(plan: AlarmPlan): Promise<void> {
    const now = new Date();
    const before = this.plannerWakeMinutes(this.snapshot.alarm.plan, now);
    await this.requireApp().store.setSetting(ALARM_PLAN_KEY, serializeAlarmPlan(plan));
    this.patchAlarm({ plan });
    await this.followAlarmWindDown(before, this.plannerWakeMinutes(plan, now), now);
  }

  private readonly alarmActionSet: AlarmActions = {
    save: async (plan: AlarmPlan): Promise<AlarmSaveOutcome> => {
      await this.storeAlarmPlan(plan);
      await this.yieldQuietSync();
      if (this.syncRun !== null) return 'pending';
      try {
        await this.exclusive(async () => this.applyAlarm(await this.ensureConnection()));
        return 'on-band';
      } catch (error) {
        this.patchAlarm({ problem: alarmProblem(error) });
        return 'pending';
      }
    },
    ring: () => this.onBand(async (conn) => void (await ringAlarm(conn.session)), false),
    openBatterySettings: () => this.smartWake.openBatterySettings(),
  };

  private ecgAbort: AbortController | null = null;
  private readonly streams = new RawStreamManager({
    exclusive: (task) => this.exclusive(task),
    current: () => this.conn,
    connect: () => this.ensureConnection(),
    getSetting: (key) => this.requireApp().store.getSetting(key),
    setSetting: (key, value) => this.requireApp().store.setSetting(key, value),
    busy: () => ({ ecg: this.ecgAbort !== null, syncing: this.syncRun !== null }),
    matchLinkSpeed: () => this.matchLinkSpeed(),
    storeImu: (deviceId, second) => {
      const row = { deviceId, t: Math.floor(second.t), rateHz: second.rateHz, accel: second.accel, gyro: second.gyro };
      void insertSignals(this.requireApp().store.driver, { imu: [row], optical: [] }, null).catch((error: unknown) => this.fail(error));
    },
    publish: (state) => this.patch({ rawLive: state }),
    report: (error) => this.fail(streamProblem(error)),
    now: () => Date.now(),
  });

  private readonly rawStreamSet: RawStreamActions = {
    watchWalking: (listener) => this.streams.watchWalking(listener, () => this.yieldQuietSync()),
    start: async (owner: StreamOwner, kinds: readonly StreamKind[]) => {
      await this.yieldQuietSync();
      return this.streams.start(owner, kinds);
    },
    stop: (owner: StreamOwner, kinds?: readonly StreamKind[]) => this.streams.stop(owner, kinds),
    setBandRecording: (on: boolean) => this.streams.setBandRecording(on),
    imuSeconds: () => this.streams.imuSeconds(),
    opticalSeconds: () => this.streams.opticalSeconds(),
  };
  private startRun: Promise<void> | null = null;
  private quietSync = false;

  private readonly ecgActionSet: EcgActions = {
    start: (wrist: Wrist) => this.startEcg(wrist),
    stop: () => this.ecgAbort?.abort(),
    samples: async (id: number) => ecgSamples(this.requireApp().store.driver, id),
    remove: async (id: number) => {
      const { store } = this.requireApp();
      const removed = await deleteEcgRecording(store.driver, id);
      if (this.deviceRow !== null) this.patch({ ecgRecordings: await listEcgRecordings(store.driver, this.deviceRow.id) });
      return removed;
    },
    setSymptoms: async (id: number, symptoms: readonly EcgSymptom[]) => {
      try {
        const { store } = this.requireApp();
        const saved = await setEcgSymptoms(store.driver, id, symptoms);
        if (this.deviceRow !== null) this.patch({ ecgRecordings: await listEcgRecordings(store.driver, this.deviceRow.id) });
        return saved;
      } catch (error) {
        this.fail(error);
        return false;
      }
    },
  };

  private async startEcg(wrist: Wrist): Promise<number | null> {
    await this.yieldQuietSync();
    if (this.syncRun !== null || this.liveAbort !== null || this.ecgAbort !== null) {
      this.fail(new AppError('error.bandBusy'));
      return null;
    }
    if (this.streams.active().length > 0) {
      this.fail(new AppError('error.ecgStreamsOn'));
      return null;
    }
    const abort = new AbortController();
    this.ecgAbort = abort;
    this.phoneBuzz.setHeld(true);
    this.patch({ ecgLive: { ...IDLE_ECG, active: true } });
    let lastProgress = 0;
    try {
      return await this.exclusive(async () => {
        const conn = await this.ensureConnection();
        await this.matchLinkSpeed();
        const { store } = this.requireApp();
        await store.setSetting(ecgCleanupKey(conn.deviceId), '1');
        const capture = await recordEcg(conn.session, {
          wrist,
          signal: abort.signal,
          onProgress: (progress) => {
            const now = Date.now();
            if (now - lastProgress < ECG_PROGRESS_MS) return;
            lastProgress = now;
            this.patch({ ecgLive: { active: true, elapsedMs: progress.elapsedMs, samples: progress.samples, tail: progress.tail, quality: progress.quality } });
          },
        });
        if (capture.stopConfirmed) await store.setSetting(ecgCleanupKey(conn.deviceId), '');
        await store.setSetting(ECG_WRIST_KEY, wrist);
        this.patch({ ecgWrist: wrist });
        const id = await insertEcgRecording(store.driver, conn.deviceId, capture);
        this.patch({ ecgRecordings: await listEcgRecordings(store.driver, conn.deviceId) });
        return id;
      });
    } catch (error) {
      if (error instanceof EcgError && error.reason === 'cancelled') return null;
      this.fail(error instanceof EcgError ? new AppError(error.reason === 'unsupported' ? 'ecg.problem.unsupported' : 'ecg.problem.noSignal') : error);
      return null;
    } finally {
      this.ecgAbort = null;
      this.settleLinkSpeed();
      this.phoneBuzz.setHeld(false);
      this.patch({ ecgLive: IDLE_ECG });
    }
  }

  private readonly bandActionSet: BandActions = {
    buzz: (kind: BandBuzz) => this.onBand((conn) => buzz(conn.session, BUZZ_LOOPS[kind]), false),
    buzzIfConnected: (kind: BandBuzz) => {
      const conn = this.conn;
      return buzzIfConnected({
        connected: () => conn !== null && this.conn === conn && conn.session.isConnected,
        syncing: () => this.syncRun !== null,
        exclusive: (task) => this.exclusive(task),
        buzz: async () => {
          if (conn !== null) await buzz(conn.session, BUZZ_LOOPS[kind]);
        },
      });
    },
    stopBuzz: () => this.onBand((conn) => stopBuzz(conn.session), false),
    setHeartRateBroadcast: (on: boolean) =>
      this.onBand(async (conn) => {
        await setHeartRateProfile(conn.session, on);
        await this.saveHrBroadcast(conn.deviceId, on);
      }, true),
    writeConfig: (kind: ConfigKind, key: string, value: WritableValue) => this.onBand((conn) => this.writeConfigOn(conn, kind, key, value), true),
    syncClock: () => this.onBand((conn) => this.syncClockOn(conn), true),
    rename: (name: string) => this.onBand((conn) => this.renameOn(conn, name), true),
    readName: async () => {
      if (this.syncRun !== null) return false;
      try {
        await this.exclusive(async () => {
          const conn = await this.ensureConnection();
          await this.storeBandName(conn, await readAdvertisingName(conn.session));
        });
        return true;
      } catch {
        return false;
      }
    },
    restoreConfig: (kind: ConfigKind, key: string) =>
      this.onBand(async (conn) => {
        const state = parseBandConfig(this.deviceRow?.configSnapshot ?? null);
        const change = state.status === 'ok' ? changeFor(state.snapshot, kind, key) : null;
        if (change === null) throw new AppError('error.configNoChange');
        await this.writeConfigOn(conn, kind, key, change.original);
      }, true),
  };

  private async syncClockOn(conn: Connection): Promise<void> {
    const { store } = this.requireApp();
    let record: ClockSyncRecord;
    let failure: AppError | null = null;
    try {
      const result = await syncBandClock(conn.session, Date.now(), {
        beforeSet: (offsetS) => rememberClockRestart(store, conn.deviceId, offsetS, nowSeconds()),
      });
      record = { at: nowSeconds(), outcome: result.set ? 'set' : 'in-sync', beforeS: result.beforeS, afterS: result.afterS };
    } catch (error) {
      if (!(error instanceof ClockSyncError) && !(error instanceof CommandFailedError)) throw error;
      record = {
        at: nowSeconds(),
        outcome: 'failed',
        beforeS: error instanceof ClockSyncError ? error.beforeS : conn.session.clockOffsetS(),
        afterS: error instanceof ClockSyncError ? error.afterS : null,
      };
      failure = new AppError('error.clockNotSet', undefined, { cause: error });
    }
    await store.setSetting(clockSyncKey(conn.deviceId), serializeClockSync(record));
    this.clockSync = record;
    this.patchDevice();
    if (failure !== null) throw failure;
  }

  private async setClockBeforeSync(conn: Connection): Promise<void> {
    // Read again: on a link that stayed open, the phone's own date may have been corrected since.
    const offsetS = await conn.session.readClockOffset().catch(() => conn.session.clockOffsetS());
    if (clockTrusted(offsetS)) return;
    try {
      await this.syncClockOn(conn);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
    }
  }

  private async renameOn(conn: Connection, name: string): Promise<void> {
    const wanted = name.trim();
    let after: string;
    try {
      after = (await renameBand(conn.session, wanted, { confirmDangerous: commandName(Command.SET_ADVERTISING_NAME) })).after;
    } catch (error) {
      if (error instanceof RangeError) throw new AppError('error.renameInvalid', undefined, { cause: error });
      if (error instanceof RenameError || error instanceof CommandFailedError) throw new AppError('error.renameNotApplied', undefined, { cause: error });
      throw error;
    }
    await this.storeBandName(conn, after);
  }

  private async storeBandName(conn: Connection, name: string | null): Promise<void> {
    if (name === null) return;
    const record: BandNameRecord = { name, at: nowSeconds() };
    await this.requireApp().store.setSetting(bandNameKey(conn.deviceId), serializeBandName(record));
    this.bandName = record;
    this.patchDevice();
  }

  private async writeConfigOn(conn: Connection, kind: ConfigKind, key: string, value: WritableValue): Promise<void> {
    const state = parseBandConfig(this.deviceRow?.configSnapshot ?? null);
    if (state.status !== 'ok') throw new AppError('error.configNotRead');
    const coreKind = CORE_KIND[kind];
    const grant = { confirmDangerous: commandName(configWriteCommand(coreKind)) };
    let snapshot = state.snapshot;
    const result = await writeConfigValue(conn.session, coreKind, key, value, grant, async (before) => {
      snapshot = recordOriginal(snapshot, kind, key, before, nowSeconds());
      await this.storeConfigSnapshot(serializeSnapshot(snapshot));
    });
    await this.storeConfigSnapshot(serializeSnapshot(applyConfigWrite(snapshot, kind, key, result.before, result.after, nowSeconds())));
  }

  stopLive = (): Promise<void> => this.endLive();

  updateProfile = async (patch: Partial<Profile>): Promise<void> => {
    const { store } = this.requireApp();
    const deviceId = this.deviceRow?.id;
    const { profile, recompute } = await storeProfile(store, this.snapshot.profile, patch, async () => {
      if (deviceId !== undefined) await markRecomputeOwed(store, deviceId, 0);
    });
    this.patch({ profile });
    if (deviceId === undefined || !recompute) return;
    void this.exclusive(async () => {
      this.patch({ syncProgress: this.progressView('compute', 0, null, 0, 0) });
      try {
        await this.recompute(deviceId, null);
      } catch (error) {
        this.fail(error);
      } finally {
        this.patch({ syncProgress: null });
      }
    });
  };

  private calculationHost(): CalculationHost {
    const { store } = this.requireApp();
    return {
      settings: store,
      exclusive: (task) => this.exclusive(task),
      recomputeAll: async (choices) => {
        const deviceId = this.deviceRow?.id;
        if (deviceId === undefined) return;
        this.patch({ syncProgress: this.progressView('compute', 0, null, 0, 0) });
        try {
          await this.recompute(
            deviceId,
            null,
            {
              onProgress: (done, total) => {
                this.patch({ syncProgress: this.progressView('compute', 0, null, done, total) });
              },
              choices,
            },
          );
        } finally {
          this.patch({ syncProgress: null });
        }
      },
      preview: async (metric, optionAlgo, reference) => {
        const deviceId = this.deviceRow?.id;
        if (deviceId === undefined) throw new AppError('error.noBandPaired');
        return calculationPreview(store, {
          deviceId,
          profile: this.analyticsProfile(),
          tzOffsetS: deviceTzOffsetS(new Date()),
          metric,
          optionAlgo,
          nowS: nowSeconds(),
          reference,
        });
      },
      current: () => this.snapshot,
      patch: (change) => this.patch(change),
      fail: (error) => {
        this.fail(error);
      },
    };
  }

  setAlgoChoice = (metric: CandidateMetric, algo: string | null): Promise<boolean> => switchCalculation(this.calculationHost(), metric, algo);

  previewCalculation = async (metric: CandidateMetric, optionAlgo: string): Promise<void> => {
    await runCalculationPreview(this.calculationHost(), metric, optionAlgo);
  };

  updateSettings = async (patch: Partial<Settings>): Promise<void> => {
    const { store } = this.requireApp();
    const current = this.snapshot.settings;
    if (patch.language !== undefined && patch.language !== current.language) {
      await store.setSetting(SETTING_KEYS.language, patch.language);
      this.patch({ settings: { ...this.snapshot.settings, language: patch.language } });
      this.patchDevice();
      void this.refreshNotifications();
      void this.refreshWidgets();
    }
    if (patch.units !== undefined && patch.units !== current.units) {
      await store.setSetting(SETTING_KEYS.units, patch.units);
      this.patch({ settings: { ...this.snapshot.settings, units: patch.units } });
    }
    if (patch.ownerSince !== undefined && patch.ownerSince !== null && patch.ownerSince !== current.ownerSince) {
      await this.changeOwnerSince(patch.ownerSince);
    }
    if (patch.dataSource !== undefined && patch.dataSource !== current.dataSource) {
      await this.switchSource(patch.dataSource);
    } else if (patch.dataSource === 'demo') {
      void this.sync();
    }
  };

  private async changeOwnerSince(iso: string): Promise<void> {
    const unix = ownerSinceToUnix(iso, deviceTzOffsetS(new Date()));
    const row = this.deviceRow;
    if (unix === null || row === null) {
      this.patch({ settings: { ...this.snapshot.settings, ownerSince: iso } });
      return;
    }
    const { store } = this.requireApp();
    const later = row.ownerSince === null || unix > row.ownerSince;
    await this.exclusive(async () => {
      try {
        this.deviceRow = await store.driver.transaction(async (tx) => {
          const inner = bindStore(tx);
          const current = this.deviceRow ?? row;
          const updated = await inner.upsertDevice({ ...current, ownerSince: unix });
          if (later) await deleteDataBefore(inner, row.id, unix);
          return updated;
        });
        this.patch({ settings: { ...this.snapshot.settings, ownerSince: iso } });
        if (later) {
          await this.loadBandReports(row.id);
          this.patchDevice();
          this.patch({ syncProgress: this.progressView('compute', 0, null, 0, 0) });
          await this.recompute(row.id, null);
        }
      } catch (error) {
        throw this.fail(error);
      } finally {
        this.patch({ syncProgress: null });
      }
    });
  }

  private async switchSource(source: DataSource): Promise<void> {
    const { store } = this.requireApp();
    await this.endLive();
    await this.exclusive(async () => {
      await this.dropConnection();
      await store.setSetting(SETTING_KEYS.dataSource, source);
      this.patch({ settings: { ...this.snapshot.settings, dataSource: source }, notice: null });
      this.connection = 'disconnected';
      if (source === 'band') await this.purgeDemoRecordings();
      await this.loadActiveDevice();
    });
    void this.refreshNotifications();
    if (source === 'demo') {
      void this.sync();
      return;
    }
    try {
      if ((await this.activeBleId()) === null) throw new AppError('error.noBandPaired');
      const transport = await this.transportFor('band');
      if (transport instanceof BleManagerTransport) await transport.prepare();
    } catch (error) {
      this.fail(error);
    }
  }

  updateUserData = (patch: Partial<UserData>): Promise<boolean> => this.reviseUserData(() => patch);

  private reviseUserData = (revise: (current: UserData) => Partial<UserData> | null): Promise<boolean> => {
    const run = this.userDataChain.then(async () => {
      const network = this.snapshot.userData.network;
      try {
        const patch = revise(this.snapshot.userData);
        if (patch === null) return true;
        const { store } = this.requireAppForChange();
        const next = parseUserData(serializeUserData({ ...this.snapshot.userData, ...patch }));
        setNetworkPrefs(strictestPrefs(network, next.network));
        await store.setSetting(USER_DATA_KEY, serializeUserData(next));
        setNetworkPrefs(next.network);
        this.patch({ userData: next });
        if (patch.theme !== undefined) setThemePreference(next.theme);
        if (retentionChanged(patch)) void this.exclusive(() => this.pruneRaw());
        if (patch.backgroundSync !== undefined) this.applyBackgroundSchedule();
        if (patch.phoneBuzz !== undefined || patch.notifications !== undefined) this.applyPhoneBuzz();
        if (refreshesNotifications(patch)) void this.refreshNotifications();
        if (updatesTurnedOn(network, next.network)) void this.checkForUpdate();
        if (patch.widgetValues !== undefined || patch.stealthMode !== undefined || patch.pregnancyPrefs !== undefined || patch.feelingWellDay !== undefined) void this.refreshWidgets();
        if (patch.jetLagShiftAlarm !== undefined || (patch.jetLagPlan !== undefined && next.jetLagShiftAlarm)) void this.reapplyAlarm();
        return true;
      } catch (error) {
        setNetworkPrefs(network);
        this.fail(error);
        return false;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  };

  private async applyBodyChange(before: readonly BodyMeasurement[]): Promise<void> {
    const { driver } = this.requireApp();
    const after = await listBodyMeasurements(driver);
    this.patch({ bodyMeasurements: after });
    const newest = newestChanged(before, after);
    if (newest !== null && newest.weightKg !== this.snapshot.userData.weightKg) {
      const next = parseUserData(serializeUserData({ ...this.snapshot.userData, weightKg: newest.weightKg }));
      await this.requireApp().store.setSetting(USER_DATA_KEY, serializeUserData(next));
      this.patch({ userData: next });
    }
  }

  private importBodyEntries(entries: ImportedBodyMeasurement[], withBodyFat: boolean, withLeanMass: boolean): Promise<BodyImportResult> {
    const run = this.userDataChain.then(async () => {
      const { driver } = this.requireAppForChange();
      const before = this.snapshot.bodyMeasurements;
      const result = await importBodyMeasurements(driver, entries, nowSeconds(), { bodyFat: withBodyFat, leanMass: withLeanMass });
      if (result.saved > 0) await this.applyBodyChange(before);
      return result;
    });
    this.userDataChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private importCyclePeriods(periods: PeriodInput[]): Promise<number> {
    const run = this.userDataChain.then(async () => {
      const { driver } = this.requireAppForChange();
      const current = await loadCycleData(driver);
      const now = nowSeconds();
      let saved = 0;
      await driver.transaction(async (tx) => {
        for (const period of periods) {
          const end = period.endDay ?? period.startDay;
          const clash = current.periods.some((p) => p.startDay <= end && (p.endDay ?? p.startDay) >= period.startDay);
          if (clash) continue;
          await insertPeriod(tx, period, now);
          saved++;
        }
      });
      if (saved > 0) this.patch({ cycle: await loadCycleData(driver) });
      return saved;
    });
    this.userDataChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  // Called from inside the Health Connect chain, so it must not wait on the exclusive chain: a redecode there waits on Health Connect.
  private refreshAfterImport(since: number): void {
    void this.exclusive(async () => {
      await this.loadActivities();
      await this.afterActivityChange(since);
    }).catch((error: unknown) => this.fail(error));
  }

  private importActivities = async (entries: HcImportedExercise[]): Promise<{ externalId: string; activityId: number }[]> => {
    const device = this.deviceRow;
    if (device === null) throw new AppError('activity.error.noBand');
    const { driver } = this.requireApp().store;
    const now = nowSeconds();
    const prepared: { externalId: string; input: ActivityInput; metrics: ActivityMetricsRecord }[] = [];
    for (const entry of entries) {
      const input = checkActivityInput({
        deviceId: device.id,
        source: 'manual',
        detectedStart: null,
        type: parseActivityType(entry.type),
        start: entry.start,
        end: entry.end,
        paused: [],
        note: entry.origin === null ? 'Health Connect' : `Health Connect (${entry.origin})`,
      });
      prepared.push({ externalId: entry.externalId, input, metrics: await this.metricsFor(device.id, input, this.snapshot.days) });
    }
    const saved = await driver.transaction(async (tx) => {
      const store = bindActivityStore(tx);
      const out: { externalId: string; activityId: number }[] = [];
      for (const item of prepared) out.push({ externalId: item.externalId, activityId: (await store.save(item.input, item.metrics, now)).id });
      return out;
    });
    if (prepared.length > 0) this.refreshAfterImport(Math.min(...prepared.map((p) => p.input.start)));
    return saved;
  };

  private removeImportedActivity = async (id: number): Promise<boolean> => {
    const device = this.deviceRow;
    if (device === null) return false;
    const activities = this.activityStore();
    const row = await activities.get(id);
    if (row === null || row.deviceId !== device.id || row.deletedAt !== null || row.source !== 'manual' || row.updatedAt !== row.createdAt) return false;
    const now = nowSeconds();
    await activities.setDeleted(id, now, now);
    this.refreshAfterImport(row.start);
    return true;
  };

  private runBodyChange(task: (driver: AppStore['driver']) => Promise<boolean>): Promise<boolean> {
    const run = this.userDataChain.then(async () => {
      try {
        const { driver } = this.requireAppForChange();
        const before = this.snapshot.bodyMeasurements;
        const done = await task(driver);
        await this.applyBodyChange(before);
        return done;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  }

  saveBodyMeasurement = (id: number | null, input: BodyMeasurementInput): Promise<boolean> =>
    this.runBodyChange(async (driver) => {
      if (id === null) {
        await insertBodyMeasurement(driver, input, nowSeconds());
        return true;
      }
      return updateBodyMeasurement(driver, id, input);
    });

  /** Deletes an entry right away and keeps the row for a moment, so the deletion can be taken back. */
  private async removeWithUndo(
    table: UndoableTable,
    id: number,
    change: (task: (driver: AppStore['driver']) => Promise<boolean>) => Promise<boolean>,
  ): Promise<boolean> {
    const windowMs = await undoWindowMs();
    const taken: { row: RemovedRow | null } = { row: null };
    const done = await change(async (driver) => {
      taken.row = await removeRow(driver, table, id, nowSeconds());
      return taken.row !== null;
    });
    const { row } = taken;
    if (row !== null) this.undos.offer(table, () => change((driver) => restoreRow(driver, row)), windowMs);
    return done;
  }

  undoRemoval = (): Promise<void> => this.undos.undo();

  removeBodyMeasurement = (id: number): Promise<boolean> => this.removeWithUndo('body_measurements', id, (task) => this.runBodyChange(task));

  private runLabChange(task: (driver: AppStore['driver']) => Promise<boolean>): Promise<boolean> {
    const run = this.userDataChain.then(async () => {
      try {
        const { driver } = this.requireAppForChange();
        const done = await task(driver);
        this.patch({ labResults: await listLabResults(driver) });
        return done;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  }

  importVendorFiles = (files: SourceFile[], rejected: FileReport[], options: { fromDay?: string | null } = {}): Promise<VendorImportResult | null> => {
    const run = this.userDataChain.then(async () => {
      try {
        const { driver } = this.requireAppForChange();
        const parsed = parseVendorSources(files);
        const written = await upsertVendorData(driver, vendorFrom(parsed.data, options.fromDay ?? null), nowSeconds());
        this.patch({ vendorData: await listVendorData(driver), vendorImportedAt: await lastVendorImportS(driver) });
        return summariseImport(parsed, written, rejected);
      } catch (error) {
        this.fail(error);
        return null;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  };

  importSampleFiles = (files: SampleFile[]): Promise<SampleFilesResult | null> =>
    this.exclusive(async () => {
      try {
        const row = this.deviceRow;
        if (this.snapshot.settings.dataSource !== 'band' || row === null) throw new AppError('error.noBandPaired');
        const { store } = this.requireApp();
        const total: SampleFilesResult = { added: 0, present: 0, skipped: 0 };
        let from: number | null = null;
        for (const file of files) {
          const parsed = parseSampleCsv(file.text, nowSeconds());
          const done = await importSamples(store, row.id, parsed.rows, nowSeconds());
          total.added += done.added;
          total.present += done.present;
          total.skipped += parsed.invalid + done.beforeOwner + done.afterNewest;
          if (done.range !== null) from = from === null ? done.range.from : Math.min(from, done.range.from);
        }
        if (from !== null) {
          try {
            await this.recompute(row.id, from - INCREMENTAL_RECOMPUTE_BACK_S);
          } catch (error) {
            this.fail(error);
          } finally {
            this.patch({ syncProgress: null });
          }
        }
        return total;
      } catch (error) {
        this.fail(error);
        return null;
      }
    });

  removeVendorData = (): Promise<boolean> => {
    const run = this.userDataChain.then(async () => {
      try {
        await clearVendorData(this.requireAppForChange().driver);
        this.patch({ vendorData: emptyVendorData(), vendorImportedAt: null });
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  };

  private runStrength<T>(task: (driver: AppStore['driver']) => Promise<T>, failed: T, changed: (result: T) => boolean = () => true): Promise<T> {
    const run = this.userDataChain.then(async () => {
      try {
        const { driver } = this.requireAppForChange();
        const result = await task(driver);
        if (changed(result)) this.patch({ strength: await listStrengthData(driver) });
        return result;
      } catch (error) {
        this.fail(error);
        return failed;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  }

  private runCycleChange<T>(task: (driver: AppStore['driver']) => Promise<T>, fallback: T): Promise<T> {
    const run = this.userDataChain.then(async () => {
      try {
        const { driver } = this.requireAppForChange();
        const result = await task(driver);
        this.patch({ cycle: await loadCycleData(driver) });
        return result;
      } catch (error) {
        this.fail(error);
        return fallback;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  }

  saveLabResult = (id: number | null, input: LabResultInput): Promise<boolean> =>
    this.runLabChange(async (driver) => {
      if (id === null) {
        await insertLabResult(driver, input, nowSeconds());
        return true;
      }
      return updateLabResult(driver, id, input);
    });

  removeLabResult = (id: number): Promise<boolean> => this.removeWithUndo('lab_results', id, (task) => this.runLabChange(task));

  private runCuffChange(task: (driver: AppStore['driver']) => Promise<boolean>): Promise<boolean> {
    const run = this.userDataChain.then(async () => {
      try {
        const { driver } = this.requireAppForChange();
        const done = await task(driver);
        this.patch({ cuffReadings: await listCuffReadings(driver) });
        return done;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  }

  saveCuffReading = (input: CuffReadingInput): Promise<boolean> =>
    this.runCuffChange(async (driver) => {
      await insertCuffReading(driver, input, nowSeconds());
      return true;
    });

  removeCuffReading = (id: number): Promise<boolean> => this.runCuffChange((driver) => deleteCuffReading(driver, id));

  savePeriod = (id: number | null, input: PeriodInput): Promise<boolean> =>
    this.runCycleChange(async (driver) => {
      if (id === null) {
        await insertPeriod(driver, input, nowSeconds());
        return true;
      }
      return updatePeriod(driver, id, input);
    }, false);

  removePeriod = (id: number): Promise<boolean> => this.removeWithUndo('cycle_periods', id, (task) => this.runCycleChange(task, false));

  saveSymptom = (input: SymptomInput): Promise<boolean> =>
    this.runCycleChange(async (driver) => {
      await upsertSymptom(driver, input, nowSeconds());
      return true;
    }, false);

  removeSymptom = (id: number): Promise<boolean> => this.removeWithUndo('symptom_logs', id, (task) => this.runCycleChange(task, false));

  savePregnancy = async (dueDay: string): Promise<boolean> => {
    const saved = await this.runCycleChange(async (driver) => {
      await setPregnancy(driver, dueDay, nowSeconds());
      return true;
    }, false);
    void this.refreshWidgets();
    return saved;
  };

  removePregnancy = async (): Promise<boolean> => {
    const removed = await this.runCycleChange((driver) => clearPregnancy(driver), false);
    void this.refreshWidgets();
    return removed;
  };

  removeAllCycleData = async (): Promise<boolean> => {
    const removed = await this.runCycleChange(async (driver) => {
      await deleteAllCycleData(driver);
      this.undos.clear();
      return true;
    }, false);
    void this.refreshWidgets();
    return removed;
  };

  private readonly strengthActionSet: StrengthActions = this.strengthActions();

  private resumingStream = false;
  private readonly streamRetry = new StreamRetry();

  private recomputeAfterSession(id: number): void {
    const session = this.snapshot.strength.sessions.find((s) => s.id === id);
    if (session !== undefined) this.recomputeFrom(session.startedAt);
  }

  private recomputeFrom(since: number): void {
    void this.exclusive(() => this.afterActivityChange(since)).catch((error: unknown) => this.fail(error));
  }

  private async afterStrength<T>(run: Promise<T>): Promise<T> {
    const result = await run;
    void this.syncWorkoutStream();
    return result;
  }

  private readonly motionActionSet: MotionActions = {
    setHighRate: async (on: boolean) => {
      try {
        await this.requireApp().store.setSetting(HIGH_RATE_MOTION_KEY, on ? '1' : '');
      } catch (error) {
        this.fail(error);
        return false;
      }
      this.patch({ motion: { ...this.snapshot.motion, highRate: on } });
      this.streamRetry.reset();
      await this.syncWorkoutStream();
      return true;
    },
    setBandRecording: async (on: boolean) => {
      const done = await this.streams.setBandRecording(on);
      this.patch({ motion: { ...this.snapshot.motion, bandRecording: on ? done : false } });
      return done;
    },
    setAutoSets: async (on: boolean) => {
      let saved: { autoSets: boolean; highRate: boolean };
      try {
        saved = await saveAutoSets(this.requireApp().store, on);
      } catch (error) {
        this.fail(error);
        return false;
      }
      this.patch({ motion: { ...this.snapshot.motion, ...saved } });
      await this.syncWorkoutStream();
      return true;
    },
    detectSets: (upNext = null) => {
      this.detecting ??= this.detectSetsOnce(upNext).finally(() => {
        this.detecting = null;
      });
      return this.detecting;
    },
    liveReps: () => (this.autoSetsContext().on ? Promise.resolve(null) : this.liveRepCount()),
    resumeStream: async () => {
      const session = this.workoutSession();
      if (this.resumingStream || session === null || !this.streamRetry.due(session.id, Date.now())) return;
      this.resumingStream = true;
      try {
        if (this.streams.hasOwner('workout')) this.streamRetry.note(session.id, await this.streams.reassert('workout', this.reportStream(session.id)), Date.now());
        else await this.syncWorkoutStream();
      } finally {
        this.resumingStream = false;
      }
    },
  };

  private detecting: Promise<number> | null = null;

  private autoSetsContext(): AutoSetsContext {
    const { autoSets, highRate } = this.snapshot.motion;
    return { on: autoSets && highRate, deviceId: this.deviceRow?.id ?? null, offsetS: this.conn?.session.clockOffsetS() ?? 0 };
  }

  private async detectSetsOnce(upNext: UpNext | null): Promise<number> {
    if (!this.autoSetsContext().on || this.app === null) return 0;
    const added = await this.runStrength((driver) => detectSetsFor(driver, this.autoSetsContext(), this.workoutSession(), { nowS: nowSeconds(), upNext }), 0, (n) => n > 0);
    if (added > 0) await this.refreshSetMotion();
    return added;
  }

  private workoutSession(): StrengthSession | null {
    if (!this.snapshot.motion.highRate) return null;
    const open = activeSession(this.snapshot.strength.sessions);
    if (open === null || nowSeconds() - open.startedAt > WORKOUT_STREAM_MAX_S) return null;
    return open;
  }

  private reportStream(sessionId: number): (error: unknown) => void {
    const known = this.streamRetry.failed(sessionId);
    return (error) => {
      if (!known) this.fail(streamProblem(error));
    };
  }

  private async syncWorkoutStream(): Promise<void> {
    const session = this.workoutSession();
    if (session !== null) {
      if (!this.streams.hasOwner('workout') && this.ecgAbort === null) {
        this.streamRetry.note(session.id, await this.streams.start('workout', ['imu'], this.reportStream(session.id)), Date.now());
      }
      return;
    }
    if (this.streams.hasOwner('workout')) await this.streams.stop('workout');
    if (this.snapshot.motion.bandRecording || this.streams.bandRequested()) await this.motionActionSet.setBandRecording(false);
  }

  private async refreshSetMotion(): Promise<void> {
    try {
      const { driver } = this.requireApp();
      const rows = await listSetMotion(driver, this.snapshot.strength.sessions.map((session) => session.id));
      const sets: Record<number, SetMotionView> = {};
      for (const [id, row] of rows) {
        sets[id] = { status: row.status, repsDetected: row.repsDetected, tutS: row.tutS, tempoS: row.tempoS, intensityDrop: row.intensityDrop, factor: row.factor, confidence: row.confidence };
      }
      this.patch({ motion: { ...this.snapshot.motion, sets } });
    } catch (error) {
      this.fail(error);
    }
  }

  private async computeMotionFor(sessionId: number, recentOnly = false): Promise<void> {
    const deviceId = this.deviceRow?.id;
    const session = this.snapshot.strength.sessions.find((s) => s.id === sessionId);
    if (deviceId === undefined || session === undefined) return;
    try {
      await computeSessionMotion(this.requireApp().driver, deviceId, session, this.conn?.session.clockOffsetS() ?? 0, { recentOnly });
    } catch (error) {
      this.fail(error);
      return;
    }
    await this.refreshSetMotion();
  }

  private async afterSignalsFor(deviceId: number, range: { from: number; to: number }, offsetS: number): Promise<void> {
    const { driver } = this.requireApp();
    const result = await afterSignals(driver, deviceId, range, offsetS);
    if (result.sessions > 0) await this.refreshSetMotion();
    if (result.ecg > 0 && this.deviceRow?.id === deviceId) this.patch({ ecgRecordings: await listEcgRecordings(driver, deviceId) });
  }

  private async reanalyseMotion(deviceId: number, offsetS: number): Promise<void> {
    const redone = await this.runStrength((driver) => reanalyseStaleMotion(driver, deviceId, offsetS), 0, (n) => n > 0);
    if (redone > 0) await this.refreshSetMotion();
  }

  private async backfillEcgMovement(deviceId: number, offsetS: number): Promise<void> {
    const { driver, store } = this.requireApp();
    const key = `${ECG_MOVEMENT_BACKFILL_KEY}.${deviceId}`;
    try {
      if ((await store.getSetting(key)) === ALGO.ecgMovement) return;
      const updated = await computeEcgMovement(driver, deviceId, 0, nowSeconds() + DAY_S, offsetS, { replace: true });
      await store.setSetting(key, ALGO.ecgMovement);
      if (updated > 0 && this.deviceRow?.id === deviceId) this.patch({ ecgRecordings: await listEcgRecordings(driver, deviceId) });
    } catch (error) {
      this.fail(error);
    }
  }

  private async liveRepCount(): Promise<number | null> {
    const session = this.workoutSession();
    const deviceId = this.deviceRow?.id;
    if (session === null || deviceId === undefined) return null;
    const offsetS = this.conn?.session.clockOffsetS() ?? 0;
    const lastDone = session.sets.reduce((latest, set) => Math.max(latest, set.doneAt), session.startedAt);
    const nowBand = nowSeconds() + offsetS;
    const after = lastDone + offsetS;
    try {
      return await liveRepCount(this.requireApp().driver, deviceId, after, nowBand);
    } catch {
      return null;
    }
  }

  private strengthOrientation(): SensorOrientation {
    return sensorOrientationFor(this.snapshot.userData.wearLocation, this.snapshot.ecgWrist);
  }

  private selectStrengthWrist(): Promise<boolean> {
    const orientation = this.strengthOrientation();
    const conn = this.conn;
    if (!selectsWrist(orientation)) return Promise.resolve(false);
    return buzzIfConnected({
      connected: () => conn !== null && this.conn === conn && conn.session.isConnected,
      syncing: () => this.syncRun !== null,
      exclusive: (task) => this.exclusive(task),
      buzz: async () => {
        if (conn !== null) await selectWrist(conn.session, orientation.wrist);
      },
    });
  }

  private strengthActions(): StrengthActions {
    return {
      saveExercise: (input: CustomExerciseInput) =>
        this.runStrength(async (driver) => {
          await insertCustomExercise(driver, input, nowSeconds());
          return true;
        }, false),
      removeExercise: (id: number) => this.runStrength((driver) => deleteCustomExercise(driver, id), false),
      saveTemplate: (id: number | null, input: StrengthTemplateInput) =>
        this.runStrength((driver) => saveStrengthTemplate(driver, id, input, nowSeconds()), null),
      removeTemplate: (id: number) => this.runStrength((driver) => deleteStrengthTemplate(driver, id), false),
      startSession: async (templateId: number | null, name: string, exercises: PlannedExercise[]) => {
        const id = await this.afterStrength(this.runStrength(async (driver) => {
          const open = this.snapshot.strength.sessions.find((session) => session.endedAt === null);
          if (open !== undefined) return open.id;
          const now = new Date(Date.now());
          const day = unixToIsoDate(Math.floor(now.getTime() / 1000), deviceTzOffsetS(now));
          return startStrengthSession(driver, { templateId, name, day, exercises }, nowSeconds());
        }, null));
        if (id !== null) void this.selectStrengthWrist();
        return id;
      },
      addSessionExercise: (sessionId: number, exercise: PlannedExercise) =>
        this.runStrength((driver) => addStrengthSessionExercise(driver, sessionId, exercise), false),
      removeSessionExercise: (id: number) => this.runStrength((driver) => removeStrengthSessionExercise(driver, id), false),
      logSet: async (sessionId: number, input: StrengthSetInput) => {
        const logged = await this.runStrength(
          (driver) => logSetFor(driver, this.autoSetsContext(), this.snapshot.strength.sessions.find((s) => s.id === sessionId) ?? null, sessionId, input, nowSeconds()),
          false,
        );
        if (logged) setTimeout(() => void this.computeMotionFor(sessionId, true), SET_MOTION_DELAY_MS);
        return logged;
      },
      updateSet: (id: number, patch: SetPatch) => this.runStrength((driver) => updateStrengthSet(driver, id, patch), false),
      removeSet: (id: number) => this.removeWithUndo('strength_sets', id, (task) => this.runStrength(task, false)),
      setSetPhase: (id: number, phase: SetPhase) => this.runStrength((driver) => setStrengthSetPhase(driver, id, phase), false),
      finishSession: async (id: number) => {
        const done = await this.runStrength(async (driver) => {
          const open = this.snapshot.strength.sessions.find((s) => s.id === id) ?? null;
          await detectSetsFor(driver, this.autoSetsContext(), open, { nowS: nowSeconds(), closeNow: true }).catch((error: unknown) => this.fail(error));
          return finishStrengthSession(driver, id, nowSeconds());
        }, false);
        if (done) void this.refreshNotifications();
        if (done) void this.computeMotionFor(id);
        if (done) this.recomputeAfterSession(id);
        void this.syncWorkoutStream();
        return done;
      },
      setSessionRpe: (id: number, rpe: number | null) =>
        this.runStrength(async (driver) => {
          await setSessionRpe(driver, id, rpe);
          return true;
        }, false),
      removeSession: async (id: number) => {
        const session = this.snapshot.strength.sessions.find((s) => s.id === id);
        const done = await this.afterStrength(this.runStrength((driver) => deleteStrengthSession(driver, id), false));
        if (done && session !== undefined && session.endedAt !== null) this.recomputeFrom(session.startedAt);
        return done;
      },
    };
  }

  private runNoteChange(task: (driver: AppStore['driver']) => Promise<boolean>): Promise<boolean> {
    const run = this.userDataChain.then(async () => {
      try {
        const { driver } = this.requireAppForChange();
        const done = await task(driver);
        this.patch({ journalNotes: await listJournalNotes(driver) });
        return done;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });
    this.userDataChain = run.then(() => undefined);
    return run;
  }

  saveJournalNote = (id: number | null, input: JournalNoteInput): Promise<boolean> =>
    this.runNoteChange(async (driver) => {
      if (id === null) {
        await insertJournalNote(driver, input, nowSeconds());
        return true;
      }
      return updateJournalNote(driver, id, input);
    });

  removeJournalNote = (id: number): Promise<boolean> => this.removeWithUndo('journal_notes', id, (task) => this.runNoteChange(task));

  private isLiveActivity(activityId: number): boolean {
    const { activities, asideActivities } = this.snapshot;
    for (let i = 0; i < activities.length; i++) {
      const a = activities[i];
      if (a !== undefined && a.id === activityId && a.deletedAt === null) return true;
    }
    for (let i = 0; i < asideActivities.length; i++) {
      const a = asideActivities[i];
      if (a !== undefined && a.id === activityId && a.deletedAt === null) return true;
    }
    return false;
  }

  routeFor = async (activityId: number): Promise<RoutePoint[]> => {
    if (this.app === null || !this.isLiveActivity(activityId)) return [];
    return listRoute(this.app.driver, activityId);
  };

  routesFor = async (activityIds: readonly number[]): Promise<Map<number, RoutePoint[]>> => {
    if (this.app === null || activityIds.length === 0) return new Map();
    const allowed = new Set<number>();
    const { activities, asideActivities } = this.snapshot;
    for (let i = 0; i < activities.length; i++) {
      const a = activities[i];
      if (a !== undefined && a.deletedAt === null) allowed.add(a.id);
    }
    for (let i = 0; i < asideActivities.length; i++) {
      const a = asideActivities[i];
      if (a !== undefined && a.deletedAt === null) allowed.add(a.id);
    }
    const filtered = activityIds.filter((id) => allowed.has(id));
    if (filtered.length === 0) return new Map();
    return listRoutes(this.app.driver, filtered);
  };

  heartRateBetween = async (fromS: number, toS: number, bucketS = 60): Promise<HeartRatePoint[]> => {
    const row = this.deviceRow;
    if (this.app === null || row === null || toS <= fromS) return [];
    return this.app.store.heartRateBuckets(row.id, fromS, toS, bucketS);
  };

  spo2Between = async (fromS: number, toS: number): Promise<Spo2Point[]> => {
    const row = this.deviceRow;
    if (this.app === null || row === null || toS <= fromS) return [];
    if (this.spo2Cache === null || this.spo2Cache.days !== this.snapshot.days) this.spo2Cache = { days: this.snapshot.days, nights: new Map() };
    const cache = this.spo2Cache;
    const key = `${row.id}:${fromS}:${toS}`;
    const hit = cache.nights.get(key);
    if (hit !== undefined) return hit;
    const samples = await this.app.store.samplesBetween(row.id, fromS, toS);
    const points = spo2Windows(samples).map((w) => ({ t: w.start, pct: w.percent }));
    if (cache.nights.size >= SPO2_CACHE_NIGHTS) {
      const oldest = cache.nights.keys().next();
      if (oldest.done !== true) cache.nights.delete(oldest.value);
    }
    cache.nights.set(key, points);
    return points;
  };

  private async samplesFor(fromS: number, toS: number): Promise<SampleRow[]> {
    const row = this.deviceRow;
    if (this.app === null || row === null || toS <= fromS) return [];
    return this.app.store.samplesBetween(row.id, fromS, toS);
  }

  hrvSeries = async (fromS: number, toS: number): Promise<HrvPoint[]> => hrvSeriesOf(await this.samplesFor(fromS, toS), fromS, toS, this.snapshot.algoChoices.hrv);

  skinTempSeries = async (fromS: number, toS: number): Promise<SkinTempPoint[]> => skinTempSeriesOf(await this.samplesFor(fromS, toS), fromS, toS);

  motionSeries = async (fromS: number, toS: number): Promise<MotionPoint[]> => {
    const row = this.deviceRow;
    if (this.app === null || row === null || toS <= fromS) return [];
    return motionPointsOf(await this.app.store.motionBuckets(row.id, fromS, toS, NIGHT_STEP_S));
  };

  heartRateSignal = async (fromS: number, toS: number): Promise<HrSignalBucket[]> => {
    const row = this.deviceRow;
    if (this.app === null || row === null || toS <= fromS) return [];
    return this.app.store.hrSignalBuckets(row.id, fromS, toS, NIGHT_STEP_S);
  };

  respiratorySeries = async (fromS: number, toS: number): Promise<RespiratoryPoint[]> => respiratorySeriesOf(await this.samplesFor(fromS, toS), fromS, toS);

  beatIntervalsCsv = async (fromS: number, toS: number): Promise<string> =>
    beatIntervalsCsvOf(await this.samplesFor(fromS, toS), fromS, toS, (t) => deviceTzOffsetS(new Date(t * 1000)));

  sleepStagesBetween = async (fromS: number, toS: number): Promise<StageEpochRow[]> => {
    const row = this.deviceRow;
    if (this.app === null || row === null || toS <= fromS) return [];
    return this.app.store.sleepStagesBetween(row.id, fromS, toS);
  };

  private async rememberSyncBattery(store: AppStore['store'], deviceId: number, percent: number | null): Promise<void> {
    if (percent === null || this.lastSyncAt === null) return;
    const reading = { percent, syncAt: this.lastSyncAt };
    this.syncBattery = reading;
    await store.setSetting(syncBatteryKey(deviceId), serializeSyncBattery(reading)).catch(() => undefined);
  }

  private async saveNotificationState(state: NotificationState): Promise<void> {
    this.notificationState = state;
    await this.requireApp().store.setSetting(NOTIFICATION_STATE_KEY, serializeNotificationState(state));
    this.patch({ inbox: state.inbox });
  }

  private notificationTask(task: () => Promise<void>): Promise<void> {
    if (this.wipe !== null) return Promise.resolve();
    const run = this.notificationChain.then(task).catch(() => undefined);
    this.notificationChain = run;
    return run;
  }

  refreshNotifications = (options: { syncFailed?: boolean; update?: string } = {}): Promise<void> =>
    this.notificationTask(async () => {
      if (this.app === null) return;
      const permission = await this.notifier.permission();
      const stillScheduled = await this.notifier.scheduledIds();
      const now = new Date();
      const { userData, settings } = this.snapshot;
      const prefs = userData.notifications;
      const delivered = permission === 'granted';
      const settled = reconcile(this.notificationState, now, delivered, stillScheduled);
      const wind = userData.windDown;
      const winding = windDownAlert(wind, now) !== null || settled.pending.some((alert) => alert.kind === 'windDown');
      const active = (prefs.enabled || winding) && delivered;
      const recentIds = [...settled.pending.map((alert) => alert.id), ...settled.sent];
      const failure = options.syncFailed === true ? syncFailedAlert(now, prefs, recentIds) : null;
      const announced = options.update === undefined ? null : updateAlert(now, prefs, options.update);
      const fresh: Alert[] = [failure, announced].filter((alert): alert is Alert => alert !== null);
      let pending = active
        ? await planAlertsWithYearStory(
            {
              now,
              prefs,
              pending: settled.pending,
              sent: settled.sent,
              factsFor: digestFacts(
                this.snapshot.days,
                now,
                settings.dataSource === 'band' ? unwatchedSyncAt(this.lastSyncAt, this.lastSyncUnwatched, this.backgroundState) : null,
                hiddenMetrics(userData.stealthMode),
              ),
              goals: shownGoalFacts(
                goalFacts(
                  userData.weeklyPlan,
                  planInputFor(this.snapshot.days, this.snapshot.strength.sessions, this.snapshot.activities, this.snapshot.healthConnect.state.steps, this.snapshot.userData, localDay(now), now),
                ),
                hiddenMetrics(userData.stealthMode),
              ),
              lastSyncAt: this.lastSyncAt === null ? null : this.lastSyncAt * 1000,
              watchBand: settings.dataSource === 'band' && this.deviceRow !== null && !this.snapshot.backup.pairAgain,
              fresh,
              windDown: wind,
              steps: stepsGoalFacts(this.snapshot.days, userData.stepsGoal, now),
              coachReady: coachActive(userData.coach, userData.network),
              copy: { lastAt: this.snapshot.backup.lastCopy?.madeAt ?? null, reminder: this.snapshot.backup.reminder },
              battery: this.syncBattery === null ? null : { percent: this.syncBattery.percent, syncAt: this.syncBattery.syncAt * 1000 },
            },
            userData.yearStory,
            () =>
              lookBackInput(
                { days: this.snapshot.days, activities: this.snapshot.activities, strength: this.snapshot.strength.sessions, vendor: this.snapshot.vendorData, hcSteps: this.snapshot.healthConnect.state.steps },
                this.routeFor,
                this.routesFor,
              ),
          )
        : [];
      this.patch({ notificationPermission: permission });
      try {
        if (active) {
          const channel = translate(settings.language, 'notif.channel');
          const texts = pending.map((alert) => ({ id: alert.id, kind: alert.kind, at: alert.at, ...alertText(settings.language, alert), ...alertActions(settings.language, alert) }));
          await this.notifier.replaceAll(texts, channel, now.getTime());
        } else {
          await this.notifier.cancelAll();
        }
      } catch {
        pending = [];
        await this.notifier.cancelAll().catch(() => undefined);
      }
      await this.saveNotificationState({ ...settled, pending });
    });

  checkForUpdate = ({ now }: { now: boolean } = { now: false }): Promise<boolean> => {
    const run = this.updateChain
      .then(async () => {
        if (this.app === null) return false;
        const current = this.snapshot.update;
        const { state, announce, answered } = await runUpdateCheck({ request: netFetch, installed: Constants.expoConfig?.version ?? '0', now: Date.now(), state: current, force: now });
        if (state === current) return answered;
        this.patch({ update: state });
        await this.requireApp().store.setSetting(UPDATE_STATE_KEY, serializeUpdateState(state));
        if (announce !== null && !now) await this.refreshNotifications({ update: announce.version });
        return answered;
      })
      .catch(() => false);
    this.updateChain = run;
    return run;
  };

  dismissWhatsNew = (): void => {
    const shown = this.snapshot.whatsNew;
    this.patch({ whatsNew: null });
    if (shown !== null && this.app !== null) void this.app.store.setSetting(LAST_SEEN_VERSION_KEY, shown).catch(() => undefined);
  };

  refreshWidgets = (): Promise<void> => {
    const run = this.widgetChain.then(async () => {
      if (await this.widgets.placed() === 0) {
        await this.widgets.clear();
        return;
      }
      const { days, userData, cycle, settings } = this.snapshot;
      await this.widgets.publish(widgetFileOf({ days, userData, cycle, language: settings.language, syncedAt: this.lastSyncAt, device: this.snapshot.device }));
    });
    this.widgetChain = run.catch(() => undefined);
    return this.widgetChain;
  };

  refreshWidgetsAfterPin = async (): Promise<void> => {
    for (let attempt = 0; attempt < PIN_WAIT_ATTEMPTS; attempt += 1) {
      if ((await this.widgets.placed().catch(() => 0)) > 0) break;
      await new Promise<void>((resolve) => setTimeout(resolve, PIN_WAIT_MS));
    }
    await this.refreshWidgets();
  };

  requestNotificationPermission = async (): Promise<PermissionState> => {
    const channel = translate(this.snapshot.settings.language, 'notif.channel');
    const permission = await this.notifier.request(channel).catch((): PermissionState => 'denied');
    this.patch({ notificationPermission: permission });
    return permission;
  };

  setNotificationsEnabled = async (enabled: boolean): Promise<PermissionState> => {
    if (!enabled) {
      await this.updateUserData({ notifications: { ...this.snapshot.userData.notifications, enabled: false } });
      return this.snapshot.notificationPermission;
    }
    const channel = translate(this.snapshot.settings.language, 'notif.channel');
    const permission = await this.notifier.request(channel).catch((): PermissionState => 'denied');
    this.patch({ notificationPermission: permission });
    if (permission === 'granted') await this.updateUserData({ notifications: { ...this.snapshot.userData.notifications, enabled: true } });
    return permission;
  };

  markInboxRead = (ids?: readonly string[]): Promise<void> =>
    this.notificationTask(async () => {
      const marks = (entry: InboxEntry): boolean => ids === undefined || ids.includes(entry.id);
      if (this.app === null || this.notificationState.inbox.every((entry) => entry.read || !marks(entry))) return;
      await this.saveNotificationState({
        ...this.notificationState,
        inbox: this.notificationState.inbox.map((entry) => (marks(entry) ? { ...entry, read: true } : entry)),
      });
    });

  clearInbox = (): Promise<void> =>
    this.notificationTask(async () => {
      const cleared = this.notificationState.inbox;
      if (this.app === null || cleared.length === 0) return;
      const windowMs = await undoWindowMs();
      await this.saveNotificationState({ ...this.notificationState, inbox: [] });
      this.undos.offer(
        'inbox',
        () =>
          this.notificationTask(async () => {
            if (this.app === null) return;
            await this.saveNotificationState({ ...this.notificationState, inbox: trimInbox([...this.notificationState.inbox, ...cleared], new Date()) });
          }),
        windowMs,
      );
    });

  private notificationsExport(): string {
    const { pending, inbox, sent } = this.notificationState;
    return JSON.stringify({ preferences: this.snapshot.userData.notifications, inbox, scheduled: pending, sent }, null, 2);
  }

  saveSleepEdit = (request: SleepEditRequest): Promise<SleepEditOutcome> =>
    this.exclusive(async () => {
      try {
        const row = this.deviceRow;
        if (row === null) throw new AppError('error.noBandPaired');
        const { sleepEdits, days } = this.snapshot;
        const problem = validateSleepEdit(request, otherSleepSpans(days, sleepEdits, request), nowSeconds());
        if (problem !== null) return problem;
        const previous = request.id === null ? null : (sleepEdits.find((e) => e.id === request.id) ?? null);
        await this.requireApp().store.saveSleepEdit({
          id: request.id,
          deviceId: row.id,
          targetOnset: request.targetOnset,
          targetOffset: request.targetOffset,
          onset: request.onset,
          offset: request.offset,
          createdAt: nowSeconds(),
          removed: false,
          ...(previous?.role === undefined ? {} : { role: previous.role }),
        });
        await this.recompute(row.id, recomputeFrom(request, previous));
        return 'saved';
      } catch (error) {
        this.fail(error);
        return 'error';
      } finally {
        this.patch({ syncProgress: null });
      }
    });

  removeDetectedSleep = (item: EditableSleep): Promise<boolean> =>
    this.exclusive(async () => {
      try {
        const row = this.deviceRow;
        if (row === null || item.editId !== null || item.removed || item.targetOnset === null || item.targetOffset === null) return false;
        await this.requireApp().store.saveSleepEdit({
          id: null,
          deviceId: row.id,
          targetOnset: item.targetOnset,
          targetOffset: item.targetOffset,
          onset: item.onset,
          offset: item.offset,
          createdAt: nowSeconds(),
          removed: true,
        });
        await this.recompute(row.id, recomputeFrom({ onset: item.onset, targetOnset: item.targetOnset }, null));
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      } finally {
        this.patch({ syncProgress: null });
      }
    });

  setSleepRole = (item: EditableSleep, action: SleepRoleAction): Promise<SleepRoleUndo | null> =>
    this.exclusive(async () => {
      try {
        const row = this.deviceRow;
        if (row === null || item.removed) return null;
        const request = sleepRoleRequest(item, action, this.snapshot.sleepEdits);
        if (request === null) return null;
        const previous = request.id === null ? null : (this.snapshot.sleepEdits.find((e) => e.id === request.id) ?? null);
        const savedId = await this.requireApp().store.saveSleepEdit({
          id: request.id,
          deviceId: row.id,
          targetOnset: request.targetOnset,
          targetOffset: request.targetOffset,
          onset: request.onset,
          offset: request.offset,
          createdAt: nowSeconds(),
          removed: false,
          role: request.role,
        });
        await this.recompute(row.id, recomputeFrom(request, previous));
        return sleepRoleUndo(request, savedId, previous);
      } catch (error) {
        this.fail(error);
        return null;
      } finally {
        this.patch({ syncProgress: null });
      }
    });

  undoSleepRole = (undo: SleepRoleUndo): Promise<boolean> =>
    this.exclusive(async () => {
      try {
        const row = this.deviceRow;
        if (row === null) return false;
        const { store } = this.requireApp();
        const id = undo.kind === 'delete' ? undo.id : undo.edit.id;
        const current = this.snapshot.sleepEdits.find((e) => e.id === id) ?? null;
        if (current === null) return false;
        if (undo.kind === 'delete') {
          if (!(await store.deleteSleepEdit(row.id, undo.id))) return false;
          await this.recompute(row.id, recomputeFrom(current, null));
        } else {
          await store.saveSleepEdit({ ...undo.edit, deviceId: row.id });
          await this.recompute(row.id, recomputeFrom(undo.edit, current));
        }
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      } finally {
        this.patch({ syncProgress: null });
      }
    });

  deleteSleepEdit = (id: number): Promise<boolean> =>
    this.exclusive(async () => {
      try {
        const row = this.deviceRow;
        const edit = this.snapshot.sleepEdits.find((e) => e.id === id) ?? null;
        if (row === null || edit === null) return false;
        if (!(await this.requireApp().store.deleteSleepEdit(row.id, id))) return false;
        await this.recompute(row.id, recomputeFrom(edit, null));
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      } finally {
        this.patch({ syncProgress: null });
      }
    });

  private patchHealthConnect(change: Partial<HealthConnectView>): void {
    this.patch({ healthConnect: { ...this.snapshot.healthConnect, ...change } });
  }

  private healthConnectTask<T>(task: () => Promise<T>, fallback: T): Promise<T> {
    if (this.wipe !== null) return Promise.resolve(fallback);
    const run = this.healthConnectChain.then(task).catch(() => fallback);
    this.healthConnectChain = run.then(() => undefined);
    return run;
  }

  private async saveHealthConnectState(state: HealthConnectState): Promise<void> {
    await this.requireApp().store.setSetting(HEALTH_CONNECT_STATE_KEY, serializeHealthConnectState(state));
    this.patchHealthConnect({ state });
  }

  private async readGranted(): Promise<void> {
    try {
      this.patchHealthConnect({ granted: [...(await this.healthConnect.grantedPermissions())] });
    } catch {
      this.patchHealthConnect({ granted: [] });
    }
  }

  refreshHealthConnect = (): Promise<void> =>
    this.healthConnectTask(async () => {
      let availability: HealthConnectView['availability'];
      try {
        availability = await this.healthConnect.availability();
      } catch {
        availability = 'not-installed';
      }
      this.patchHealthConnect({ availability });
      if (availability === 'available') await this.readGranted();
      else this.patchHealthConnect({ granted: [] });
    }, undefined);

  setHealthConnectType = (type: HcDataType, enabled: boolean): Promise<boolean> =>
    this.healthConnectTask(async () => {
      const current = this.snapshot.healthConnect.state;
      const state: HealthConnectState = isExportType(type)
        ? { ...current, export: { ...current.export, [type]: enabled } }
        : { ...current, import: { ...current.import, [type]: enabled } };
      if (type === 'steps' && !enabled) {
        state.steps = [];
        state.lastStepsImportS = null;
      }
      if (!enabled) state.changeTokens = withoutToken(state.changeTokens, type);
      await this.saveHealthConnectState(state);
      if (!enabled || this.snapshot.healthConnect.availability !== 'available') return true;
      const permission = permissionFor(type);
      const key = permissionKey(permission);
      if (this.snapshot.healthConnect.granted.includes(key)) return true;
      const granted = await this.healthConnect.requestPermissions([permission]);
      this.patchHealthConnect({ granted: [...granted] });
      return granted.has(key);
    }, false);

  setHealthConnectTypes = (types: readonly HcDataType[], enabled: boolean): Promise<HcDataType[]> =>
    this.healthConnectTask(async () => {
      const view = this.snapshot.healthConnect;
      const result = await switchHealthConnectTypes(this.healthConnect, { state: view.state, granted: view.granted, availability: view.availability, types, enabled });
      await this.saveHealthConnectState(result.state);
      this.patchHealthConnect({ granted: result.granted });
      return result.on;
    }, []);

  setHealthConnectSleepStages = (enabled: boolean): Promise<void> =>
    this.healthConnectTask(async () => {
      await this.saveHealthConnectState({ ...this.snapshot.healthConnect.state, sleepStages: enabled });
    }, undefined);

  setHealthConnectAfterSync = (enabled: boolean): Promise<void> =>
    this.healthConnectTask(async () => {
      await this.saveHealthConnectState({ ...this.snapshot.healthConnect.state, afterBandSync: enabled });
    }, undefined);

  requestHealthConnectAccess = (): Promise<void> =>
    this.healthConnectTask(async () => {
      if (this.snapshot.healthConnect.availability !== 'available') return;
      const granted = await this.healthConnect.requestPermissions(wantedPermissions(this.snapshot.healthConnect.state));
      this.patchHealthConnect({ granted: [...granted] });
    }, undefined);

  syncHealthConnect = (): Promise<void> => {
    if (this.healthConnectRun !== null) return this.healthConnectRun;
    const run = this.healthConnectTask(async () => {
      if (this.app === null || this.snapshot.healthConnect.availability !== 'available') return;
      // Health Connect lets an app that is not on screen write, but not read.
      const writeOnly = !isIos() && AppState.currentState !== 'active';
      const { state } = this.snapshot.healthConnect;
      this.patchHealthConnect({ syncing: true });
      try {
        const outcome = await runHealthConnectSync({
          api: this.healthConnect,
          state: writeOnly ? withoutImports(state) : state,
          days: this.snapshot.days,
          exercises: this.snapshot.days.flatMap((day) => dayEntries(this.snapshot.days, day, this.snapshot.activities)),
          exportAllowed: this.snapshot.settings.dataSource === 'band' && this.deviceRow !== null,
          heartRate: (fromS, toS) => this.exportedHeartRate(fromS, toS),
          firstSampleS: () => this.firstBandSample(),
          importBody: (entries, withBodyFat, withLeanMass) => this.importBodyEntries(entries, withBodyFat, withLeanMass),
          sleepStages: (fromS, toS) => this.sleepStagesBetween(fromS, toS),
          activeKcal: (day) => {
            const { userData, bodyMeasurements, profile } = this.snapshot;
            return caloriesForDay(day, userData, currentWeightKg(bodyMeasurements, userData.weightKg), profile).estimate?.activeKcal ?? null;
          },
          importExercises: (entries) => this.importActivities(entries),
          removeImportedExercise: (id) => this.removeImportedActivity(id),
          importPeriods: (periods) => this.importCyclePeriods(periods),
          cyclePeriods: this.snapshot.cycle.periods,
          ownPackage: OPENHOOP_PACKAGE,
          nowS: nowSeconds(),
          version: Date.now(),
          tzOffsetAt: (unixS) => deviceTzOffsetS(new Date(unixS * 1000)),
        });
        await this.saveHealthConnectState({
          ...this.snapshot.healthConnect.state,
          heartRateCursorS: outcome.heartRateCursorS,
          heartRateRewrite: outcome.heartRateRewrite,
          lastImportS: outcome.lastImportS,
          lastStepsImportS: outcome.lastStepsImportS,
          steps: outcome.steps,
          changeTokens: outcome.changeTokens,
          importedExercises: outcome.importedExercises,
          menstruationDays: outcome.menstruationDays,
          lastSync: writeOnly ? keepImportResults(state.lastSync, outcome.report) : outcome.report,
        });
        await this.readGranted();
      } catch {
        this.fail(new AppError('error.healthConnectSync'));
      } finally {
        this.patchHealthConnect({ syncing: false });
      }
    }, undefined).finally(() => {
      this.healthConnectRun = null;
    });
    this.healthConnectRun = run;
    return run;
  };

  openHealthConnectSettings = (): void => {
    try {
      this.healthConnect.openSettings();
    } catch {
      this.fail(new AppError('error.healthConnect'));
    }
  };

  installHealthConnect = async (): Promise<void> => {
    try {
      await this.healthConnect.openStore();
    } catch {
      this.fail(new AppError('error.healthConnect'));
    }
  };
  saveActivity = (draft: ActivityDraft, id?: number): Promise<number | null> =>
    this.exclusive(async () => {
      try {
        const device = this.deviceRow;
        if (device === null) throw new AppError('activity.error.noBand');
        const { route, ...fields } = draft;
        const input = checkActivityInput({ ...fields, deviceId: device.id });
        const metrics = await this.metricsFor(device.id, input, this.snapshot.days);
        const previous = id === undefined ? null : await this.activityStore().get(id);
        const since = Math.min(input.start, previous?.start ?? input.start);
        const now = nowSeconds();
        const saved =
          route === undefined
            ? await this.activityStore().save(input, metrics, now, id)
            : await this.requireApp().store.driver.transaction(async (tx) => {
                const row = await bindActivityStore(tx).save(input, metrics, now, id);
                await saveRoute(tx, row.id, route);
                return row;
              });
        if (previous !== null && previous.deletedAt === null && sameTimes(previous, input)) {
          await this.loadActivities();
        } else if (input.source === 'live') {
          this.patch({ syncProgress: this.progressView('compute', 0, null, 0, 0) });
          try {
            await this.recompute(device.id, since);
          } finally {
            this.patch({ syncProgress: null });
          }
        } else {
          await this.loadActivities();
          await this.afterActivityChange(since);
        }
        return saved.id;
      } catch (error) {
        this.fail(error instanceof ActivityInputError || error instanceof RouteInputError ? new AppError('activity.error.invalid') : error);
        return null;
      }
    });

  deleteActivity = (target: DeleteTarget): Promise<boolean> =>
    this.exclusive(async () => {
      try {
        await this.finishPendingDelete();
        const device = this.deviceRow;
        if (device === null) throw new AppError('activity.error.noBand');
        const activities = this.activityStore();
        const windowMs = await undoWindowMs();
        const now = nowSeconds();
        let id: number;
        let since: number;
        let created = false;
        if (target.kind === 'activity') {
          const row = await activities.get(target.id);
          if (row === null || row.deviceId !== device.id) throw new AppError('activity.error.missing');
          id = row.id;
          since = row.start;
        } else {
          const existing = await activities.findDetected(device.id, target.workout.start);
          since = existing?.start ?? target.workout.start;
          if (existing !== null) {
            id = existing.id;
          } else {
            const w = target.workout;
            const end = spanProblem(w.start, w.end) === null ? w.end : w.start + ACTIVITY_MIN_S;
            const draft: ActivityInput = { deviceId: device.id, source: 'auto', detectedStart: w.start, type: 'other', start: w.start, end, paused: [], note: null };
            id = (await activities.save(draft, NO_METRICS, now)).id;
            created = true;
          }
        }
        await activities.setDeleted(id, now, now);
        this.pendingCreated = created;
        this.pendingTimer = setTimeout(() => {
          void this.exclusive(() => (this.snapshot.pendingDelete?.id === id ? this.finishPendingDelete() : Promise.resolve())).catch((error: unknown) =>
            this.fail(error),
          );
        }, windowMs);
        this.patch({ pendingDelete: { id, until: Date.now() + windowMs } });
        await this.loadActivities();
        await this.afterActivityChange(since);
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });

  mergeEntries = (targets: readonly MergeTarget[], type?: string): Promise<MergeOutcome> =>
    this.exclusive(async (): Promise<MergeOutcome> => {
      try {
        await this.finishPendingDelete();
        const device = this.deviceRow;
        if (device === null) throw new AppError('activity.error.noBand');
        const rows = this.snapshot.activities;
        const starts = targets.map((target) => mergeTargetStart(target, rows));
        const known = starts.filter((s): s is number => s !== null);
        if (known.length !== starts.length) return { ok: false, problem: 'missing' };
        if (known.length < 2) return { ok: false, problem: 'too-few' };
        const start = Math.min(...known);
        const { days, profile, observedMaxHr, algoChoices } = this.snapshot;
        const ref = activeLoadReference(days, profile, observedMaxHr, algoChoices, start, new Date(start * 1000).getFullYear());
        const result = await mergeStoredActivities(
          this.requireApp().store,
          targets.flatMap((target) => (target.kind === 'activity' ? [target.id] : [])),
          {
            tzOffsetS: deviceTzOffsetS(new Date(start * 1000)),
            now: nowSeconds(),
            ref,
            asleep: sleepSpans(days),
            detected: targets.flatMap((target) => (target.kind === 'detected' ? [detectedMergeInput(device.id, target.workout)] : [])),
            ...(type === undefined ? {} : { type }),
          },
        );
        if (!result.ok) return { ok: false, problem: result.problem };
        await this.loadActivities();
        await this.afterActivityChange(start);
        return { ok: true, id: result.merged.id };
      } catch (error) {
        this.fail(error instanceof ActivityInputError || error instanceof RouteInputError ? new AppError('activity.error.invalid') : error);
        return { ok: false, problem: 'error' };
      }
    });

  splitMerged = (id: number): Promise<boolean> =>
    this.exclusive(async () => {
      try {
        const device = this.deviceRow;
        if (device === null) throw new AppError('activity.error.noBand');
        const row = this.snapshot.activities.find((a) => a.id === id) ?? null;
        const restored = await unmergeActivity(this.requireApp().store, id, nowSeconds());
        if (restored === null) return false;
        await this.loadActivities();
        await this.afterActivityChange(row?.start ?? null);
        return true;
      } catch (error) {
        this.fail(error);
        return false;
      }
    });

  undoDelete = (): Promise<void> =>
    this.exclusive(async () => {
      const pending = this.snapshot.pendingDelete;
      if (pending === null) return;
      this.clearPendingTimer();
      try {
        const activities = this.activityStore();
        const row = await activities.get(pending.id);
        if (this.pendingCreated) await activities.remove(pending.id);
        else await activities.setDeleted(pending.id, null, nowSeconds());
        await this.loadActivities();
        if (row !== null) await this.afterActivityChange(row.start);
      } catch (error) {
        this.fail(error);
      } finally {
        this.pendingCreated = false;
        this.patch({ pendingDelete: null });
      }
    });

  private clearPendingTimer(): void {
    if (this.pendingTimer !== null) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
  }

  private async finishPendingDelete(): Promise<void> {
    this.clearPendingTimer();
    if (this.snapshot.pendingDelete === null) return;
    this.pendingCreated = false;
    this.patch({ pendingDelete: null });
    await this.activityStore().purgeDeleted(null);
    await this.loadActivities();
  }

  private settingsFileText(): string {
    const { device, settings } = this.snapshot;
    const band =
      this.deviceRow === null || settings.dataSource !== 'band'
        ? null
        : bandFactsOf({ name: device.name, model: device.model, ownerSince: settings.ownerSince, configSnapshot: device.configSnapshot });
    return buildSettingsFile(settingsNowOf(this.snapshot), band, { at: new Date(), appVersion: Constants.expoConfig?.version ?? '0' });
  }

  exportSettings = async (): Promise<void> => {
    try {
      this.requireApp();
      await this.exclusive(() => shareTextFile(SETTINGS_FILE_NAME, this.settingsFileText(), 'application/json'));
    } catch (error) {
      this.fail(error);
    }
  };

  applySettingsFile = async (file: SettingsFile): Promise<boolean> => {
    try {
      const { store } = this.requireApp();
      const done = await applySettingsPlan(
        {
          updateSettings: this.updateSettings,
          updateProfile: this.updateProfile,
          updateUserData: this.updateUserData,
          saveAlarm: async (plan) => {
            const { skip, oneDay } = this.snapshot.alarm.plan;
            await this.storeAlarmPlan({ ...plan, skip, oneDay: oneDayFor(oneDay, plan.days) });
            if (this.deviceRow !== null) void this.reapplyAlarm();
          },
          saveEcgWrist: async (wrist) => {
            await store.setSetting(ECG_WRIST_KEY, wrist);
            this.patch({ ecgWrist: wrist });
          },
          setHighRate: this.motionActionSet.setHighRate,
          setAutoSets: this.motionActionSet.setAutoSets,
          setAlgoChoice: this.setAlgoChoice,
        },
        planSettings(file, settingsNowOf(this.snapshot)),
      );
      const start = file.band?.ownerSince ?? null;
      if (start !== null && (await this.bandDevices()).length === 0) {
        await store.setSetting(START_FROM_FILE_KEY, start);
        if (this.snapshot.settings.dataSource === 'band') this.patch({ settings: { ...this.snapshot.settings, suggestedStart: start } });
      }
      return done;
    } catch (error) {
      this.fail(error);
      return false;
    }
  };

  exportData = async (content: ExportContent = 'all', options: { withSettings?: boolean } = {}): Promise<void> => {
    const app = this.requireApp();
    if (this.exportAbort !== null) return;
    const abort = new AbortController();
    this.exportAbort = abort;
    const show = (progress: ExportStepProgress | null): void => {
      if (abort.signal.aborted) return;
      this.patch({ exportProgress: progress === null ? null : { content, ...progress } });
    };
    const stopIfCancelled = (): void => {
      if (abort.signal.aborted) throw new ExportCancelledError();
    };
    this.patch({ exportProgress: { content, step: 'waiting', fraction: null } });
    try {
      await this.exclusive(async () => {
        stopIfCancelled();
        const firstFiles: Record<string, string> = options.withSettings === true && (content === 'all' || content === 'csv' || content === 'json') ? { [SETTINGS_ENTRY]: this.settingsFileText() } : {};
        const sessions = content === 'kept' ? {} : await rawSessionExports().catch((): Record<string, string> => ({}));
        const extras =
          content === 'sessions' || content === 'kept'
            ? sessions
            : {
                'console_lines.csv': await consoleLinesCsv(app.store),
                'notifications.json': this.notificationsExport(),
                'journal.json': JSON.stringify(this.snapshot.userData.journal, null, 2),
                'health-connect.json': JSON.stringify(this.snapshot.healthConnect.state, null, 2),
                ...sessions,
              };
        stopIfCancelled();
        return exportAll(app, exportCsvParts, extras, {
          content,
          jsonFor: exportJsonParts,
          keptFiles: content === 'kept' ? keptFiles() : [],
          firstFiles,
          estimate: exportRowEstimate,
          onProgress: show,
          signal: abort.signal,
        });
      });
    } catch (error) {
      if (!abort.signal.aborted) this.fail(error);
    } finally {
      if (this.exportAbort === abort) {
        this.exportAbort = null;
        this.patch({ exportProgress: null });
      }
    }
  };

  cancelExport = (): void => {
    const progress = this.snapshot.exportProgress;
    if (this.exportAbort === null || progress === null) return;
    this.exportAbort.abort();
    this.patch({ exportProgress: { ...progress, step: 'stopping', fraction: null } });
  };

  exportDays = async (): Promise<void> => {
    const app = this.requireApp();
    try {
      await this.exclusive(async () => {
        const row = this.deviceRow;
        const records = row === null ? [] : await app.store.listDays(row.id, EARLIEST_DAY, LATEST_DAY);
        if (records.length === 0) throw new AppError('error.noDaysToExport');
        const data = buildDaysExport(records, { generatedAt: new Date(), appVersion: Constants.expoConfig?.version ?? '0' });
        await shareTextFile(DAYS_FILE_NAME, serializeDaysExport(data), 'application/json');
      });
    } catch (error) {
      this.fail(error);
    }
  };

  storageStats = async (): Promise<StorageStats | null> => {
    if (this.app === null) return null;
    try {
      return await readStorageStats(this.app.driver);
    } catch {
      return null;
    }
  };

  chargeHistory = async (sinceS: number): Promise<number[]> => {
    if (this.app === null || this.deviceRow === null) return [];
    try {
      return await chargeStartsSince(this.app.store, this.deviceRow.id, sinceS);
    } catch {
      return [];
    }
  };

  bandEvents = async (limit: number): Promise<BandEventView[]> => {
    const sync = this.lastSyncAt === null ? null : { at: this.lastSyncAt, counts: this.lastSyncCounts };
    if (this.app === null || this.deviceRow === null) return bandEventViews([], sync, limit);
    try {
      return bandEventViews(await recentBandEvents(this.app.store, this.deviceRow.id, limit), sync, limit);
    } catch {
      return bandEventViews([], sync, limit);
    }
  };

  consoleLines = async (limit: number): Promise<ConsoleLineView[]> => {
    if (this.app === null || this.deviceRow === null) return [];
    try {
      return await latestConsoleLines(this.app.store, this.deviceRow.id, limit);
    } catch {
      return [];
    }
  };

  syncDiagnostics = async (): Promise<SyncDiagnostics> => {
    const unknown: SyncDiagnostics = { unknownFrames: null, missingRecords: null, skippedParts: null, clockOffsetS: null, readPage: null, writePage: null, trimPage: null };
    if (this.app === null || this.deviceRow === null) return unknown;
    return readSyncDiagnostics(this.app.store, this.deviceRow.id);
  };

  wearDetection = async (): Promise<WearDetection | null> => {
    if (this.app === null || this.deviceRow === null) return null;
    try {
      return await latestWearDetection(this.app.store, this.deviceRow.id);
    } catch {
      return null;
    }
  };

  lastSignal = (): SignalSeen | null => this.signals.current();

  private lastNight(): MainNight | null {
    return latestMainNight(this.snapshot.days);
  }

  historySamples = async (): Promise<HistorySamplesView | null> => {
    const night = this.lastNight();
    if (this.app === null || this.deviceRow === null || night === null) return null;
    try {
      return historySamplesView(await this.app.store.samplesBetween(this.deviceRow.id, night.from, night.to), night.from, night.to);
    } catch {
      return null;
    }
  };

  exportHistorySamples = async (): Promise<boolean> => {
    const night = this.lastNight();
    if (this.app === null || this.deviceRow === null || night === null) return false;
    try {
      const rows = await this.app.store.samplesBetween(this.deviceRow.id, night.from, night.to);
      await shareCsvFile(HISTORY_SAMPLES_FOLDER, historySamplesFileName(nowSeconds()), historySamplesCsv(rows, (t) => deviceTzOffsetS(new Date(t * 1000))));
      return true;
    } catch {
      return false;
    }
  };

  private async pruneRaw(): Promise<void> {
    const app = this.app;
    if (app === null) return;
    this.rawPruneRun.stop();
    try {
      if (await sampleFillPending(app.store)) return;
      await applyRawRetention((deviceId, beforeS) => this.rawPruneRun.start(startRawPrune(app.store, deviceId, beforeS)), this.deviceRow?.id ?? null, this.snapshot.userData.rawRetentionDays, nowSeconds());
    } catch (error) {
      this.fail(error);
    }
  }

  // Runs on the exclusive queue. Work on the queues below never waits for that queue, or this would lock up.
  private async quietOtherQueues(wipe: { deleting: boolean }): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const quiet = async (): Promise<void> => {
      await this.healthConnectChain;
      await this.notificationChain;
      let last: Promise<void>;
      do {
        last = this.userDataChain;
        await last;
      } while (last !== this.userDataChain);
      wipe.deleting = true;
    };
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AppError('error.wipeWaits')), WIPE_WAIT_MS);
    });
    try {
      await Promise.race([quiet(), tooLong]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async deleteEverything(app: AppStore): Promise<void> {
    const wipe = { deleting: false };
    this.wipe = wipe;
    try {
      await this.quietOtherQueues(wipe);
      this.rawPruneRun.stop();
      const conn = this.conn;
      if (conn !== null && conn.session.isConnected && this.snapshot.alarm.armed !== null) await cancelAlarm(conn.session).catch(() => undefined);
      await this.dropConnection();
      await wipeAllData(app.driver);
      this.undos.clear();
      await app.driver.exec('VACUUM').catch(() => undefined);
      this.notificationState = emptyNotificationState();
      const wiped = wipedState(this.snapshot);
      setNetworkPrefs(wiped.userData.network);
      setThemePreference(wiped.userData.theme);
      this.deviceRow = null;
      this.demoBand = null;
      this.signals.clear();
      this.connection = 'disconnected';
      this.patch(wiped);
    } finally {
      this.wipe = null;
    }
  }

  deleteAllData = async (): Promise<boolean> => {
    const app = this.requireApp();
    if (this.snapshot.backup.restoreUndone) await this.backupFlow.acceptRestoreUndone().catch(() => undefined);
    await this.endLive();
    await this.streams.releaseAll();
    try {
      await this.exclusive(() => this.deleteEverything(app));
      deleteAllRawSessions();
      removeAllKept(keptShelf());
      this.patchBackup({ kept: [] });
    } catch (error) {
      this.fail(error);
      return false;
    }
    removeLeftoverShares();
    this.smartWake.cancel();
    await this.notifier.cancelAll().catch(() => undefined);
    await this.loadActiveDevice();
    void this.refreshWidgets();
    return true;
  };

  listDonationDays = async (): Promise<DonationDay[]> => {
    if (this.app === null || this.snapshot.settings.dataSource !== 'band') return [];
    return listStoredDonationDays(this.app.store, nowSeconds());
  };

  buildDonation = (days: readonly string[], onProgress: (progress: DonationProgress) => void, signal: AbortSignal): Promise<BuiltDonation> => {
    const app = this.requireApp();
    return this.exclusive(async () => {
      const workspace = createDonationWorkspace(new Date());
      try {
        const result = await buildDonationParts({
          store: app.store,
          days,
          nowS: nowSeconds(),
          appVersion: Constants.expoConfig?.version ?? '0',
          code: donationCode(getRandomBytes),
          openPart: async (fileName) => filePartSink(workspace, fileName),
          onProgress,
          signal,
        });
        return { ...result, workspaceUri: workspace.uri };
      } catch (error) {
        removeWorkspace(workspace.uri);
        throw error;
      }
    });
  };

  saveDonation = async (built: BuiltDonation): Promise<SaveOutcome> => {
    const app = this.requireApp();
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    const remembered = platform === 'android' ? (await app.store.getSetting(DONATION_FOLDER_KEY)) || null : null;
    const outcome = await saveDonationParts(
      new Directory(built.workspaceUri),
      built.parts.map((part) => part.fileName),
      remembered,
      platform,
    );
    if (outcome.kind === 'saved' && platform === 'android' && outcome.folderUri !== remembered) {
      await app.store.setSetting(DONATION_FOLDER_KEY, outcome.folderUri);
    }
    return outcome;
  };

  shareDonationPart = (built: BuiltDonation, fileName: string): Promise<void> => sharePartFile(new Directory(built.workspaceUri), fileName);

  discardDonation = (built: BuiltDonation): void => {
    removeWorkspace(built.workspaceUri);
  };

  private appData(): AppData {
    const { live: _live, syncProgress: _syncProgress, pendingDelete: _pendingDelete, undoOffer: _undoOffer, ecgLive: _ecgLive, rawLive: _rawLive, exportProgress: _exportProgress, ...snapshot } = this.snapshot;
    return {
      ...snapshot,
      sleepEditLimits: { napMaxS: MANUAL_NAP_MAX_S, sleepMaxS: EDITED_SLEEP_MAX_S },
      scan: this.scan,
      pair: this.pair,
      unpairBand: this.unpairBand,
      sync: this.sync,
      startLive: this.startLive,
      reportLiveLoad: this.reportLiveLoad,
      readBandConfig: this.readBandConfig,
      bandActions: this.bandActionSet,
      alarmActions: this.alarmActionSet,
      ecgActions: this.ecgActionSet,
      rawStreams: this.rawStreamSet,
      motionActions: this.motionActionSet,
      stopLive: this.stopLive,
      exportData: this.exportData,
      cancelExport: this.cancelExport,
      exportDays: this.exportDays,
      exportSettings: this.exportSettings,
      applySettingsFile: this.applySettingsFile,
      storageStats: this.storageStats,
      chargeHistory: this.chargeHistory,
      bandEvents: this.bandEvents,
      consoleLines: this.consoleLines,
      syncDiagnostics: this.syncDiagnostics,
      wearDetection: this.wearDetection,
      lastSignal: this.lastSignal,
      historySamples: this.historySamples,
      exportHistorySamples: this.exportHistorySamples,
      deleteAllData: this.deleteAllData,
      listDonationDays: this.listDonationDays,
      buildDonation: this.buildDonation,
      saveDonation: this.saveDonation,
      shareDonationPart: this.shareDonationPart,
      discardDonation: this.discardDonation,
      backupActions: this.backupFlow,
      backgroundSyncActions: this.backgroundActionSet,
      updateProfile: this.updateProfile,
      setAlgoChoice: this.setAlgoChoice,
      previewCalculation: this.previewCalculation,
      updateSettings: this.updateSettings,
      updateUserData: this.updateUserData,
      reviseUserData: this.reviseUserData,
      saveBodyMeasurement: this.saveBodyMeasurement,
      removeBodyMeasurement: this.removeBodyMeasurement,
      saveJournalNote: this.saveJournalNote,
      removeJournalNote: this.removeJournalNote,
      saveLabResult: this.saveLabResult,
      removeLabResult: this.removeLabResult,
      saveCuffReading: this.saveCuffReading,
      removeCuffReading: this.removeCuffReading,
      importVendorFiles: this.importVendorFiles,
      importSampleFiles: this.importSampleFiles,
      removeVendorData: this.removeVendorData,
      savePeriod: this.savePeriod,
      removePeriod: this.removePeriod,
      saveSymptom: this.saveSymptom,
      removeSymptom: this.removeSymptom,
      savePregnancy: this.savePregnancy,
      removePregnancy: this.removePregnancy,
      removeAllCycleData: this.removeAllCycleData,
      strengthActions: this.strengthActionSet,
      heartRateBetween: this.heartRateBetween,
      spo2Between: this.spo2Between,
      hrvSeries: this.hrvSeries,
      skinTempSeries: this.skinTempSeries,
      motionSeries: this.motionSeries,
      heartRateSignal: this.heartRateSignal,
      respiratorySeries: this.respiratorySeries,
      beatIntervalsCsv: this.beatIntervalsCsv,
      sleepStagesBetween: this.sleepStagesBetween,
      routeFor: this.routeFor,
      routesFor: this.routesFor,
      saveSleepEdit: this.saveSleepEdit,
      deleteSleepEdit: this.deleteSleepEdit,
      removeDetectedSleep: this.removeDetectedSleep,
      setSleepRole: this.setSleepRole,
      undoSleepRole: this.undoSleepRole,
      saveActivity: this.saveActivity,
      deleteActivity: this.deleteActivity,
      undoDelete: this.undoDelete,
      undoRemoval: this.undoRemoval,
      mergeEntries: this.mergeEntries,
      splitMerged: this.splitMerged,
      clearNotice: this.clearNotice,
      refreshNotifications: this.refreshNotifications,
      checkForUpdate: this.checkForUpdate,
      dismissWhatsNew: this.dismissWhatsNew,
      setNotificationsEnabled: this.setNotificationsEnabled,
      requestNotificationPermission: this.requestNotificationPermission,
      refreshWidgets: this.refreshWidgets,
      refreshWidgetsAfterPin: this.refreshWidgetsAfterPin,
      markInboxRead: this.markInboxRead,
      clearInbox: this.clearInbox,
      refreshHealthConnect: this.refreshHealthConnect,
      setHealthConnectType: this.setHealthConnectType,
      setHealthConnectTypes: this.setHealthConnectTypes,
      setHealthConnectAfterSync: this.setHealthConnectAfterSync,
      setHealthConnectSleepStages: this.setHealthConnectSleepStages,
      requestHealthConnectAccess: this.requestHealthConnectAccess,
      syncHealthConnect: this.syncHealthConnect,
      openHealthConnectSettings: this.openHealthConnectSettings,
      installHealthConnect: this.installHealthConnect,
    };
  }
}

let shared: AppController | null = null;

export function appController(): AppController {
  shared ??= new AppController();
  return shared;
}
