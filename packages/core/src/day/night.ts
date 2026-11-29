import { ALGO, nightlySpo2 } from '@openhoop/analytics';
import type { Outcome } from '@openhoop/analytics';
import type { DayRecord } from '../store/types';
import { derive, missing, unmeasuredAsMissing } from './derive';
import type { DayInputs } from './inputs';
import { runSlot } from './shadow';

export interface NightValues {
  part: Pick<DayRecord, 'hrv' | 'restingHr' | 'respiratoryRate' | 'spo2'>;
  restingHrTonight: number | null;
}

export function nightValues(d: DayInputs): NightValues {
  const { measured, samples, slots, versions, shadow } = d;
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
  const guarded = (outcome: Outcome<number>): Outcome<number> => unmeasuredAsMissing(outcome, measured);
  const hrv = guarded(runSlot(slots.hrv, versions.hrv, input, 'hrv', shadow, (o) => slots.hrv.valueOf(guarded(o))));
  const rhr = guarded(runSlot(slots.restingHr, versions.restingHr, input, 'restingHr', shadow, (o) => slots.restingHr.valueOf(guarded(o))));
  const respiratory = guarded(
    runSlot(slots.respiratory, versions.respiratory, input, 'respiratory', shadow, (o) => slots.respiratory.valueOf(guarded(o))),
  );
  return {
    part: {
      hrv: derive(hrv, versions.hrv.algo),
      restingHr: derive(rhr, versions.restingHr.algo),
      respiratoryRate: derive(respiratory, versions.respiratory.algo),
      spo2: derive(unmeasuredAsMissing(nightlySpo2(samples, measured), measured)),
    },
    restingHrTonight: rhr.ok ? rhr.value : null,
  };
}
