import { nightlySkinTemp } from '@openhoop/analytics';
import type { ShadowNumber } from '../candidates/index';
import type { DayRecord } from '../store/types';
import { missing, unmeasuredAsMissing } from './derive';
import type { DayInputs } from './inputs';
import { runSlot } from './shadow';

export function skinValues(d: DayInputs): Pick<DayRecord, 'skinTempC' | 'skinTempDeviationC'> {
  const version = d.versions.skinTemp;
  const algo = version.algo;
  if (d.measured === null) return { skinTempC: missing('no-sleep', algo), skinTempDeviationC: missing('no-sleep', algo) };
  const skin = unmeasuredAsMissing(nightlySkinTemp(d.samples, d.measured, null), d.measured);
  const deviation = (baseline: number | null): ShadowNumber =>
    !skin.ok
      ? { value: null, reason: skin.reason, features: null }
      : baseline === null
        ? { value: null, reason: 'needs-history', features: null }
        : { value: skin.value.meanC - baseline, reason: null, features: { baselineC: baseline } };
  const history = d.history.map((h) => ({ meanC: h.skinTempC.value, flagged: h.offNight?.flagged === true }));
  const baseline = runSlot(d.slots.skinTemp, version, { history }, 'skinTemp', d.shadow, deviation);
  if (!skin.ok) return { skinTempC: missing(skin.reason, algo), skinTempDeviationC: missing(skin.reason, algo) };
  const tonight = deviation(baseline);
  return {
    skinTempC: { value: skin.value.meanC, reason: null, coverage: skin.coverage, algo },
    skinTempDeviationC:
      tonight.value === null
        ? missing('needs-history', algo)
        : { value: tonight.value, reason: null, coverage: skin.coverage, algo },
  };
}
