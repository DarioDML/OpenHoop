import {
  ALGO,
  STAGE_EPOCH_S,
  debtMs,
  explainSleepBank,
  explainSleepConsistency,
  explainSleepNeed,
  heartRateDip,
  sleepEfficiencyPct,
  sleepMeanHr,
  sleepRegularity,
  sleepStateRuns,
} from '@openhoop/analytics';
import type { ConsistencyNight, Night, SleepBankBreakdown, SleepStateRun } from '@openhoop/analytics';
import { itemAt } from '@openhoop/protocol/guards';
import type { SleepDayBreakdown } from '../engine/breakdown';
import { dayNumber } from '../engine/calendar';
import { phaseAt } from '../engine/wear';
import { CONSISTENCY_WINDOW_DAYS } from '../thresholds';
import { nightOffsets } from '../tzTimeline';
import type { DayRecord } from '../store/types';
import { derive, missing } from './derive';
import { carryOverDay, nextNightNeedInputs } from './nightNeed';
import type { DayInputs } from './inputs';
import { regularityRuns, regularityWindowEnd } from './regularity';
import { explainSlot } from './shadow';

const BANK_NIGHTS = 14;

type SleepScoresPart = Pick<DayRecord['sleep'], 'need' | 'debt' | 'consistency' | 'score' | 'stateRuns' | 'regularity' | 'bank' | 'hrDip'>;

function mainNightSpan(day: DayRecord): { onset: number; offset: number } | null {
  const periods = day.sleep.periods;
  let first: { onset: number; offset: number } | null = null;
  let last: { onset: number; offset: number } | null = null;
  for (let i = 0; i < periods.length; i++) {
    const p = periods[i];
    if (p === undefined || p.nap) continue;
    if (first === null) first = p;
    last = p;
  }
  return first === null || last === null ? null : { onset: first.onset, offset: last.offset };
}

function stateRunsOf(d: DayInputs, wakeEpochs: number[]): SleepStateRun[] {
  const phase = phaseAt(d.wear);
  return sleepStateRuns({
    samples: d.samples,
    periods: d.periods,
    wakeEpochs,
    offWrist: (t) => phase(t) === 'off',
    from: d.start,
    to: d.end,
  });
}

function ownNeedS(need: number | null, carriedDebtS: number | null): number | null {
  return need === null ? null : need - (carriedDebtS ?? 0);
}

function bankOf(d: DayInputs, tonight: { needS: number | null; asleepS: number | null }): SleepBankBreakdown {
  const todayNum = dayNumber(d.key);
  const nights = new Array<{ needS: number | null; asleepS: number | null }>(BANK_NIGHTS);
  nights[0] = tonight;
  for (let k = 1; k < BANK_NIGHTS; k++) nights[k] = { needS: null, asleepS: null };
  const filled = new Uint8Array(BANK_NIGHTS);
  const history = d.history;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = itemAt(history, i);
    const offset = todayNum - dayNumber(h.day);
    if (offset >= BANK_NIGHTS) break;
    if (offset >= 1 && filled[offset] === 0) {
      filled[offset] = 1;
      const carried = carryOverDay(history[i - 1] ?? null, h.day)?.sleep.debt.value ?? null;
      nights[offset] = { needS: ownNeedS(h.sleep.need.value, carried), asleepS: h.sleep.asleepS };
    }
  }
  return explainSleepBank(nights);
}

function efficiencyOf(d: DayInputs, main: Night, wakeCount: number): number | null {
  const wakeS = d.stageEpochs.length === 0 ? null : wakeCount * STAGE_EPOCH_S;
  let windowS = 0;
  for (let i = 0; i < d.periods.length; i++) {
    const p = d.periods[i];
    if (p !== undefined && !p.nap) windowS += p.offset - p.onset + 1;
  }
  return sleepEfficiencyPct(main.asleepS, main.inBedS, wakeS, windowS);
}

function hrDipOf(d: DayInputs): DayRecord['sleep']['hrDip'] {
  const previous = d.history[d.history.length - 1];
  const awake = previous !== undefined && previous.end === d.start ? (previous.heartRate.awakeAvg ?? null) : null;
  const night = d.measured === null ? null : sleepMeanHr(d.samples, d.measured.periods.map((p) => ({ start: p.onset, end: p.offset + 1 })));
  return derive(heartRateDip(night, awake));
}

export function explainSleep(d: DayInputs): { part: SleepScoresPart; breakdown: SleepDayBreakdown } {
  const { main, history, calibration } = d;
  const wakeEpochs: number[] = [];
  for (let i = 0; i < d.stageEpochs.length; i++) {
    const e = d.stageEpochs[i];
    if (e !== undefined && e.stage === 'wake') wakeEpochs.push(e.t);
  }
  const stateRuns = stateRunsOf(d, wakeEpochs);
  const windowEnd = regularityWindowEnd(d.start, d.periods);
  const regularity = derive(sleepRegularity(regularityRuns(history, stateRuns, windowEnd), windowEnd));
  if (main === null) {
    const bank = bankOf(d, { needS: null, asleepS: null });
    const part: SleepScoresPart = {
      need: missing('no-sleep', ALGO.sleepNeed),
      debt: missing('no-sleep', ALGO.sleepNeed),
      consistency: missing('no-sleep', ALGO.sleepConsistency),
      score: missing('no-sleep', d.versions.sleepScore.algo),
      stateRuns,
      regularity,
      bank: derive(bank.outcome),
      hrDip: missing('no-sleep', ALGO.hrDip),
    };
    return { part, breakdown: { value: part.score, night: null, need: null, needFrom: null, debt: part.debt, consistency: null, score: null, bank } };
  }
  const previous = carryOverDay(history[history.length - 1] ?? null, d.key);
  const carried = nextNightNeedInputs(previous);
  const need = explainSleepNeed(carried, calibration);
  const needMs = need.totalMs;
  const asleepMs = main.asleepS * 1000;

  const nightClock = ({ onset, offset }: { onset: number; offset: number }): ConsistencyNight => ({ onset, offset, ...nightOffsets(d.zones, onset, offset) });
  const recentThree: ConsistencyNight[] = [];
  for (let i = history.length - 1; i >= 0 && recentThree.length < 3; i--) {
    const day = history[i];
    if (day === undefined || dayNumber(d.key) - dayNumber(day.day) > CONSISTENCY_WINDOW_DAYS) break;
    const span = mainNightSpan(day);
    if (span !== null) recentThree.push(nightClock(span));
  }
  recentThree.reverse();
  recentThree.push(nightClock(main));
  const consistency = explainSleepConsistency(recentThree);
  const efficiency = efficiencyOf(d, main, wakeEpochs.length);
  const input = { asleepMs, needMs, consistency: consistency.outcome.ok ? consistency.outcome.value : null, efficiency, calibration };
  const score = explainSlot(d.slots.sleepScore, d.versions.sleepScore, input, 'sleepScore', d.shadow);
  const bank = bankOf(d, { needS: (needMs - carried.debtMs) / 1000, asleepS: main.asleepS });
  const part: SleepScoresPart = {
    need: { value: needMs / 1000, reason: null, coverage: 1, algo: ALGO.sleepNeed },
    debt: { value: debtMs(needMs, asleepMs, calibration) / 1000, reason: null, coverage: 1, algo: ALGO.sleepNeed },
    consistency: derive(consistency.outcome),
    score: derive(score.output, d.versions.sleepScore.algo),
    stateRuns,
    regularity,
    bank: derive(bank.outcome),
    hrDip: hrDipOf(d),
  };
  return {
    part,
    breakdown: {
      value: part.score,
      night: { onset: main.onset, offset: main.offset, asleepS: main.asleepS, inBedS: main.inBedS, efficiencyPct: efficiency },
      need,
      needFrom: previous?.day ?? null,
      debt: part.debt,
      consistency,
      score: score.breakdown,
      bank,
    },
  };
}

export function sleepScores(d: DayInputs): SleepScoresPart {
  return explainSleep(d).part;
}
