import { DSE_LOAD_MODEL, SIGMOID_LOAD_MODEL, dayLoad } from '@openhoop/analytics';
import type { Calibration, LoadModel, Outcome } from '@openhoop/analytics';
import type { AlgoSlot, AlgoVersion } from './types';
import { outcomeNumber } from './types';

export interface LoadInput {
  minuteHr: readonly (number | null)[];
  rest: number;
  max: number;
  calibration: Calibration;
}

export type LoadSlot = AlgoSlot<LoadInput, Outcome<number>>;

function versionOf(model: LoadModel): AlgoVersion<LoadInput, Outcome<number>> {
  return { algo: model.algo, run: ({ minuteHr, rest, max, calibration }) => dayLoad(minuteHr, rest, max, calibration, model) };
}

export const LOAD_SLOT: LoadSlot = {
  metric: 'load',
  current: versionOf(DSE_LOAD_MODEL),
  candidates: [versionOf(SIGMOID_LOAD_MODEL)],
  probes: [],
  fitted: [],
  valueOf: outcomeNumber,
};
