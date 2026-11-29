import {
  ALGO,
  STAGE_EPOCH_S,
  debtMs,
  heartRateDip,
  sleepBankS,
  sleepConsistency,
  sleepEfficiencyPct,
  sleepMeanHr,
  sleepNeedMs,
  sleepRegularity,
  sleepStateRuns,
} from '@openhoop/analytics';
import type { Night, SleepStateRun } from '@openhoop/analytics';
import { phaseAt } from '../wear';
import type { DayRecord } from '../store/types';
import { derive, missing } from './derive';
import type { DayInputs } from './inputs';
import { regularityRuns, regularityWindowEnd } from './regularity';
import { runSlot } from './shadow';

const DAY_MS = 86_400_000;
const BANK_NIGHTS = 14;

type SleepScoresPart = Pick<DayRecord['sleep'], 'need' | 'debt' | 'consistency' | 'score' | 'stateRuns' | 'regularity' | 'bank' | 'hrDip'>;

function mainNightSpan(day: DayRecord): { onset: number; offset: number } | null {
  const own = day.sleep.periods.filter((p) => !p.nap);
  const first = own[0];
  const last = own[own.length - 1];
  return first === undefined || last === undefined ? null : { onset: first.onset, offset: last.offset };
}

function dayBefore(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

function stateRunsOf(d: DayInputs): SleepStateRun[] {
  const phase = phaseAt(d.wear);
  return sleepStateRuns({
    samples: d.samples,
    periods: d.periods,
    wakeEpochs: d.stageEpochs.filter((e) => e.stage === 'wake').map((e) => e.t),
    offWrist: (t) => phase(t) === 'off',
    from: d.start,
    to: d.end,
  });
}

function ownNeedS(need: number | null, carriedDebtS: number | null): number | null {
  return need === null ? null : need - (carriedDebtS ?? 0);
}

function bankOf(d: DayInputs, tonight: { needS: number | null; asleepS: number | null }): DayRecord['sleep']['bank'] {
  const byDay = new Map(d.history.map((h, i) => [h.day, { h, carried: d.history[i - 1]?.sleep.debt.value ?? null }]));
  const nights = Array.from({ length: BANK_NIGHTS }, (_, k) => {
    if (k === 0) return tonight;
    const night = byDay.get(dayBefore(d.key, k));
    return { needS: ownNeedS(night?.h.sleep.need.value ?? null, night?.carried ?? null), asleepS: night?.h.sleep.asleepS ?? null };
  });
  return derive(sleepBankS(nights));
}

function efficiencyOf(d: DayInputs, main: Night): number | null {
  const wakeS = d.stageEpochs.length === 0 ? null : d.stageEpochs.filter((e) => e.stage === 'wake').length * STAGE_EPOCH_S;
  const windowS = d.periods.reduce((sum, p) => (p.nap ? sum : sum + p.offset - p.onset + 1), 0);
  return sleepEfficiencyPct(main.asleepS, main.inBedS, wakeS, windowS);
}

function hrDipOf(d: DayInputs): DayRecord['sleep']['hrDip'] {
  const previous = d.history[d.history.length - 1];
  const awake = previous !== undefined && previous.end === d.start ? (previous.heartRate.awakeAvg ?? null) : null;
  const night = d.measured === null ? null : sleepMeanHr(d.samples, d.measured.periods.map((p) => ({ start: p.onset, end: p.offset + 1 })));
  return derive(heartRateDip(night, awake));
}

export function sleepScores(d: DayInputs): SleepScoresPart {
  const { main, history, calibration } = d;
  const stateRuns = stateRunsOf(d);
  const windowEnd = regularityWindowEnd(d.start, d.periods);
  const regularity = derive(sleepRegularity(regularityRuns(history, stateRuns, windowEnd), windowEnd));
  if (main === null) {
    return {
      need: missing('no-sleep', ALGO.sleepNeed),
      debt: missing('no-sleep', ALGO.sleepNeed),
      consistency: missing('no-sleep', ALGO.sleepConsistency),
      score: missing('no-sleep', d.versions.sleepScore.algo),
      stateRuns,
      regularity,
      bank: bankOf(d, { needS: null, asleepS: null }),
      hrDip: missing('no-sleep', ALGO.hrDip),
    };
  }
  const previous = history[history.length - 1] ?? null;
  const carriedDebtMs = previous !== null && previous.sleep.debt.value !== null ? Math.round(previous.sleep.debt.value * 1000) : 0;
  const previousLoad = previous?.load.value ?? 0;
  const napMs = previous === null ? 0 : previous.sleep.periods.reduce((sum, p) => (p.nap ? sum + p.asleepS * 1000 : sum), 0);
  const needMs = sleepNeedMs({ debtMs: carriedDebtMs, load: previousLoad, napMs }, calibration);
  const asleepMs = main.asleepS * 1000;

  const earlierNights = history.flatMap((h) => {
    const span = mainNightSpan(h);
    return span === null ? [] : [span];
  });
  const consistency = sleepConsistency([...earlierNights.slice(-3), { onset: main.onset, offset: main.offset }], d.tz);
  const input = { asleepMs, needMs, consistency: consistency.ok ? consistency.value : null, efficiency: efficiencyOf(d, main), calibration };
  const score = runSlot(d.slots.sleepScore, d.versions.sleepScore, input, 'sleepScore', d.shadow);
  return {
    need: { value: needMs / 1000, reason: null, coverage: 1, algo: ALGO.sleepNeed },
    debt: { value: debtMs(needMs, asleepMs, calibration) / 1000, reason: null, coverage: 1, algo: ALGO.sleepNeed },
    consistency: derive(consistency),
    score: derive(score, d.versions.sleepScore.algo),
    stateRuns,
    regularity,
    bank: bankOf(d, { needS: (needMs - carriedDebtMs) / 1000, asleepS: main.asleepS }),
    hrDip: hrDipOf(d),
  };
}
