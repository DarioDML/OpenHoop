import { ExpoSpeechRecognitionModule, type ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';
import { Platform } from 'react-native';

import { DICTATION_MIN_ANDROID_API, resolveSpeechLocale, speechLocales, type DictationAvailability } from '@/data/dictation';
import type { Language } from '@/data/types';

import { iosDictation } from './speechEvents';

export type MicrophonePermission = 'granted' | 'denied' | 'blocked';
export type DownloadOutcome = 'finished' | 'started' | 'failed';
export type DictationErrorKind = 'permission' | 'language' | 'quiet' | 'failed';

function androidSupportsOnDevice(): boolean {
  return Platform.OS === 'android' && typeof Platform.Version === 'number' && Platform.Version >= DICTATION_MIN_ANDROID_API;
}

function checkIos(language: Language): DictationAvailability {
  const recogniser = iosDictation;
  if (recogniser === null) return { kind: 'unavailable', reason: 'no-recogniser' };
  const locale = speechLocales(language).find((candidate) => recogniser.supports(candidate));
  return locale === undefined ? { kind: 'unavailable', reason: 'ios' } : { kind: 'ready', locale };
}

export async function checkDictation(language: Language): Promise<DictationAvailability> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return { kind: 'unavailable', reason: 'no-recogniser' };
  if (Platform.OS === 'android' && !androidSupportsOnDevice()) return { kind: 'unavailable', reason: 'android-version' };
  try {
    if (Platform.OS === 'ios') return checkIos(language);
    if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) return { kind: 'unavailable', reason: 'no-recogniser' };
    const { locales, installedLocales } = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    const resolution = resolveSpeechLocale(language, locales, installedLocales);
    if (resolution.kind === 'installed') return { kind: 'ready', locale: resolution.locale };
    if (resolution.kind === 'downloadable') return { kind: 'downloadable', locale: resolution.locale };
    return { kind: 'language-missing' };
  } catch {
    return { kind: 'unavailable', reason: 'no-recogniser' };
  }
}

export async function requestMicrophone(): Promise<MicrophonePermission> {
  if (iosDictation !== null) return iosDictation.requestPermission();
  const response = await ExpoSpeechRecognitionModule.requestMicrophonePermissionsAsync();
  if (response.granted) return 'granted';
  return response.canAskAgain ? 'denied' : 'blocked';
}

export async function startDictation(locale: string): Promise<boolean> {
  if (iosDictation !== null) return iosDictation.start(locale).catch(() => false);
  if (!androidSupportsOnDevice() || !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) return false;
  ExpoSpeechRecognitionModule.start({
    lang: locale,
    requiresOnDeviceRecognition: true,
    continuous: true,
    interimResults: false,
    addsPunctuation: true,
    maxAlternatives: 1,
    recordingOptions: { persist: false },
  });
  return true;
}

export function stopDictation(): void {
  if (iosDictation !== null) void iosDictation.stop().catch(() => undefined);
  else ExpoSpeechRecognitionModule.stop();
}

export function abortDictation(): void {
  if (iosDictation !== null) void iosDictation.abort().catch(() => undefined);
  else ExpoSpeechRecognitionModule.abort();
}

export async function downloadLanguagePack(locale: string): Promise<DownloadOutcome> {
  try {
    const { status } = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale });
    return status === 'download_success' ? 'finished' : 'started';
  } catch {
    return 'failed';
  }
}

export function dictationErrorKind(code: ExpoSpeechRecognitionErrorCode): DictationErrorKind {
  switch (code) {
    case 'not-allowed':
      return 'permission';
    case 'language-not-supported':
      return 'language';
    case 'aborted':
    case 'no-speech':
    case 'speech-timeout':
      return 'quiet';
    default:
      return 'failed';
  }
}
