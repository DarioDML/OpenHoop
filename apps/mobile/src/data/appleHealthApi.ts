import { requireOptionalNativeModule } from 'expo';
import { Linking } from 'react-native';
import type { HealthConnectRecord, Permission, RecordType } from 'react-native-health-connect';

import { exerciseName } from '@/lib/healthConnectMapping';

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
}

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

type SampleBase = Pick<AppleHealthSample, 'type' | 'id' | 'version' | 'manual' | 'activity'>;

function base(record: HealthConnectRecord): SampleBase {
  const { metadata } = record;
  return {
    type: record.recordType,
    id: metadata?.clientRecordId ?? '',
    version: metadata?.clientRecordVersion ?? 0,
    manual: metadata?.recordingMethod === RECORDED_MANUALLY,
    activity: 'other',
  };
}

function point(record: HealthConnectRecord, iso: string, value: number): AppleHealthSample {
  const t = seconds(iso);
  return { ...base(record), start: t, end: t, value };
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
      return [{ ...base(record), start: seconds(record.startTime), end: seconds(record.endTime), value: 0 }];
    case 'ExerciseSession':
      return [{ ...base(record), activity: exerciseName(record.exerciseType), start: seconds(record.startTime), end: seconds(record.endTime), value: 0 }];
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
