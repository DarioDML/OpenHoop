import { nightlySkinTemp } from '@openhoop/analytics';
import type { DayRecord } from '../store/types';
import { missing, unmeasuredAsMissing } from './derive';
import type { DayInputs } from './inputs';

export function skinValues(d: DayInputs): Pick<DayRecord, 'skinTempC' | 'skinTempDeviationC'> {
  const version = d.versions.skinTemp;
  const algo = version.algo;
  if (d.measured === null) return { skinTempC: missing('no-sleep', algo), skinTempDeviationC: missing('no-sleep', algo) };
  const baseline = version.run({ history: d.history.map((h) => ({ meanC: h.skinTempC.value })) });
  const skin = unmeasuredAsMissing(nightlySkinTemp(d.samples, d.measured, baseline), d.measured);
  if (!skin.ok) return { skinTempC: missing(skin.reason, algo), skinTempDeviationC: missing(skin.reason, algo) };
  return {
    skinTempC: { value: skin.value.meanC, reason: null, coverage: skin.coverage, algo },
    skinTempDeviationC:
      skin.value.deviationC === null
        ? missing('needs-history', algo)
        : { value: skin.value.deviationC, reason: null, coverage: skin.coverage, algo },
  };
}
