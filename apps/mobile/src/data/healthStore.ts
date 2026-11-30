import { Platform } from 'react-native';

import { HC_EXPORT_TYPES, type HcDataType } from '@/lib/healthConnectMapping';

import { nativeAppleHealth } from './appleHealthApi';
import { nativeHealthConnect, type HealthConnectApi } from './healthConnectApi';

/** Apple Health has no RMSSD type and lets no app write a skin temperature. */
const NOT_IN_APPLE_HEALTH: readonly HcDataType[] = ['hrv', 'skinTemperature'];

export function phoneHealthStore(): HealthConnectApi {
  return Platform.OS === 'ios' ? nativeAppleHealth : nativeHealthConnect;
}

export function storedByPhone(type: HcDataType): boolean {
  return Platform.OS !== 'ios' || !NOT_IN_APPLE_HEALTH.includes(type);
}

export function writableTypes(): HcDataType[] {
  return HC_EXPORT_TYPES.filter(storedByPhone);
}
