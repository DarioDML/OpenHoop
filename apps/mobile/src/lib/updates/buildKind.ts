import { requireOptionalNativeModule } from 'expo';

interface AppSignatureModule {
  certificates(): string[];
}

export const RELEASE_CERT_SHA256 = 'f53dada3e72598e88633bee2cc59b223c4d70df28e2e961bd16432469d234f03';

/** Android only installs an update over an app signed with the same key, so this decides whether the app can update itself. */
export function signedWithReleaseKey(): boolean {
  const native = requireOptionalNativeModule<AppSignatureModule>('AppSignature');
  if (native === null) return false;
  try {
    const certificates = native.certificates();
    return certificates.length === 1 && certificates[0] === RELEASE_CERT_SHA256;
  } catch {
    return false;
  }
}
