import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { File } from 'expo-file-system';
import { getContentUriAsync } from 'expo-file-system/legacy';
import { startActivityAsync } from 'expo-intent-launcher';

import { apkIdentity, ownIdentity } from '@/lib/updates/buildKind';
import { currentNetworkPrefs } from '@/net';
import { netDownload } from '@/net/download';
import { checkRequest } from '@/net/gate';

import type { InstallDeps } from './apkInstall';
import { clearUpdateDownloads, updateFolder } from './updateFiles';

export { clearUpdateDownloads };

const FLAG_GRANT_READ_URI_PERMISSION = 1;
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;
let attempt = 0;

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function removeFile(uri: string): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}

export function nativeInstallDeps(): InstallDeps {
  const folder = updateFolder();
  return {
    allowed: (url) => checkRequest(currentNetworkPrefs(), 'updates', url).allowed,
    download: async (url, onProgress) => {
      const name = url.slice(url.lastIndexOf('/') + 1);
      if (!SAFE_NAME.test(name)) throw new Error('unexpected file name');
      if (!folder.exists) folder.create({ intermediates: true });
      attempt += 1;
      const target = new File(folder, `${Date.now()}-${attempt}-${name}`);
      try {
        return (await netDownload('updates', url, target, onProgress)).uri;
      } catch (error) {
        if (target.exists) target.delete();
        throw error;
      }
    },
    readText: (uri) => new File(uri).text(),
    sha256: async (uri) => hex(await digest(CryptoDigestAlgorithm.SHA256, await new File(uri).arrayBuffer())),
    ownIdentity,
    inspect: apkIdentity,
    remove: async (uri) => removeFile(uri),
    openInstaller: async (uri) => {
      const data = await getContentUriAsync(uri);
      await startActivityAsync('android.intent.action.VIEW', { data, type: 'application/vnd.android.package-archive', flags: FLAG_GRANT_READ_URI_PERMISSION });
    },
  };
}
