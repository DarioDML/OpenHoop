import { formatSigprocVersion, type HelloInfo } from '@openhoop/protocol';

import type { BandHello, BandLockDetail } from './types';

export function bandHelloOf(hello: HelloInfo, at: number): BandHello {
  return {
    at,
    onWrist: hello.onWrist ?? null,
    charging: hello.charging ?? null,
    hrBroadcast: hello.hrBroadcast ?? null,
    sigprocVersion: hello.sigprocVersion === undefined ? null : formatSigprocVersion(hello.sigprocVersion),
    pcbaId: hello.pcbaId ?? null,
  };
}

/** Null when the reply does not hold the lock byte, as in revision 1. */
export function lockDetailOf(hello: HelloInfo): BandLockDetail | null {
  const lockUninitialized = hello.lockUninitialized === true;
  if (hello.locked === undefined && !lockUninitialized) return null;
  return { helloSupported: true, helloLocked: hello.locked ?? null, lockUninitialized, certRemainingS: hello.certRemainingS ?? null };
}
