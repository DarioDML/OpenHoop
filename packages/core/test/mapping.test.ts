import { describe, expect, it } from 'vitest';
import { decodeFrame, encodeBiometric } from '@openhoop/protocol';
import { minuteCadence } from '@openhoop/analytics';
import { countSteps, stepsPerHour } from '../src/day/summary';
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
      auxTempC: null,
      hrQuality: null,
      chunkId: null,
    });
  });

  it.each([WORN_MIN_SKIN_C, 19, 33])('counts as worn at %f C', (temp) => {
    expect(sample(temp)).toMatchObject({ hr: 150, rr: [400], steps: 8, state: 'SLEEP' });
  });

  it('treats a record without a skin temperature as worn', () => {
    expect(sample(0)).toMatchObject({ hr: 150, skinTempC: null, state: 'SLEEP' });
  });

  it('keeps no second temperature or signal quality when the band sends zero', () => {
    expect(sample(33)).toMatchObject({ auxTempC: null, hrQuality: null });
  });

  it('leaves the steps it counted off the skin out of the day, its hours and its cadence', () => {
    const at = (i: number, steps: number, skinTempC: number): SampleRow => {
      const row = sampleFromPacket(1, decodeFrame(encodeBiometric({ recordIndex: i, unixS: 1_700_000_000 + i, packetType: 47, heartRate: 70, stepCounter: steps, skinTempC, bandState: 'WAKE' })));
      if (row === null) throw new Error('no sample');
      return row;
    };
    const rows = [at(0, 100, 33), at(1, 110, 33), at(2, 400, 6), at(3, 900, 6), at(4, 905, 33), at(5, 912, 33)];
    expect(countSteps(rows)).toBe(17);
    expect(stepsPerHour(rows, 0).reduce((sum, h) => sum + h.steps, 0)).toBe(17);
    expect(minuteCadence(rows, 1_700_000_000, 1_700_000_060)).toEqual([17]);
  });

  it('keeps counting across a live heart rate row, which carries no steps', () => {
    const base = { steps: 10, hr: 70, state: 'WAKE' as const, motionG: 0.1 };
    expect(countSteps([base, { ...base, steps: null, state: null, motionG: null }, { ...base, steps: 25 }])).toBe(15);
  });
});

describe('the second temperature and the signal quality', () => {
  it('are stored with the second they belong to', () => {
    const frame = encodeBiometric({ recordIndex: 1, unixS: 1_700_000_000, packetType: 47, heartRate: 60, skinTempC: 33.4, tempAux1C: 31.7, hrQuality: 254, bandState: 'SLEEP' });
    expect(sampleFromPacket(1, decodeFrame(frame))).toMatchObject({ skinTempC: 33.4, auxTempC: 31.7, hrQuality: 254 });
  });

  it('are left out while the band is off the skin', () => {
    const frame = encodeBiometric({ recordIndex: 1, unixS: 1_700_000_000, packetType: 47, heartRate: 60, skinTempC: 7, tempAux1C: 8.1, hrQuality: 120, bandState: 'SLEEP' });
    expect(sampleFromPacket(1, decodeFrame(frame))).toMatchObject({ auxTempC: null, hrQuality: null });
  });
});
