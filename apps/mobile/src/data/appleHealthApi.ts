import { requireOptionalNativeModule } from 'expo';
import { Linking } from 'react-native';
import type { HealthConnectRecord, Permission, RecordType, SleepSessionRecord } from 'react-native-health-connect';

import { HC_SLEEP_STAGE, exerciseName } from '@/lib/healthConnectMapping';

import type { HcAvailability, HealthConnectApi } from './healthConnectApi';

export interface AppleHealthSample {
  type: string;
  start: number;
  end: number;
  value: number;
  id: string;
  version: number;
  manual: boolean;
  activity: string;
  /** Empty for sleep without a stage, and for everything that is not sleep. */
  stage: AppleSleepStage;
  /** When the night of this sleep sample ends; 0 for everything that is not sleep. */
  nightEnd: number;
}

export type AppleSleepStage = '' | 'awake' | 'light' | 'deep' | 'rem';

export interface AppleHealthModule {
  availability(): Promise<string>;
  granted(): Promise<string[]>;
  request(write: string[], read: string[]): Promise<void>;
  save(samples: AppleHealthSample[]): Promise<number>;
  deleteOwn(type: string, fromS: number, toS: number): Promise<void>;
  readSamples(type: string, fromS: number, toS: number): Promise<{ id: string; time: number; value: number; source: string }[]>;
  dailySteps(fromS: number, toS: number): Promise<{ day: string; steps: number; sources: string[] }[]>;
}

const HEALTH_APP_URL = 'x-apple-health://';
const SAVE_CHUNK = 500;
const RECORDED_MANUALLY = 3;
const AVAILABILITIES: readonly HcAvailability[] = ['unsupported', 'not-entitled', 'available'];

function seconds(iso: string): number {
  return Math.floor(Date.parse(iso) / 1000);
}

type SampleBase = Pick<AppleHealthSample, 'type' | 'id' | 'version' | 'manual' | 'activity' | 'stage' | 'nightEnd'>;

function base(record: HealthConnectRecord): SampleBase {
  const { metadata } = record;
  return {
    type: record.recordType,
    id: metadata?.clientRecordId ?? '',
    version: metadata?.clientRecordVersion ?? 0,
    manual: metadata?.recordingMethod === RECORDED_MANUALLY,
    activity: 'other',
    stage: '',
    nightEnd: 0,
  };
}

function point(record: HealthConnectRecord, iso: string, value: number): AppleHealthSample {
  const t = seconds(iso);
  return { ...base(record), start: t, end: t, value };
}

function span(record: HealthConnectRecord, startIso: string, endIso: string, value: number): AppleHealthSample {
  return { ...base(record), start: seconds(startIso), end: seconds(endIso), value };
}

function appleStage(stage: number): AppleSleepStage {
  switch (stage) {
    case HC_SLEEP_STAGE.wake:
      return 'awake';
    case HC_SLEEP_STAGE.light:
      return 'light';
    case HC_SLEEP_STAGE.deep:
      return 'deep';
    case HC_SLEEP_STAGE.rem:
      return 'rem';
    default:
      return '';
  }
}

/** Apple Health has no session with stages in it: each stage is a sample of its own, and time without a stage stays plain sleep. */
function sleepSamples(record: SleepSessionRecord): AppleHealthSample[] {
  const whole = { ...span(record, record.startTime, record.endTime, 0), nightEnd: seconds(record.endTime) };
  if (record.stages === undefined || record.stages.length === 0) return [whole];
  const out: AppleHealthSample[] = [];
  const add = (start: number, end: number, stage: AppleSleepStage): void => {
    if (end > start) out.push({ ...whole, id: `${whole.id}.${start}`, start, end, stage });
  };
  let at = whole.start;
  for (const { startTime, endTime, stage } of record.stages) {
    const start = Math.max(seconds(startTime), at);
    const end = Math.min(seconds(endTime), whole.end);
    if (end <= start) continue;
    add(at, start, '');
    add(start, end, appleStage(stage));
    at = end;
  }
  add(at, whole.end, '');
  return out;
}

export function appleSamples(record: HealthConnectRecord): AppleHealthSample[] {
  switch (record.recordType) {
    case 'HeartRate': {
      const shared = base(record);
      return record.samples.map((sample) => {
        const t = seconds(sample.time);
        return { ...shared, id: `${shared.id}.${t}`, start: t, end: t, value: sample.beatsPerMinute };
      });
    }
    case 'RestingHeartRate':
      return [point(record, record.time, record.beatsPerMinute)];
    case 'OxygenSaturation':
      return [point(record, record.time, record.percentage / 100)];
    case 'RespiratoryRate':
      return [point(record, record.time, record.rate)];
    case 'SleepSession':
      return sleepSamples(record);
    case 'ExerciseSession':
      return [{ ...span(record, record.startTime, record.endTime, 0), activity: exerciseName(record.exerciseType) }];
    case 'ActiveCaloriesBurned':
      return record.energy.unit === 'kilocalories' ? [span(record, record.startTime, record.endTime, record.energy.value)] : [];
    case 'Steps':
      return [span(record, record.startTime, record.endTime, record.count)];
    default:
      return [];
  }
}

function availabilityOf(value: string): HcAvailability {
  return AVAILABILITIES.find((known) => known === value) ?? 'unsupported';
}

function recordTypes(permissions: readonly Permission[], accessType: 'read' | 'write'): string[] {
  return [...new Set(permissions.filter((permission) => permission.accessType === accessType).map((permission) => permission.recordType))];
}

export function createAppleHealth(native: AppleHealthModule | null): HealthConnectApi {
  const module = (): AppleHealthModule => {
    if (native === null) throw new Error('Apple Health is not part of this build');
    return native;
  };
  const granted = async (): Promise<Set<string>> => new Set(await module().granted());
  return {
    async availability() {
      return native === null ? 'unsupported' : availabilityOf(await native.availability());
    },
    grantedPermissions: granted,
    async requestPermissions(permissions) {
      if (permissions.length > 0) await module().request(recordTypes(permissions, 'write'), recordTypes(permissions, 'read'));
      return granted();
    },
    async insert(records) {
      const samples = records.flatMap(appleSamples);
      for (let i = 0; i < samples.length; i += SAVE_CHUNK) await module().save(samples.slice(i, i + SAVE_CHUNK));
      return records.length;
    },
    async deleteOwn(recordType: RecordType, fromS, toS) {
      await module().deleteOwn(recordType, fromS, toS);
    },
    async readAll(recordType, fromS, toS) {
      if (recordType !== 'Weight' && recordType !== 'BodyFat') return [];
      const samples = await module().readSamples(recordType, fromS, toS);
      return samples.map(({ id, time, value, source }) => ({
        metadata: { id, dataOrigin: source },
        time: new Date(time * 1000).toISOString(),
        ...(recordType === 'Weight' ? { weight: { inKilograms: value } } : { percentage: value * 100 }),
      }));
    },
    async stepsByDay(fromS, toS) {
      const days = await module().dailySteps(fromS, toS);
      return days.map(({ day, steps, sources }) => ({ startTime: `${day}T00:00`, result: { COUNT_TOTAL: steps, dataOrigins: sources } }));
    },
    openSettings() {
      void Linking.openURL(HEALTH_APP_URL).catch(() => Linking.openSettings());
    },
    async openStore() {
      await Linking.openURL(HEALTH_APP_URL);
    },
  };
}

export const nativeAppleHealth: HealthConnectApi = createAppleHealth(requireOptionalNativeModule<AppleHealthModule>('OpenHoopHealth'));
