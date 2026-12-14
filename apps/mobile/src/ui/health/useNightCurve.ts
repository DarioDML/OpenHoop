import type { StageEpochRow } from '@openhoop/core';
import { useEffect, useState } from 'react';

import { useAppData } from '@/data/context';
import { NIGHT_STEP_S, type SeriesPoint } from '@/data/nightSeries';
import type { MetricSlug } from '@/ui/daily/metrics';

export interface NightCurve {
  loading: boolean;
  failed: boolean;
  points: SeriesPoint[];
  stages: StageEpochRow[];
}

interface Loaded {
  key: string;
  failed: boolean;
  points: SeriesPoint[];
  stages: StageEpochRow[];
}

const IDLE: NightCurve = { loading: false, failed: false, points: [], stages: [] };

export function useNightCurve(metric: MetricSlug, span: { from: number; to: number } | null): NightCurve {
  const { algoChoices, hrvSeries, heartRateBetween, respiratorySeries, spo2Between, skinTempSeries, sleepStagesBetween } = useAppData();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const from = span?.from ?? null;
  const to = span?.to ?? null;
  const key = from === null || to === null ? null : `${metric}:${from}:${to}:${metric === 'hrv' ? (algoChoices.hrv ?? '') : ''}`;

  useEffect(() => {
    if (key === null || from === null || to === null) return;
    let cancelled = false;
    const load = async (): Promise<SeriesPoint[]> => {
      switch (metric) {
        case 'hrv':
          return (await hrvSeries(from, to)).map((p) => ({ t: p.t, value: p.ms }));
        case 'rhr':
          return (await heartRateBetween(from, to, NIGHT_STEP_S)).map((p) => ({ t: p.t, value: p.hr }));
        case 'resp':
          return (await respiratorySeries(from, to)).map((p) => ({ t: p.t, value: p.perMin }));
        case 'spo2':
          return (await spo2Between(from, to)).map((p) => ({ t: p.t, value: p.pct }));
        case 'temp':
          return (await skinTempSeries(from, to)).map((p) => ({ t: p.t, value: p.c }));
      }
    };
    const curve = load().then(
      (points) => ({ points, failed: false }),
      () => ({ points: [], failed: true }),
    );
    void Promise.all([curve, sleepStagesBetween(from, to).catch((): StageEpochRow[] => [])]).then(([result, stages]) => {
      if (!cancelled) setLoaded({ key, points: result.points, failed: result.failed, stages });
    });
    return () => {
      cancelled = true;
    };
  }, [key, metric, from, to, hrvSeries, heartRateBetween, respiratorySeries, spo2Between, skinTempSeries, sleepStagesBetween]);

  if (key === null) return IDLE;
  if (loaded === null || loaded.key !== key) return { loading: true, failed: false, points: [], stages: [] };
  return { loading: false, failed: loaded.failed, points: loaded.points, stages: loaded.stages };
}
