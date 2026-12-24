import { PLAUSIBLE_HR_MAX_BPM, PLAUSIBLE_HR_MIN_BPM } from '@openhoop/analytics';
import type { Sample } from '@openhoop/analytics';
import type { SampleRow, SampleSource } from '../store/types';

export const SOURCE_RANK: Readonly<Record<SampleSource, number>> = { history: 0, live: 1, hrm: 2 };

export function validHr(hr: number | null): number | null {
  return hr !== null && hr >= PLAUSIBLE_HR_MIN_BPM && hr <= PLAUSIBLE_HR_MAX_BPM ? hr : null;
}

function sampleOf(row: SampleRow): Sample {
  return {
    t: row.t,
    hr: validHr(row.hr),
    rr: row.rr,
    steps: row.steps,
    skinTempC: row.skinTempC,
    spo2Raw: row.spo2Raw,
    state: row.state,
    motionG: row.motionG,
    auxTempC: row.auxTempC ?? null,
  };
}

/** One sample per second from rows in time order: when several sources measured a second, the best one counts. */
export function samplesFromRows(rows: readonly SampleRow[]): Sample[] {
  const samples: Sample[] = [];
  let best: SampleRow | null = null;
  for (const row of rows) {
    if (best !== null && best.t === row.t) {
      if (SOURCE_RANK[row.source] < SOURCE_RANK[best.source]) best = row;
      continue;
    }
    if (best !== null) samples.push(sampleOf(best));
    best = row;
  }
  if (best !== null) samples.push(sampleOf(best));
  return samples;
}
