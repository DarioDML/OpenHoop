import { describe, expect, it } from 'vitest';
import { ALGO, CANDIDATE_ALGO, fail, succeed } from '@openhoop/analytics';
import type { StagedNight } from '@openhoop/analytics';
import { SLOTS, STAGES_SLOT, activeVersions, alternativesOf, parseAlgoChoices, restorativeShare } from '../src/index';

function night(light: number, deep: number, rem: number): StagedNight {
  return { epochs: [], totals: { wake: 30, light, deep, rem } };
}

describe('the sleep stages choice', () => {
  it('uses the wider look and offers the earlier model as its one alternative', () => {
    expect(SLOTS.stages).toBe(STAGES_SLOT);
    expect(STAGES_SLOT.current.algo).toBe('stages.nn-ctx-hmm30s@3');
    expect(alternativesOf(SLOTS, 'stages')).toEqual([CANDIDATE_ALGO.stagesV2]);
  });

  it('keeps the wider look for someone who had chosen it before it became the standard', () => {
    const choices = parseAlgoChoices('{"stages":"stages.nn-ctx-hmm30s@3"}');
    expect(choices).toEqual({});
    expect(activeVersions(SLOTS, choices).stages.algo).toBe('stages.nn-ctx-hmm30s@3');
    expect(activeVersions(SLOTS, parseAlgoChoices('{"stages":"stages.nn-hmm30s@2"}')).stages.algo).toBe('stages.nn-hmm30s@2');
  });

  it('compares models by the deep and REM share of sleep', () => {
    expect(restorativeShare(succeed(night(240, 90, 90), 1, ALGO.stages))).toEqual({ value: (180 / 420) * 100, reason: null, features: null });
    expect(restorativeShare(succeed(night(0, 0, 0), 1, ALGO.stages))).toEqual({ value: null, reason: 'no-sleep', features: null });
    expect(restorativeShare(fail('no-data', ALGO.stages))).toEqual({ value: null, reason: 'no-data', features: null });
  });
});
