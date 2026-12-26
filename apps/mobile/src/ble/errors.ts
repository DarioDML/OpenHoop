export type BleFailure = 'unavailable' | 'off' | 'permission' | 'not-found' | 'connect' | 'bond-refused' | 'unsupported-band';

export class BleError extends Error {
  constructor(
    readonly failure: BleFailure,
    detail?: string,
  ) {
    super(detail === undefined ? failure : `${failure}: ${detail}`);
    this.name = 'BleError';
  }
}

export function describeBleRejection(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'string') return reason;
  if (typeof reason === 'object' && reason !== null && 'message' in reason && typeof reason.message === 'string') return reason.message;
  return 'unknown error';
}

const ATT_DOMAIN = 'CBATTErrorDomain';
const CORE_BLUETOOTH_DOMAIN = 'CBErrorDomain';
const ATT_NEEDS_PAIRING: readonly number[] = [5, 8, 15];
const PAIRING_LOST: readonly number[] = [14, 15];

interface NativeBleCode {
  domain: string;
  code: number;
}

export function nativeBleCode(reason: unknown): NativeBleCode | null {
  if (typeof reason !== 'object' || reason === null || !('domain' in reason) || !('code' in reason)) return null;
  const { domain, code } = reason;
  return typeof domain === 'string' && typeof code === 'number' ? { domain, code } : null;
}

/** The band wants an encrypted link and iOS has not finished pairing. */
export function needsPairing(reason: unknown): boolean {
  const native = nativeBleCode(reason);
  return native !== null && native.domain === ATT_DOMAIN && ATT_NEEDS_PAIRING.includes(native.code);
}

/** The band or the phone dropped the pairing, or the pairing was not accepted in time. */
export function pairingLost(reason: unknown): boolean {
  const native = nativeBleCode(reason);
  return native !== null && native.domain === CORE_BLUETOOTH_DOMAIN && PAIRING_LOST.includes(native.code);
}
