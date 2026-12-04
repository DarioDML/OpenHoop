const mockCreateDownloadTask = jest.fn();
jest.mock('expo-file-system', () => ({
  File: class MockFile {
    static get createDownloadTask() {
      return mockCreateDownloadTask;
    }
    mockUri: string;
    constructor(mockUri: string) {
      this.mockUri = mockUri;
    }
  },
}));

import { File } from 'expo-file-system';

import { setNetworkPrefs } from '@/net';
import { netDownload } from '@/net/download';
import { NetworkRefusedError } from '@/net/gate';

const URL_APK = 'https://github.com/DarioDML/OpenHoop/releases/download/v0.3.0/OpenHoop-android.apk';
const OFF = { coach: false, maps: false, labs: false, strava: false, updates: false };

describe('netDownload', () => {
  beforeEach(() => mockCreateDownloadTask.mockReset());

  it('refuses before downloading when the feature is off', async () => {
    setNetworkPrefs({ enabled: true, features: OFF });
    await expect(netDownload('updates', URL_APK, new File('file:///x.apk'), () => undefined)).rejects.toBeInstanceOf(NetworkRefusedError);
    expect(mockCreateDownloadTask).not.toHaveBeenCalled();
  });

  it('refuses a host outside the feature', async () => {
    setNetworkPrefs({ enabled: true, features: { ...OFF, updates: true } });
    await expect(netDownload('updates', 'https://evil.example/x.apk', new File('file:///x.apk'), () => undefined)).rejects.toBeInstanceOf(NetworkRefusedError);
    expect(mockCreateDownloadTask).not.toHaveBeenCalled();
  });

  it('downloads an allowed file and reports progress as a fraction', async () => {
    setNetworkPrefs({ enabled: true, features: { ...OFF, updates: true } });
    const target = new File('file:///x.apk');
    mockCreateDownloadTask.mockImplementation((_url: string, dest: File, options: { onProgress: (p: { bytesWritten: number; totalBytes: number }) => void }) => ({
      downloadAsync: async () => {
        options.onProgress({ bytesWritten: 50, totalBytes: 200 });
        return dest;
      },
    }));
    const progress: number[] = [];
    await expect(netDownload('updates', URL_APK, target, (f) => progress.push(f))).resolves.toBe(target);
    expect(progress).toEqual([0.25]);
  });
});
