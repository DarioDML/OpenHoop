import type { AddOnStatus } from '@/lib/phoneBuzzNative';
import { parseReleases } from '@/lib/updates/releases';
import type { GatedFetch } from '@/net/gate';

import { installUpdate, type InstallDeps, type InstallResult } from './apkInstall';
import { fetchReleases } from './updateCheck';

export const BUZZ_APK_NAME = 'OpenHoop-Buzz-android.apk';
export const BUZZ_VERSION_CODE = 1;

export type AddOnState = 'missing' | 'other-key' | 'outdated' | 'no-access' | 'ready';

export function addOnState(status: AddOnStatus): AddOnState {
  if (!status.installed) return 'missing';
  if (!status.sameKey) return 'other-key';
  if (status.versionCode < BUZZ_VERSION_CODE) return 'outdated';
  return status.access ? 'ready' : 'no-access';
}

/** The release of the installed app, so the app and its add-on always fit together. */
export async function installAddOn(installedVersion: string, request: GatedFetch, deps: InstallDeps, onProgress: (fraction: number) => void): Promise<InstallResult> {
  const body = await fetchReleases(request, installedVersion);
  if (body === 'refused') return { ok: false, reason: 'network-off' };
  const release = parseReleases(body).find((candidate) => candidate.version === installedVersion);
  if (release === undefined) return { ok: false, reason: 'download-failed' };
  return installUpdate(release, deps, onProgress, BUZZ_APK_NAME);
}
