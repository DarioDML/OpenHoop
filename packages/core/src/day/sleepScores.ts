import { ALGO, debtMs, sleepConsistency, sleepNeedMs } from '@openhoop/analytics';
import type { DayRecord } from '../store/types';
import { derive, missing } from './derive';
import type { DayInputs } from './inputs';
import { runSlot } from './shadow';

function mainNightSpan(day: DayRecord): { onset: number; offset: number } | null {
  const own = day.sleep.periods.filter((p) => !p.nap);
  const first = own[0];
  const last = own[own.length - 1];
  return first === undefined || last === undefined ? null : { onset: first.onset, offset: last.offset };
}

export function sleepScores(d: DayInputs): Pick<DayRecord['sleep'], 'need' | 'debt' | 'consistency' | 'score'> {
  const { main, history, calibration } = d;
  if (main === null) {
    return {
      need: missing('no-sleep', ALGO.sleepNeed),
      debt: missing('no-sleep', ALGO.sleepNeed),
      consistency: missing('no-sleep', ALGO.sleepConsistency),
      score: missing('no-sleep', d.versions.sleepScore.algo),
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
  const input = { asleepMs, needMs, consistency: consistency.ok ? consistency.value : null, efficiency: null, calibration };
  const score = runSlot(d.slots.sleepScore, d.versions.sleepScore, input, 'sleepScore', d.shadow);
  return {
    need: { value: needMs / 1000, reason: null, coverage: 1, algo: ALGO.sleepNeed },
    debt: { value: debtMs(needMs, asleepMs, null, calibration) / 1000, reason: null, coverage: 1, algo: ALGO.sleepNeed },
    consistency: derive(consistency),
    score: derive(score, d.versions.sleepScore.algo),
  };
}
