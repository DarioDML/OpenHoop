import { File } from 'expo-file-system';

import type { NetworkFeature } from './features';
import { NetworkRefusedError, checkRequest } from './gate';
import { currentNetworkPrefs } from './index';

export async function netDownload(feature: NetworkFeature, url: string, destination: File, onProgress: (fraction: number) => void): Promise<File> {
  const decision = checkRequest(currentNetworkPrefs(), feature, url);
  if (!decision.allowed) throw new NetworkRefusedError(decision.reason);
  const task = File.createDownloadTask(url, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (totalBytes > 0) onProgress(Math.min(1, bytesWritten / totalBytes));
    },
  });
  const file = await task.downloadAsync();
  if (file === null) throw new Error('download cancelled');
  return file;
}
