import { describe, expect, it } from 'vitest';
import { RECORD_LENGTHS, crc32, decodeAdvertisingName, decodeAlarmReading, decodeAlarmStatus, decodeBatteryLevel, decodeEventDetail, decodeFrame, decodeHapticsTermination, decodePackPayload, decodeRawDataStartReply, decodeRecord, parseHeartRateMeasurement, toHex, wrapFrame } from '../src/index';
import { schema, spec } from '../src/schema';

const ECG_COUNT = spec(schema.ecgRaw.status, 'sample_count').offset ?? 0;
const OPTICAL_COUNT = spec(schema.optical.blockFields, 'count').rel ?? 0;

/** Random counts are nearly always too large, so without this the sample loops would hardly run. */
function withValidCounts(raw: Uint8Array, layout: number, next: () => number): void {
  if (layout === 16 || layout === 17) raw.set([next() % 100, 0], ECG_COUNT);
  if (layout === 20) for (const base of schema.optical.blockBases) raw[base + OPTICAL_COUNT] = next() % 25;
  if (layout === 21) for (const at of [schema.imu.accelCountOffset, schema.imu.gyroCountOffset]) raw.set([next() % 100, 0], at);
  if (layout === 22) raw[schema.queued.innerVersionOffset] = 9;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
}

function noise(length: number, next: () => number, smallOdds: boolean): Uint8Array {
  return Uint8Array.from({ length }, () => (smallOdds && next() % 2 === 0 ? next() % 4 : next() & 0xff));
}

function inView(bytes: Uint8Array): Uint8Array {
  const wide = new Uint8Array(bytes.length + 7).fill(0xee);
  wide.set(bytes, 3);
  return wide.subarray(3, 3 + bytes.length);
}

function text(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (v instanceof Uint8Array ? toHex(v) : typeof v === 'number' && !Number.isFinite(v) ? String(v) : v));
}

class Digest {
  private crc = 0;

  add(value: unknown): void {
    this.crc = crc32(Uint8Array.from(text(value) ?? 'undefined', (c) => c.charCodeAt(0) & 0xff), this.crc);
  }

  get hex(): string {
    return this.crc.toString(16).padStart(8, '0');
  }
}

describe('decoding gives the same answer as before the shared reader', () => {
  it('for frames of every packet type with a valid checksum and any body', () => {
    const next = seeded(20261224);
    const digest = new Digest();
    for (let type = 0; type < 64; type++) {
      for (let length = 4; length <= 160; length += 4) {
        const body = noise(length, next, length % 8 === 0);
        body[0] = type;
        const frame = wrapFrame(body);
        const packet = decodeFrame(frame);
        digest.add(packet);
        expect(decodeFrame(inView(frame))).toEqual(packet);
      }
    }
    expect(digest.hex).toBe('42117c2c');
  });

  it('for command responses and events of every number', () => {
    const next = seeded(7);
    const digest = new Digest();
    for (let number = 0; number < 256; number++) {
      for (const length of [4, 8, 12, 24, 64, 112, 124]) {
        const reply = noise(length, next, false);
        reply.set([36, 1, number, 1, 1].slice(0, length));
        digest.add(decodeFrame(wrapFrame(reply)));
        const event = noise(length, next, true);
        event.set([number % 2 === 0 ? 48 : 54, 3, number, 0].slice(0, length));
        digest.add(decodeFrame(wrapFrame(event)));
      }
    }
    expect(digest.hex).toBe('1891f3fe');
  });

  it('for records of every layout at, below and above their length', () => {
    const next = seeded(99);
    const digest = new Digest();
    const kinds = new Set<string>();
    for (const [layout, length] of RECORD_LENGTHS) {
      for (const size of [0, 1, length - 4, length - 1, length, length, length, length + 4]) {
        for (const small of [true, false]) {
          const raw = noise(size, next, small);
          if (size === length) withValidCounts(raw, layout, next);
          const decoded = decodeRecord(raw, layout);
          digest.add(decoded);
          kinds.add(decoded.type);
          expect(decodeRecord(inView(raw), layout)).toEqual(decoded);
          raw.fill(0);
          digest.add(decodeRecord(raw, layout));
        }
      }
    }
    digest.add(decodeRecord(new Uint8Array(0), 200));
    expect([...kinds].sort()).toEqual(['biometric', 'compactOptical', 'ecgFiltered', 'ecgRaw', 'imu', 'optical', 'queued', 'unknown']);
    expect(digest.hex).toBe('72734e17');
  });

  it('for replies and payloads of every short length', () => {
    const next = seeded(4242);
    const digest = new Digest();
    for (let length = 0; length <= 80; length++) {
      for (let round = 0; round < 8; round++) {
        const body = noise(length, next, round % 2 === 0);
        if (length > 0 && round < 5) body[0] = round;
        const view = inView(body);
        digest.add(parseHeartRateMeasurement(view));
        digest.add(decodeAlarmReading(view));
        digest.add(decodeAlarmStatus(view));
        digest.add(decodeHapticsTermination(view));
        digest.add(decodeRawDataStartReply(view));
        digest.add(decodeAdvertisingName(view));
        digest.add(decodeBatteryLevel(view));
        for (const event of [2, 20]) digest.add(decodePackPayload(event, view));
        for (const event of [61, 62, 63, 110, 112, 117, 120]) digest.add(decodeEventDetail(event, view));
      }
    }
    expect(digest.hex).toBe('3ffec9b7');
  });
});
