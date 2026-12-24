import { parseSha256Sums, type Release } from '@/lib/updates/releases';

export const APK_NAME = 'OpenHoop-android.apk';
export const SUMS_NAME = 'SHA256SUMS.txt';

export type UpdateRoute = 'install' | 'releasePage';
export type InstallFailure = 'network-off' | 'download-failed' | 'hash-mismatch' | 'not-ours' | 'install-failed';
export type InstallResult = { ok: true } | { ok: false; reason: InstallFailure };

export interface ApkIdentity {
  packageName: string;
  certificates: string[];
}

export interface InstallDeps {
  allowed(url: string): boolean;
  download(url: string, onProgress: (fraction: number) => void): Promise<string>;
  readText(uri: string): Promise<string>;
  sha256(uri: string): Promise<string>;
  ownIdentity(): ApkIdentity | null;
  inspect(uri: string): Promise<ApkIdentity | null>;
  remove(uri: string): Promise<void>;
  openInstaller(uri: string): Promise<void>;
}

function assetUrl(release: Release, name: string): string | null {
  return release.assets.find((asset) => asset.name === name)?.url ?? null;
}

export function updateRoute(release: Release, platform: 'android' | 'ios', releaseKey: boolean): UpdateRoute {
  const complete = assetUrl(release, APK_NAME) !== null && assetUrl(release, SUMS_NAME) !== null;
  return platform === 'android' && releaseKey && complete ? 'install' : 'releasePage';
}

const fail = (reason: InstallFailure): InstallResult => ({ ok: false, reason });

/** `packageName` is the add-on's; without one the file has to be this app itself. */
function isOurs(file: ApkIdentity | null, own: ApkIdentity | null, packageName: string | undefined): boolean {
  if (file === null || own === null || own.certificates.length === 0) return false;
  return (
    file.packageName === (packageName ?? own.packageName) &&
    file.certificates.length === own.certificates.length &&
    file.certificates.every((certificate) => own.certificates.includes(certificate))
  );
}

interface RunningInstall {
  result: Promise<InstallResult>;
  fraction: number;
  listeners: Set<(fraction: number) => void>;
}

const running = new Map<string, RunningInstall>();

export function installUpdate(
  release: Release,
  deps: InstallDeps,
  onProgress: (fraction: number) => void,
  apkName: string = APK_NAME,
  packageName?: string,
): Promise<InstallResult> {
  const current = running.get(apkName);
  if (current !== undefined) {
    current.listeners.add(onProgress);
    onProgress(current.fraction);
    return current.result;
  }
  const listeners = new Set([onProgress]);
  const report = (fraction: number): void => {
    const install = running.get(apkName);
    if (install !== undefined) install.fraction = fraction;
    listeners.forEach((listener) => listener(fraction));
  };
  const result = runInstall(release, deps, report, apkName, packageName).finally(() => {
    running.delete(apkName);
  });
  running.set(apkName, { result, fraction: 0, listeners });
  return result;
}

async function runInstall(
  release: Release,
  deps: InstallDeps,
  onProgress: (fraction: number) => void,
  apkName: string,
  packageName: string | undefined,
): Promise<InstallResult> {
  const apkUrl = assetUrl(release, apkName);
  const sumsUrl = assetUrl(release, SUMS_NAME);
  if (apkUrl === null || sumsUrl === null) return fail('download-failed');
  if (!deps.allowed(apkUrl) || !deps.allowed(sumsUrl)) return fail('network-off');

  let expected: string | null;
  try {
    const sums = await deps.download(sumsUrl, () => undefined);
    expected = parseSha256Sums(await deps.readText(sums), apkName);
    await deps.remove(sums).catch(() => undefined);
  } catch {
    return fail('download-failed');
  }

  let apk: string;
  try {
    apk = await deps.download(apkUrl, onProgress);
  } catch {
    return fail('download-failed');
  }

  const actual = await deps.sha256(apk).catch(() => null);
  if (expected === null || actual === null || actual.toLowerCase() !== expected) {
    await deps.remove(apk).catch(() => undefined);
    return fail('hash-mismatch');
  }

  const identity = await deps.inspect(apk).catch(() => null);
  if (!isOurs(identity, deps.ownIdentity(), packageName)) {
    await deps.remove(apk).catch(() => undefined);
    return fail('not-ours');
  }

  try {
    await deps.openInstaller(apk);
    return { ok: true };
  } catch {
    return fail('install-failed');
  }
}
