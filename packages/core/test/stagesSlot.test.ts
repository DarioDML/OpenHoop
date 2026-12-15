import { describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from '@openhoop/analytics';
import type { StagedNight } from '@openhoop/analytics';
import { SLOTS, STAGES_SLOT, alternativesOf, restorativeShare } from '../src/index';

function night(light: number, deep: number, rem: number): StagedNight {
  return { epochs: [], totals: { wake: 30, light, deep, rem } };
}

describe('the sleep stages choice', () => {
  it('keeps the standard model and offers the wider look as its one alternative', () => {
    expect(SLOTS.stages).toBe(STAGES_SLOT);
    expect(STAGES_SLOT.current.algo).toBe(ALGO.stages);
    expect(alternativesOf(SLOTS, 'stages')).toEqual([CANDIDATE_ALGO.stages]);
  });

  it('compares models by the deep and REM share of sleep', () => {
    expect(restorativeShare(succeed(night(240, 90, 90), 1, ALGO.stages))).toEqual({ value: (180 / 420) * 100, reason: null, features: null });
    expect(restorativeShare(succeed(night(0, 0, 0), 1, ALGO.stages))).toEqual({ value: null, reason: 'no-sleep', features: null });
    expect(restorativeShare(fail('no-data', ALGO.stages))).toEqual({ value: null, reason: 'no-data', features: null });
  });
});
