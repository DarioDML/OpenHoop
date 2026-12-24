import { ALGO, nightlySpo2 } from '@openhoop/analytics';
import type { HrvBreakdown, HrvNight, Outcome } from '@openhoop/analytics';
import type { DayRecord, Derived } from '../store/types';
import { derive, mapOutcome, missing, unmeasuredAsMissing } from './derive';
import type { DayInputs } from './inputs';
import { explainSlot, runSlot } from './shadow';

export interface NightValues {
  part: Pick<DayRecord, 'hrv' | 'hrvBeatsRejected' | 'restingHr' | 'respiratoryRate' | 'respiratoryClearShare' | 'spo2'>;
  restingHrTonight: number | null;
  hrv: HrvBreakdown | null;
}

function beatsRejected(hrv: Outcome<HrvNight>, algo: string): Derived {
  if (!hrv.ok) return missing(hrv.reason, algo);
  const share = hrv.value.rejectedShare;
  return share === null ? missing('missing-signal', algo) : { value: share, reason: null, coverage: hrv.coverage, algo };
}

export function nightValues(d: DayInputs): NightValues {
  const { measured, samples, slots, versions, shadow } = d;
  if (measured === null) {
    return {
      part: {
        hrv: missing('no-sleep', versions.hrv.algo),
        hrvBeatsRejected: missing('no-sleep', versions.hrv.algo),
        restingHr: missing('no-sleep', versions.restingHr.algo),
        respiratoryRate: missing('no-sleep', versions.respiratory.algo),
        respiratoryClearShare: missing('no-sleep', versions.respiratory.algo),
        spo2: missing('no-sleep', ALGO.spo2),
      },
      restingHrTonight: null,
      hrv: null,
    };
  }
  const input = { samples, night: measured };
  const guarded = <T>(outcome: Outcome<T>): Outcome<T> => unmeasuredAsMissing(outcome, measured);
  const explainedHrv = explainSlot(slots.hrv, versions.hrv, input, 'hrv', shadow, (o) => slots.hrv.valueOf(guarded(o)));
  const hrv = guarded(explainedHrv.output);
  const { breakdown } = explainedHrv;
  const rhr = guarded(runSlot(slots.restingHr, versions.restingHr, input, 'restingHr', shadow, (o) => slots.restingHr.valueOf(guarded(o))));
  const respiratory = guarded(
    runSlot(slots.respiratory, versions.respiratory, input, 'respiratory', shadow, (o) => slots.respiratory.valueOf(guarded(o))),
  );
  return {
    part: {
      hrv: derive(mapOutcome(hrv, (v) => v.rmssd), versions.hrv.algo),
      hrvBeatsRejected: beatsRejected(hrv, versions.hrv.algo),
      restingHr: derive(rhr, versions.restingHr.algo),
      respiratoryRate: derive(mapOutcome(respiratory, (v) => v.perMin), versions.respiratory.algo),
      respiratoryClearShare: derive(mapOutcome(respiratory, (v) => v.clearShare), versions.respiratory.algo),
      spo2: derive(unmeasuredAsMissing(nightlySpo2(samples, measured), measured)),
    },
    restingHrTonight: rhr.ok ? rhr.value : null,
    hrv: breakdown === null ? null : { ...breakdown, outcome: guarded(breakdown.outcome) },
  };
}
