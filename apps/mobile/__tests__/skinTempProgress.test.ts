import { ALGO, CANDIDATE_ALGO } from '@openhoop/analytics';
import type { DayRecord } from '@openhoop/core';

import { createFixtureDays } from '@/data/fixtureSource';
import { buildingProgress } from '@/data/progress';

import { FIXTURE_NOW } from './support/appData';

const NIGHTS = 5;

function days(algo: string, auxNights: number): DayRecord[] {
  const all = createFixtureDays(FIXTURE_NOW).filter((d) => d.skinTempC.value !== null).slice(-NIGHTS);
  return all.map((d, i) => ({
    ...d,
    offNight: undefined,
    skinTempAuxC: i >= NIGHTS - auxNights ? 31 : null,
    skinTempDeviationC: { value: null, reason: 'needs-history', coverage: null, algo },
  }));
}

describe('how many nights the skin temperature change still needs', () => {
  it('asks for three earlier nights in the standard calculation', () => {
    expect(buildingProgress('skinTempChange', days(ALGO.skinTemp, 0), NIGHTS - 1)).toEqual({ have: 5, need: 4, unit: 'nights' });
  });

  it('asks for seven earlier nights with both sensors in the corrected one', () => {
    expect(buildingProgress('skinTempChange', days(CANDIDATE_ALGO.skinTempCorrected, 5), NIGHTS - 1)).toEqual({ have: 5, need: 8, unit: 'nights' });
    expect(buildingProgress('skinTempChange', days(CANDIDATE_ALGO.skinTempCorrected, 3), NIGHTS - 1)).toEqual({ have: 3, need: 8, unit: 'nights' });
  });
});
