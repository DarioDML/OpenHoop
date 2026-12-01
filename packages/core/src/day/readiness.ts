import { readinessNightsNeeded } from '@openhoop/analytics';
import type { ReadinessNight } from '@openhoop/analytics';
import type { DayRecord, Derived } from '../store/types';
import { missing } from './derive';
import type { DayInputs } from './inputs';
import type { NightValues } from './night';
import { runSlot } from './shadow';

type ReadinessPart = Pick<DayRecord, 'readiness' | 'readinessCalibrating' | 'readinessContributions'>;

function readinessHistory(history: readonly DayRecord[]): ReadinessNight[] {
  const out: ReadinessNight[] = [];
  for (const d of history) {
    const hrv = d.hrv.value;
    const score = d.sleep.score.value;
    const rhr = d.restingHr.value;
    if (hrv !== null && score !== null && rhr !== null) out.push({ hrv, sleepScore: score, rhr, flagged: d.offNight?.flagged === true });
  }
  return out;
}

function reasonOf(value: Derived): string {
  return value.reason ?? 'missing-signal';
}

export function readinessValues(d: DayInputs, night: NightValues['part'], score: Derived): ReadinessPart {
  const version = d.versions.readiness;
  const history = readinessHistory(d.history);
  const calibrating = history.length < readinessNightsNeeded(version.algo);
  const without = (reason: string, algo: string): ReadinessPart => ({
    readiness: missing(reason, algo),
    readinessCalibrating: calibrating || reason === 'needs-history',
    readinessContributions: null,
  });
  if (d.main === null) return without('no-sleep', version.algo);
  const hrv = night.hrv.value;
  const sleepScore = score.value;
  const rhr = night.restingHr.value;
  if (hrv === null) return without(reasonOf(night.hrv), version.algo);
  if (sleepScore === null) return without(reasonOf(score), version.algo);
  if (rhr === null) return without(reasonOf(night.restingHr), version.algo);
  const result = runSlot(d.slots.readiness, version, { history, hrv, sleepScore, rhr, calibration: d.calibration }, 'readiness', d.shadow);
  if (!result.ok) return without(result.reason, version.algo);
  const c = result.value.contributions;
  return {
    readiness: { value: result.value.score, reason: null, coverage: result.coverage, algo: version.algo },
    readinessCalibrating: result.value.calibrating,
    readinessContributions: { hrv: c.hrv + 0, sleep: c.sleep + 0, rhr: c.rhr + 0 },
  };
}
