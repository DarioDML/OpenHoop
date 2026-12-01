interface MockDictation {
  supports: jest.Mock<boolean, [string]>;
  requestPermission: jest.Mock<Promise<'granted'>, []>;
  start: jest.Mock<Promise<boolean>, [string]>;
  stop: jest.Mock<Promise<void>, []>;
  abort: jest.Mock<Promise<void>, []>;
}

jest.mock('expo', () => {
  const mockDictation: MockDictation = {
    supports: jest.fn((_locale: string) => true),
    requestPermission: jest.fn(async () => 'granted' as const),
    start: jest.fn(async (_locale: string) => true),
    stop: jest.fn(async () => undefined),
    abort: jest.fn(async () => undefined),
  };
  return {
    ...jest.requireActual<object>('expo'),
    mockDictation,
    requireOptionalNativeModule: (name: string): MockDictation | null => (name === 'OpenHoopDictation' ? mockDictation : null),
  };
});

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: new Proxy(
    {},
    {
      get: (_target, property) => {
        throw new Error(`iOS must not reach the speech library: ${String(property)}`);
      },
    },
  ),
  useSpeechRecognitionEvent: jest.fn(),
}));

import { abortDictation, checkDictation, requestMicrophone, startDictation, stopDictation } from '@/lib/speech';

const { mockDictation } = jest.requireMock<{ mockDictation: MockDictation }>('expo');

beforeEach(() => {
  jest.clearAllMocks();
  mockDictation.supports.mockImplementation(() => true);
});

describe('dictation on iOS', () => {
  it('is ready only in a locale the phone recognises on the device', async () => {
    mockDictation.supports.mockImplementation((locale) => locale === 'en-GB');
    await expect(checkDictation('en')).resolves.toEqual({ kind: 'ready', locale: 'en-GB' });
  });

  it('is off when no locale of the app language is on the device', async () => {
    mockDictation.supports.mockImplementation((locale) => locale.startsWith('en'));
    await expect(checkDictation('nl')).resolves.toEqual({ kind: 'unavailable', reason: 'ios' });
  });

  it('is off when the check itself fails', async () => {
    mockDictation.supports.mockImplementation(() => {
      throw new Error('no recogniser');
    });
    await expect(checkDictation('en')).resolves.toEqual({ kind: 'unavailable', reason: 'no-recogniser' });
  });

  it('never uses the library that can fall back to a server', async () => {
    await expect(requestMicrophone()).resolves.toBe('granted');
    await expect(startDictation('en-US')).resolves.toBe(true);
    stopDictation();
    abortDictation();
    expect(mockDictation.start).toHaveBeenCalledWith('en-US');
    expect(mockDictation.stop).toHaveBeenCalled();
    expect(mockDictation.abort).toHaveBeenCalled();
  });

  it('reports a start that the phone refuses', async () => {
    mockDictation.start.mockRejectedValueOnce(new Error('refused'));
    await expect(startDictation('en-US')).resolves.toBe(false);
  });
});
