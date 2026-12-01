import { describe, expect, it } from 'vitest';
import { decodeFrame, encodeBiometric } from '@openhoop/protocol';
import { WORN_MIN_SKIN_C, sampleFromPacket } from '../src/mapping';
import type { SampleRow } from '../src/store/types';

function sample(skinTempC: number): SampleRow | null {
  return sampleFromPacket(
    1,
    decodeFrame(
      encodeBiometric({ recordIndex: 1, unixS: 1_700_000_000, packetType: 47, heartRate: 150, rrMs: [400], stepCounter: 8, skinTempC, spo2Byte82: 96, bandState: 'SLEEP', dynamicAccelG: 0.2 }),
    ),
  );
}

describe('a band that is off the skin', () => {
  it.each([0.5, 6, 14.99])('measures nothing at %f C', (temp) => {
    expect(sample(temp)).toEqual({
      deviceId: 1,
      t: 1_700_000_000,
      source: 'history',
      hr: null,
      rr: [],
      steps: null,
      skinTempC: null,
      spo2Raw: null,
      state: null,
      motionG: null,
      chunkId: null,
    });
  });

  it.each([WORN_MIN_SKIN_C, 19, 33])('counts as worn at %f C', (temp) => {
    expect(sample(temp)).toMatchObject({ hr: 150, rr: [400], steps: 8, state: 'SLEEP' });
  });

  it('treats a record without a skin temperature as worn', () => {
    expect(sample(0)).toMatchObject({ hr: 150, skinTempC: null, state: 'SLEEP' });
  });
});
