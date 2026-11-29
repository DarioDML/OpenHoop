import type { StageEpochRow } from '@openhoop/core';
import { useEffect, useState } from 'react';

import { useAppData } from '@/data/context';
import { NIGHT_STEP_S, type SeriesPoint } from '@/data/nightSeries';
import type { MetricSlug } from '@/ui/daily/metrics';

export interface NightCurve {
  loading: boolean;
  points: SeriesPoint[];
  stages: StageEpochRow[];
}

interface Loaded {
  key: string;
  points: SeriesPoint[];
  stages: StageEpochRow[];
}

const IDLE: NightCurve = { loading: false, points: [], stages: [] };

export function useNightCurve(metric: MetricSlug, span: { from: number; to: number } | null): NightCurve {
  const { hrvSeries, heartRateBetween, respiratorySeries, spo2Between, skinTempSeries, sleepStagesBetween } = useAppData();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const from = span?.from ?? null;
  const to = span?.to ?? null;
  const key = from === null || to === null ? null : `${metric}:${from}:${to}`;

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
    void Promise.all([load().catch((): SeriesPoint[] => []), sleepStagesBetween(from, to).catch((): StageEpochRow[] => [])]).then(([points, stages]) => {
      if (!cancelled) setLoaded({ key, points, stages });
    });
    return () => {
      cancelled = true;
    };
  }, [key, metric, from, to, hrvSeries, heartRateBetween, respiratorySeries, spo2Between, skinTempSeries, sleepStagesBetween]);

  if (key === null) return IDLE;
  if (loaded === null || loaded.key !== key) return { loading: true, points: [], stages: [] };
  return { loading: false, points: loaded.points, stages: loaded.stages };
}
