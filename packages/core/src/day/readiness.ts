import { readinessNightsNeeded } from '@openhoop/analytics';
import type { ReadinessBreakdown, ReadinessNight } from '@openhoop/analytics';
import type { ReadinessDayBreakdown } from '../engine/breakdown';
import type { DayRecord, Derived } from '../store/types';
import { missing } from './derive';
import type { DayInputs } from './inputs';
import type { NightValues } from './night';
import { explainSlot } from './shadow';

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

export function explainReadiness(d: DayInputs, night: NightValues['part'], score: Derived): { part: ReadinessPart; breakdown: ReadinessDayBreakdown } {
  const version = d.versions.readiness;
  const history = readinessHistory(d.history);
  const neededNights = readinessNightsNeeded(version.algo);
  const calibrating = history.length < neededNights;
  const withBreakdown = (part: ReadinessPart, detail: ReadinessBreakdown | null): { part: ReadinessPart; breakdown: ReadinessDayBreakdown } => ({
    part,
    breakdown: { value: part.readiness, calibrating: part.readinessCalibrating, completeNights: history.length, neededNights, score: detail },
  });
  const without = (reason: string, detail: ReadinessBreakdown | null = null): { part: ReadinessPart; breakdown: ReadinessDayBreakdown } =>
    withBreakdown(
      { readiness: missing(reason, version.algo), readinessCalibrating: calibrating || reason === 'needs-history', readinessContributions: null },
      detail,
    );
  if (d.main === null) return without('no-sleep');
  const hrv = night.hrv.value;
  const sleepScore = score.value;
  const rhr = night.restingHr.value;
  if (hrv === null) return without(reasonOf(night.hrv));
  if (sleepScore === null) return without(reasonOf(score));
  if (rhr === null) return without(reasonOf(night.restingHr));
  const { output: result, breakdown } = explainSlot(d.slots.readiness, version, { history, hrv, sleepScore, rhr, calibration: d.calibration }, 'readiness', d.shadow);
  if (!result.ok) return without(result.reason, breakdown);
  const c = result.value.contributions;
  return withBreakdown(
    {
      readiness: { value: result.value.score, reason: null, coverage: result.coverage, algo: version.algo },
      readinessCalibrating: result.value.calibrating,
      readinessContributions: { hrv: c.hrv + 0, sleep: c.sleep + 0, rhr: c.rhr + 0 },
    },
    breakdown,
  );
}
