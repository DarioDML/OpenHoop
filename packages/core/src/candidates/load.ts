import { DSE_LOAD_MODEL, SIGMOID_LOAD_MODEL, explainDayDose, loadOutcome } from '@openhoop/analytics';
import type { Calibration, DoseBreakdown, LoadModel, Outcome } from '@openhoop/analytics';
import type { AlgoSlot, AlgoVersion } from './types';
import { explained, outcomeNumber } from './types';

export interface LoadInput {
  minuteHr: readonly (number | null)[];
  rest: number;
  max: number;
  calibration: Calibration;
}

export interface LoadBreakdown {
  outcome: Outcome<number>;
  dose: DoseBreakdown;
}

export type LoadSlot = AlgoSlot<LoadInput, Outcome<number>, LoadBreakdown>;

function versionOf(model: LoadModel): AlgoVersion<LoadInput, Outcome<number>, LoadBreakdown> {
  return explained(model.algo, ({ minuteHr, rest, max, calibration }) => {
    const dose = explainDayDose(minuteHr, rest, max, calibration, model);
    return { outcome: loadOutcome(dose.outcome, calibration, model), dose };
  });
}

export const LOAD_SLOT: LoadSlot = {
  metric: 'load',
  current: versionOf(DSE_LOAD_MODEL),
  candidates: [versionOf(SIGMOID_LOAD_MODEL)],
  probes: [],
  fitted: [],
  valueOf: outcomeNumber,
};
