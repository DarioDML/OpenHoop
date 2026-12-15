import type { ActiveVersions, AlgoSlot, AlgoVersion, CandidateMetric, ShadowNumber } from '../candidates/index';
import type { DayRecord } from '../store/types';
import type { ShadowSink, ShadowValue } from './inputs';

export type ShadowValues = Readonly<Partial<Record<CandidateMetric, readonly ShadowValue[]>>>;

export type ActiveAlgos = Readonly<Record<CandidateMetric, string>>;

export interface ShadowDay {
  day: string;
  start: number;
  end: number;
  record: DayRecord;
  active: ActiveAlgos;
  values: ShadowValues;
}

export function activeAlgos(versions: ActiveVersions): ActiveAlgos {
  return {
    hrv: versions.hrv.algo,
    restingHr: versions.restingHr.algo,
    respiratory: versions.respiratory.algo,
    skinTemp: versions.skinTemp.algo,
    readiness: versions.readiness.algo,
    sleepScore: versions.sleepScore.algo,
    maxHr: versions.maxHr.algo,
    load: versions.load.algo,
    stages: versions.stages.algo,
  };
}

export function runSlot<I, O>(
  slot: AlgoSlot<I, O>,
  active: AlgoVersion<I, O>,
  input: I,
  metric: CandidateMetric,
  sink: ShadowSink | null,
  valueOf: (output: O) => ShadowNumber = (output) => slot.valueOf(output),
): O {
  const output = active.run(input);
  if (sink === null || !sink.wants(metric)) return output;
  const report = (algo: string, probe: string | null, result: O): void => {
    const { value, reason, features } = valueOf(result);
    sink.add(metric, { algo, probe, value, reason, features });
  };
  for (const version of [slot.current, ...slot.candidates]) {
    report(version.algo, null, version.algo === active.algo ? output : version.run(input));
  }
  for (const probe of slot.probes) report(probe.algo, probe.probe, probe.run(input));
  for (const fitted of slot.fitted) {
    sink.add(metric, { algo: fitted.algo, probe: null, value: null, reason: null, features: fitted.features(input) });
  }
  return output;
}

export function shadowCollector(only: CandidateMetric | null = null): { sink: ShadowSink; values: () => ShadowValues } {
  const collected: Partial<Record<CandidateMetric, ShadowValue[]>> = {};
  return {
    sink: {
      wants: (metric) => only === null || metric === only,
      add(metric, value) {
        const list = collected[metric];
        if (list === undefined) collected[metric] = [value];
        else list.push(value);
      },
    },
    values: () => collected,
  };
}
