const mockNative: { module: { certificates(): string[] } | null } = { module: null };
jest.mock('expo', () => ({ requireOptionalNativeModule: (name: string) => (name === 'AppSignature' ? mockNative.module : null) }));

import { RELEASE_CERT_SHA256, signedWithReleaseKey } from '@/lib/updates/buildKind';

const DEBUG_CERT = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c';

describe('signedWithReleaseKey', () => {
  it('is true for a release-signed app, whoever built it', () => {
    mockNative.module = { certificates: () => [RELEASE_CERT_SHA256] };
    expect(signedWithReleaseKey()).toBe(true);
  });

  it('is false for the public debug key, and when another key signed along', () => {
    mockNative.module = { certificates: () => [DEBUG_CERT] };
    expect(signedWithReleaseKey()).toBe(false);
    mockNative.module = { certificates: () => [RELEASE_CERT_SHA256, DEBUG_CERT] };
    expect(signedWithReleaseKey()).toBe(false);
  });

  it('is false when the signature cannot be read', () => {
    mockNative.module = null;
    expect(signedWithReleaseKey()).toBe(false);
    mockNative.module = { certificates: () => [] };
    expect(signedWithReleaseKey()).toBe(false);
    mockNative.module = {
      certificates: () => {
        throw new Error('no package info');
      },
    };
    expect(signedWithReleaseKey()).toBe(false);
  });
});
