import type { Href } from 'expo-router';

import type { AddOnStatus } from '@/lib/addOnsNative';
import { parseReleases } from '@/lib/updates/releases';
import type { GatedFetch } from '@/net/gate';

import { installUpdate, type InstallDeps, type InstallResult } from './apkInstall';
import { fetchReleases } from './updateCheck';
import type { UserData } from './userData';

export type AddOnId = 'buzz';
export type AddOnState = 'missing' | 'other-key' | 'outdated' | 'no-access' | 'ready';

export interface AddOn {
  id: AddOnId;
  name: string;
  packageName: string;
  apkName: string;
  /** The version this OpenHoop works with. */
  versionCode: number;
  /** The class Android gives notification access to, or null when the add-on needs none. */
  listener: string | null;
  settings: Href;
  isOn(data: UserData): boolean;
  switched(data: UserData, on: boolean): Partial<UserData>;
}

export const BUZZ: AddOn = {
  id: 'buzz',
  name: 'OpenHoop Buzz',
  packageName: 'app.openhoop.buzz',
  apkName: 'OpenHoop-Buzz-android.apk',
  versionCode: 1,
  listener: 'app.openhoop.buzz.BuzzListener',
  settings: '/settings/phone-buzz',
  isOn: (data) => data.phoneBuzz.on,
  switched: (data, on) => ({ phoneBuzz: { ...data.phoneBuzz, on } }),
};

/** A new add-on also needs its package in modules/add-ons/android/src/main/AndroidManifest.xml, or Android hides it from OpenHoop. */
export const ADD_ONS: readonly AddOn[] = [BUZZ];

export function addOnState(addOn: AddOn, status: AddOnStatus): AddOnState {
  if (!status.installed) return 'missing';
  if (!status.sameKey) return 'other-key';
  if (status.versionCode < addOn.versionCode) return 'outdated';
  return addOn.listener === null || status.notificationAccess ? 'ready' : 'no-access';
}

const REACHABLE: ReadonlySet<AddOnState> = new Set<AddOnState>(['no-access', 'ready']);

/** What to save when Android reports another state. A reachable add-on gets its settings again, because it keeps its own copy. `wanted` means the wearer just installed it from here. */
export function afterChange(addOn: AddOn, before: AddOnState | null, after: AddOnState, data: UserData, wanted: boolean): Partial<UserData> | null {
  if (before === after) return null;
  const on = addOn.isOn(data);
  if (REACHABLE.has(after)) return on || wanted ? addOn.switched(data, true) : null;
  const removed = after === 'missing' && before !== null && before !== 'other-key';
  return removed && on ? addOn.switched(data, false) : null;
}

/** The release of the installed app, so the app and its add-on always fit together. */
export async function installAddOn(addOn: AddOn, installedVersion: string, request: GatedFetch, deps: InstallDeps, onProgress: (fraction: number) => void): Promise<InstallResult> {
  const body = await fetchReleases(request, installedVersion);
  if (body === 'refused') return { ok: false, reason: 'network-off' };
  const release = parseReleases(body).find((candidate) => candidate.version === installedVersion);
  if (release === undefined) return { ok: false, reason: 'download-failed' };
  return installUpdate(release, deps, onProgress, addOn.apkName);
}
