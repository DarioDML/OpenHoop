import { ALGO, nightlySpo2 } from '@openhoop/analytics';
import type { DayRecord } from '../store/types';
import { derive, missing, unmeasuredAsMissing } from './derive';
import type { DayInputs } from './inputs';

export interface NightValues {
  part: Pick<DayRecord, 'hrv' | 'restingHr' | 'respiratoryRate' | 'spo2'>;
  restingHrTonight: number | null;
}

export function nightValues(d: DayInputs): NightValues {
  const { measured, samples, versions } = d;
  if (measured === null) {
    return {
      part: {
        hrv: missing('no-sleep', versions.hrv.algo),
        restingHr: missing('no-sleep', versions.restingHr.algo),
        respiratoryRate: missing('no-sleep', versions.respiratory.algo),
        spo2: missing('no-sleep', ALGO.spo2),
      },
      restingHrTonight: null,
    };
  }
  const input = { samples, night: measured };
  const hrv = unmeasuredAsMissing(versions.hrv.run(input), measured);
  const rhr = unmeasuredAsMissing(versions.restingHr.run(input), measured);
  const respiratory = unmeasuredAsMissing(versions.respiratory.run(input), measured);
  return {
    part: {
      hrv: derive(hrv),
      restingHr: derive(rhr),
      respiratoryRate: derive(respiratory),
      spo2: derive(unmeasuredAsMissing(nightlySpo2(samples, measured), measured)),
    },
    restingHrTonight: rhr.ok ? rhr.value : null,
  };
}
