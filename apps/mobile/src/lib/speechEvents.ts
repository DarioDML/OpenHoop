import { NativeModule, requireOptionalNativeModule } from 'expo';
import { useSpeechRecognitionEvent, type ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

export type SpeechEventMap = {
  start: () => void;
  end: () => void;
  result: (event: { isFinal: boolean; results: { transcript: string }[] }) => void;
  error: (event: { error: ExpoSpeechRecognitionErrorCode }) => void;
};

export declare class IosDictation extends NativeModule<SpeechEventMap> {
  supports(locale: string): boolean;
  requestPermission(): Promise<'granted' | 'blocked'>;
  start(locale: string): Promise<boolean>;
  stop(): Promise<void>;
  abort(): Promise<void>;
}

export const iosDictation: IosDictation | null = Platform.OS === 'ios' ? requireOptionalNativeModule<IosDictation>('OpenHoopDictation') : null;

function useIosEvents(listeners: SpeechEventMap): void {
  const current = useRef(listeners);
  useEffect(() => {
    current.current = listeners;
  });
  useEffect(() => {
    if (iosDictation === null) return undefined;
    const subscriptions = [
      iosDictation.addListener('start', () => current.current.start()),
      iosDictation.addListener('end', () => current.current.end()),
      iosDictation.addListener('result', (event) => current.current.result(event)),
      iosDictation.addListener('error', (event) => current.current.error(event)),
    ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, []);
}

function useLibraryEvents({ start, end, result, error }: SpeechEventMap): void {
  useSpeechRecognitionEvent('start', () => start());
  useSpeechRecognitionEvent('end', () => end());
  useSpeechRecognitionEvent('result', (event) => result(event));
  useSpeechRecognitionEvent('error', (event) => error(event));
}

export const useSpeechEvents = iosDictation === null ? useLibraryEvents : useIosEvents;
