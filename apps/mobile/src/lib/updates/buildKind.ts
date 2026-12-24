import { requireOptionalNativeModule } from 'expo';

import type { ApkIdentity } from '@/data/apkInstall';

interface AppSignatureModule {
  certificates(): string[];
  packageName(): string;
  archive(uri: string): Promise<ApkIdentity | null>;
}

const signatureModule = (): AppSignatureModule | null => requireOptionalNativeModule<AppSignatureModule>('AppSignature');

export function ownIdentity(): ApkIdentity | null {
  const native = signatureModule();
  if (native === null) return null;
  try {
    return { packageName: native.packageName(), certificates: native.certificates() };
  } catch {
    return null;
  }
}

/** The package name and signer of a downloaded APK that is not installed yet. */
export async function apkIdentity(uri: string): Promise<ApkIdentity | null> {
  return (await signatureModule()?.archive(uri)) ?? null;
}

export const RELEASE_CERT_SHA256 = 'f53dada3e72598e88633bee2cc59b223c4d70df28e2e961bd16432469d234f03';

/** Android only installs an update over an app signed with the same key, so this decides whether the app can update itself. */
export function signedWithReleaseKey(): boolean {
  const native = signatureModule();
  if (native === null) return false;
  try {
    const certificates = native.certificates();
    return certificates.length === 1 && certificates[0] === RELEASE_CERT_SHA256;
  } catch {
    return false;
  }
}
